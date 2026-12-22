import { describe, it, expect, beforeEach, afterEach, spyOn } from "bun:test";
import { createServer, type Server } from "http";
import { Server as SocketIOServer } from "socket.io";
import { io as Client, type Socket as ClientSocket } from "socket.io-client";
import { socketAuthMiddleware } from "../src/realtime/socket";
import { registerBusSocket } from "../src/realtime/bus.socket";
import { signToken } from "../src/lib/jwt";
import { tokenRevocationService } from "../src/services/token-revocation.service";
import { driverRepository } from "../src/repositories/driver.repository";
import { busLocationService } from "../src/services/bus-location.service";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("Socket.IO Authentication & Broadcast Authorization Suite", () => {
    let server: Server;
    let io: SocketIOServer;
    let serverUrl: string;
    const clients: ClientSocket[] = [];
    const spies: Array<{ mockRestore: () => void }> = [];

    const connectClient = (options?: Parameters<typeof Client>[1]): Promise<ClientSocket> =>
        new Promise((resolve, reject) => {
            const client = Client(serverUrl, {
                forceNew: true,
                reconnection: false,
                ...options,
            });
            clients.push(client);
            client.once("connect", () => resolve(client));
            client.once("connect_error", (err) => reject(err));
        });

    const waitForEvent = <T = any>(socket: ClientSocket, event: string, timeoutMs = 400): Promise<T> =>
        new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${event}`)), timeoutMs);
            socket.once(event, (payload: T) => {
                clearTimeout(timer);
                resolve(payload);
            });
        });

    const expectNoBroadcast = async (
        observer: ClientSocket,
        locationSpy: ReturnType<typeof spyOn>,
        trigger: () => void,
        waitMs = 100
    ) => {
        let receivedDelay = false;
        let receivedBreak = false;
        const onDelay = () => {
            receivedDelay = true;
        };
        const onBreak = () => {
            receivedBreak = true;
        };

        observer.on("bus:delay", onDelay);
        observer.on("bus:break", onBreak);
        try {
            trigger();
            await sleep(waitMs);
            expect(locationSpy).not.toHaveBeenCalled();
            expect(receivedDelay).toBe(false);
            expect(receivedBreak).toBe(false);
        } finally {
            observer.off("bus:delay", onDelay);
            observer.off("bus:break", onBreak);
        }
    };

    beforeEach(async () => {
        server = createServer();
        io = new SocketIOServer(server);
        io.use(socketAuthMiddleware);
        registerBusSocket(io);

        await new Promise<void>((resolve) => {
            server.listen(0, "127.0.0.1", () => {
                const port = (server.address() as any).port;
                serverUrl = `http://127.0.0.1:${port}`;
                resolve();
            });
        });
    });

    afterEach(() => {
        while (clients.length > 0) {
            clients.pop()?.close();
        }
        while (spies.length > 0) {
            spies.pop()?.mockRestore();
        }
        tokenRevocationService.clearForTesting();
        io.close();
        server.close();
    });

    describe("socketAuthMiddleware handshake", () => {
        it("should allow anonymous guest connections without a token", async () => {
            const guest = await connectClient();
            expect(guest.connected).toBe(true);
        });

        it("should allow valid DRIVER and PASSENGER JWT connections via auth.token and Bearer header", async () => {
            const driverToken = signToken({ userId: "driver-1", role: "DRIVER" });
            const passengerToken = signToken({ userId: "passenger-1", role: "PASSENGER" });

            const driver = await connectClient({ auth: { token: driverToken } });
            const driverWithBearer = await connectClient({ auth: { token: `Bearer ${driverToken}` } });
            const passenger = await connectClient({
                extraHeaders: { authorization: `Bearer ${passengerToken}` },
            });

            expect(driver.connected).toBe(true);
            expect(driverWithBearer.connected).toBe(true);
            expect(passenger.connected).toBe(true);
        });

        it("should reject invalid, malformed, or non-string explicit tokens", async () => {
            await expect(connectClient({ auth: { token: "not-a-valid-jwt" } })).rejects.toThrow(/Invalid or expired token/);
            await expect(connectClient({ auth: { token: "Bearer   " } })).rejects.toThrow(/Invalid authorization token format/);
            await expect(connectClient({ auth: { token: 12345 } as any })).rejects.toThrow(/Invalid authorization token format/);
            await expect(
                connectClient({ extraHeaders: { authorization: "Basic abc123" } })
            ).rejects.toThrow(/Invalid authorization token format/);
        });

        it("should reject individually revoked tokens and user-revoked tokens", async () => {
            const revokedToken = signToken({ userId: "driver-revoked", role: "DRIVER" });
            tokenRevocationService.revokeToken(revokedToken);
            await expect(connectClient({ auth: { token: revokedToken } })).rejects.toThrow(/revoked/);

            const userToken = signToken({ userId: "driver-demoted", role: "DRIVER" });
            tokenRevocationService.revokeAllUserTokens("driver-demoted");
            await expect(connectClient({ auth: { token: userToken } })).rejects.toThrow(/revoked/);
        });
    });

    describe("Operational broadcast authorization (busLocationUpdate, bus:delay, bus:break)", () => {
        const targetBusId = "bus-100";

        const emitAllOperationalEvents = (socket: ClientSocket, busId = targetBusId) => {
            socket.emit("busLocationUpdate", {
                busId,
                latitude: 12.9716,
                longitude: 77.5946,
                heading: 90,
                speed: 42,
            });
            socket.emit("bus:delay", {
                busId,
                delayMinutes: 15,
                reason: "Traffic jam",
            });
            socket.emit("bus:break", {
                busId,
                onBreak: true,
                reason: "Rest stop",
            });
        };

        it("should block anonymous connections from emitting operational broadcasts", async () => {
            const locationSpy = spyOn(busLocationService, "updateLocation").mockResolvedValue({} as any);
            spies.push(locationSpy);

            const observer = await connectClient();
            const anonymous = await connectClient();
            observer.emit("bus:join", targetBusId);
            observer.emit("fleet:join");
            await sleep(40);

            await expectNoBroadcast(observer, locationSpy, () => emitAllOperationalEvents(anonymous));
        });

        it("should block PASSENGER connections from emitting operational broadcasts", async () => {
            const locationSpy = spyOn(busLocationService, "updateLocation").mockResolvedValue({} as any);
            const driverSpy = spyOn(driverRepository, "findByUserId").mockResolvedValue(null);
            spies.push(locationSpy, driverSpy);

            const passengerToken = signToken({ userId: "passenger-1", role: "PASSENGER" });
            const observer = await connectClient();
            const passenger = await connectClient({ auth: { token: passengerToken } });
            observer.emit("bus:join", targetBusId);
            observer.emit("fleet:join");
            await sleep(40);

            await expectNoBroadcast(observer, locationSpy, () => emitAllOperationalEvents(passenger));
            expect(driverSpy).not.toHaveBeenCalled();
        });

        it("should block unassigned DRIVER and wrong-bus DRIVER from emitting operational broadcasts", async () => {
            const locationSpy = spyOn(busLocationService, "updateLocation").mockResolvedValue({} as any);
            const driverSpy = spyOn(driverRepository, "findByUserId").mockImplementation(async (userId: string) => {
                if (userId === "driver-unassigned") {
                    return { id: "d1", userId, assignedBusId: null } as any;
                }
                return { id: "d2", userId, assignedBusId: "bus-other" } as any;
            });
            spies.push(locationSpy, driverSpy);

            const observer = await connectClient();
            const unassignedDriver = await connectClient({
                auth: { token: signToken({ userId: "driver-unassigned", role: "DRIVER" }) },
            });
            const wrongBusDriver = await connectClient({
                auth: { token: signToken({ userId: "driver-wrong-bus", role: "DRIVER" }) },
            });

            observer.emit("bus:join", targetBusId);
            observer.emit("fleet:join");
            await sleep(40);

            await expectNoBroadcast(observer, locationSpy, () => emitAllOperationalEvents(unassignedDriver));
            await expectNoBroadcast(observer, locationSpy, () => emitAllOperationalEvents(wrongBusDriver));
        });

        it("should allow assigned DRIVER on all operational broadcasts, cache lookup, and fan out to anonymous fleet radar", async () => {
            const locationSpy = spyOn(busLocationService, "updateLocation").mockResolvedValue({} as any);
            const driverSpy = spyOn(driverRepository, "findByUserId").mockResolvedValue({
                id: "driver-rec-1",
                userId: "driver-assigned",
                assignedBusId: targetBusId,
            } as any);
            spies.push(locationSpy, driverSpy);

            const anonymousRadar = await connectClient();
            const driver = await connectClient({
                auth: { token: signToken({ userId: "driver-assigned", role: "DRIVER" }) },
            });

            anonymousRadar.emit("fleet:join");
            await sleep(40);

            const delayPromise = waitForEvent(anonymousRadar, "bus:delay");
            const breakPromise = waitForEvent(anonymousRadar, "bus:break");

            emitAllOperationalEvents(driver);

            const [delayEvent, breakEvent] = await Promise.all([delayPromise, breakPromise]);
            await sleep(30);

            expect(locationSpy).toHaveBeenCalledTimes(1);
            expect(locationSpy).toHaveBeenCalledWith(targetBusId, 12.9716, 77.5946, 90, 42, {
                forcePersist: false,
            });
            expect(delayEvent.busId).toBe(targetBusId);
            expect(delayEvent.delayMinutes).toBe(15);
            expect(breakEvent.busId).toBe(targetBusId);
            expect(breakEvent.onBreak).toBe(true);
            // Driver assignment lookup is cached on the socket session
            expect(driverSpy).toHaveBeenCalledTimes(1);
        });

        it("should allow ADMIN on all operational broadcasts without querying driverRepository", async () => {
            const locationSpy = spyOn(busLocationService, "updateLocation").mockResolvedValue({} as any);
            const driverSpy = spyOn(driverRepository, "findByUserId").mockResolvedValue(null);
            spies.push(locationSpy, driverSpy);

            const observer = await connectClient();
            const admin = await connectClient({
                auth: { token: signToken({ userId: "admin-1", role: "ADMIN" }) },
            });

            observer.emit("bus:join", targetBusId);
            await sleep(40);

            const delayPromise = waitForEvent(observer, "bus:delay");
            const breakPromise = waitForEvent(observer, "bus:break");

            emitAllOperationalEvents(admin);

            const [delayEvent, breakEvent] = await Promise.all([delayPromise, breakPromise]);
            await sleep(30);

            expect(locationSpy).toHaveBeenCalledTimes(1);
            expect(delayEvent.busId).toBe(targetBusId);
            expect(breakEvent.busId).toBe(targetBusId);
            expect(driverSpy).not.toHaveBeenCalled();
        });
    });
});
