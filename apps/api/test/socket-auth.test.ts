import { describe, it, expect, beforeEach, afterEach, spyOn } from "bun:test";
import { createServer, type Server } from "http";
import { Server as SocketIOServer } from "socket.io";
import { io as Client, type Socket as ClientSocket } from "socket.io-client";
import { socketAuthMiddleware, initializeSocket, invalidateDriverSockets } from "../src/realtime/socket";
import {
    registerBusSocket,
    ASSIGNED_BUS_CACHE_TTL_MS,
    MAX_DELAY_MINUTES,
    MAX_EVENT_REASON_LENGTH,
    resetWsForcePersistThrottleForTesting,
} from "../src/realtime/bus.socket";
import { updateBusLocationSchema } from "../src/validation/bus-location.schema";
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
        resetWsForcePersistThrottleForTesting();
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

        it("should reject invalid busLocationUpdate payloads and normalize valid heading/delay edge cases", async () => {
            const locationSpy = spyOn(busLocationService, "updateLocation").mockResolvedValue({} as any);
            spies.push(locationSpy);

            const observer = await connectClient();
            const admin = await connectClient({
                auth: { token: signToken({ userId: "admin-validator", role: "ADMIN" }) },
            });

            observer.emit("bus:join", targetBusId);
            await sleep(40);

            const invalidPayloads = [
                { busId: "   ", latitude: 12.97, longitude: 77.59, heading: 0, speed: 10 },
                { busId: targetBusId, latitude: 91, longitude: 77.59, heading: 0, speed: 10 },
                { busId: targetBusId, latitude: -91, longitude: 77.59, heading: 0, speed: 10 },
                { busId: targetBusId, latitude: 12.97, longitude: 181, heading: 0, speed: 10 },
                { busId: targetBusId, latitude: 12.97, longitude: -181, heading: 0, speed: 10 },
                { busId: targetBusId, latitude: 12.97, longitude: 77.59, heading: 0, speed: -5 },
            ];

            for (const payload of invalidPayloads) {
                admin.emit("busLocationUpdate", payload);
            }
            await sleep(100);
            expect(locationSpy).not.toHaveBeenCalled();

            // Fractional positive delay (0.5) must emit 1, not 0
            const fractionalDelayPromise = waitForEvent(observer, "bus:delay");
            admin.emit("bus:delay", { busId: targetBusId, delayMinutes: 0.5, reason: "Slow traffic" });
            const fractionalDelay = await fractionalDelayPromise;
            expect(fractionalDelay.delayMinutes).toBe(1);

            // Exact 0 clears active delay
            const zeroDelayPromise = waitForEvent(observer, "bus:delay");
            admin.emit("bus:delay", { busId: targetBusId, delayMinutes: 0, reason: "Cleared" });
            const zeroDelay = await zeroDelayPromise;
            expect(zeroDelay.delayMinutes).toBe(0);
        });

        it("should reject NaN/Infinity heading and speed values directly without JSON coercion", async () => {
            const locationSpy = spyOn(busLocationService, "updateLocation").mockResolvedValue({} as any);
            spies.push(locationSpy);

            const handlers = new Map<string, (data: any) => Promise<void>>();
            let connectionHandler: ((socket: any) => void) | null = null;
            const emitted: Array<{ room: string; event: string; payload: any }> = [];

            const mockIo: any = {
                on: (event: string, fn: any) => {
                    if (event === "connection") connectionHandler = fn;
                },
                to: (room: string) => ({
                    emit: (event: string, payload: any) => emitted.push({ room, event, payload }),
                }),
            };

            const mockSocket: any = {
                id: "mock-admin-sock",
                data: { user: { userId: "admin-1", role: "ADMIN" } },
                on: (event: string, fn: any) => handlers.set(event, fn),
                join: () => {},
                leave: () => {},
            };

            registerBusSocket(mockIo);
            connectionHandler!(mockSocket);

            const onLocation = handlers.get("busLocationUpdate")!;
            const onDelay = handlers.get("bus:delay")!;

            await onLocation({ busId: targetBusId, latitude: 12.9, longitude: 77.5, heading: NaN, speed: 10 });
            await onLocation({ busId: targetBusId, latitude: 12.9, longitude: 77.5, heading: Infinity, speed: 10 });
            await onLocation({ busId: targetBusId, latitude: 12.9, longitude: 77.5, heading: 90, speed: NaN });
            await onLocation({ busId: targetBusId, latitude: 12.9, longitude: 77.5, heading: 90, speed: Infinity });
            await onLocation({ busId: targetBusId, latitude: 12.9, longitude: 77.5, heading: 90, speed: -Infinity });
            await onLocation({ busId: targetBusId, latitude: NaN, longitude: 77.5, heading: 90, speed: 10 });
            await onLocation({ busId: targetBusId, latitude: 12.9, longitude: Infinity, heading: 90, speed: 10 });
            expect(locationSpy).not.toHaveBeenCalled();

            // Heading normalized to [0, 360); omitted/null heading and speed default to 0
            await onLocation({ busId: ` ${targetBusId} `, latitude: 12.9, longitude: 77.5, heading: -90, speed: undefined });
            expect(locationSpy).toHaveBeenCalledWith(targetBusId, 12.9, 77.5, 270, 0, { forcePersist: false });

            await onLocation({ busId: targetBusId, latitude: 12.9, longitude: 77.5, heading: 450, speed: null });
            expect(locationSpy).toHaveBeenCalledWith(targetBusId, 12.9, 77.5, 90, 0, { forcePersist: false });

            await onDelay({ busId: targetBusId, delayMinutes: NaN });
            await onDelay({ busId: targetBusId, delayMinutes: Infinity });
            expect(emitted).toHaveLength(0);
        });

        it("should revoke and disconnect live sockets on token revocation (individual and user-wide, including ADMIN)", async () => {
            const locationSpy = spyOn(busLocationService, "updateLocation").mockResolvedValue({} as any);
            spies.push(locationSpy);

            const adminToken = signToken({ userId: "admin-live", role: "ADMIN" });
            const driverToken = signToken({ userId: "driver-live", role: "DRIVER" });
            const driverSpy = spyOn(driverRepository, "findByUserId").mockResolvedValue({
                id: "d-live",
                userId: "driver-live",
                assignedBusId: targetBusId,
            } as any);
            spies.push(driverSpy);

            const admin = await connectClient({ auth: { token: adminToken } });
            const driver = await connectClient({ auth: { token: driverToken } });

            const adminDisconnected = new Promise<void>((resolve) => admin.once("disconnect", () => resolve()));
            const driverDisconnected = new Promise<void>((resolve) => driver.once("disconnect", () => resolve()));

            tokenRevocationService.revokeToken(adminToken);
            tokenRevocationService.revokeAllUserTokens("driver-live");

            admin.emit("busLocationUpdate", { busId: targetBusId, latitude: 12.9, longitude: 77.5, heading: 0, speed: 10 });
            driver.emit("bus:delay", { busId: targetBusId, delayMinutes: 5 });

            await Promise.all([adminDisconnected, driverDisconnected]);
            expect(admin.connected).toBe(false);
            expect(driver.connected).toBe(false);
            expect(locationSpy).not.toHaveBeenCalled();
            expect(driverSpy).not.toHaveBeenCalled();
        });

        it("should refresh cached assignedBusId after ASSIGNED_BUS_CACHE_TTL_MS expires and via invalidateDriverSockets", async () => {
            let currentAssignedBus: string | null = targetBusId;
            const driverSpy = spyOn(driverRepository, "findByUserId").mockImplementation(async (userId: string) => ({
                id: "d-ttl",
                userId,
                assignedBusId: currentAssignedBus,
            }) as any);
            const locationSpy = spyOn(busLocationService, "updateLocation").mockResolvedValue({} as any);
            spies.push(driverSpy, locationSpy);

            const handlers = new Map<string, (data: any) => Promise<void>>();
            let connectionHandler: ((socket: any) => void) | null = null;
            const mockIo: any = {
                on: (event: string, fn: any) => {
                    if (event === "connection") connectionHandler = fn;
                },
                to: () => ({ emit: () => {} }),
            };
            const mockSocket: any = {
                id: "mock-driver-ttl",
                data: { user: { userId: "driver-ttl", role: "DRIVER" }, token: "tok" },
                on: (event: string, fn: any) => handlers.set(event, fn),
                join: () => {},
                leave: () => {},
                disconnect: () => {},
            };
            registerBusSocket(mockIo);
            connectionHandler!(mockSocket);
            const onLocation = handlers.get("busLocationUpdate")!;

            await onLocation({ busId: targetBusId, latitude: 12.9, longitude: 77.5, heading: 0, speed: 10 });
            await onLocation({ busId: targetBusId, latitude: 12.9, longitude: 77.5, heading: 0, speed: 10 });
            expect(driverSpy).toHaveBeenCalledTimes(1);
            expect(locationSpy).toHaveBeenCalledTimes(2);

            // Reassign away and simulate TTL expiry
            currentAssignedBus = "bus-new";
            mockSocket.data.assignedBusCheckedAt = Date.now() - ASSIGNED_BUS_CACHE_TTL_MS - 1;
            await onLocation({ busId: targetBusId, latitude: 12.9, longitude: 77.5, heading: 0, speed: 10 });
            expect(driverSpy).toHaveBeenCalledTimes(2);
            expect(locationSpy).toHaveBeenCalledTimes(2);

            // Live invalidation via initializeSocket + invalidateDriverSockets
            const liveServer = createServer();
            const liveIo = initializeSocket(liveServer);
            await new Promise<void>((resolve) => liveServer.listen(0, "127.0.0.1", () => resolve()));
            const livePort = (liveServer.address() as any).port;
            const liveClient = Client(`http://127.0.0.1:${livePort}`, {
                forceNew: true,
                reconnection: false,
                auth: { token: signToken({ userId: "driver-inv", role: "DRIVER" }) },
            });
            try {
                await new Promise<void>((resolve, reject) => {
                    liveClient.once("connect", () => resolve());
                    liveClient.once("connect_error", reject);
                });
                currentAssignedBus = targetBusId;
                liveClient.emit("busLocationUpdate", { busId: targetBusId, latitude: 12.9, longitude: 77.5, heading: 0, speed: 10 });
                await sleep(50);
                expect(driverSpy).toHaveBeenCalledTimes(3);

                // Invalidate cache without disconnecting -> next event re-queries immediately
                currentAssignedBus = "bus-other";
                await invalidateDriverSockets("driver-inv");
                liveClient.emit("busLocationUpdate", { busId: targetBusId, latitude: 12.9, longitude: 77.5, heading: 0, speed: 10 });
                await sleep(50);
                expect(driverSpy).toHaveBeenCalledTimes(4);
                expect(locationSpy).toHaveBeenCalledTimes(3);

                // Invalidate with disconnect -> socket closes
                const disconnected = new Promise<void>((resolve) => liveClient.once("disconnect", () => resolve()));
                await invalidateDriverSockets("driver-inv", { disconnect: true });
                await disconnected;
                expect(liveClient.connected).toBe(false);
            } finally {
                liveClient.close();
                liveIo.close();
                liveServer.close();
            }
        });

        it("should not repopulate assignedBusId cache if invalidateDriverSockets runs during an in-flight findByUserId", async () => {
            let resolveFirstLookup!: (value: any) => void;
            let signalFirstLookupStarted!: () => void;
            const firstLookupStarted = new Promise<void>((resolve) => {
                signalFirstLookupStarted = resolve;
            });
            const firstLookupPromise = new Promise<any>((resolve) => {
                resolveFirstLookup = resolve;
            });
            let lookupCount = 0;

            const driverSpy = spyOn(driverRepository, "findByUserId").mockImplementation(async (userId: string) => {
                lookupCount += 1;
                if (lookupCount === 1) {
                    signalFirstLookupStarted();
                    return firstLookupPromise;
                }
                return { id: "d-epoch", userId, assignedBusId: "bus-reassigned" } as any;
            });
            const locationSpy = spyOn(busLocationService, "updateLocation").mockResolvedValue({} as any);
            spies.push(driverSpy, locationSpy);

            const liveServer = createServer();
            const liveIo = initializeSocket(liveServer);
            await new Promise<void>((resolve) => liveServer.listen(0, "127.0.0.1", () => resolve()));
            const livePort = (liveServer.address() as any).port;
            const liveClient = Client(`http://127.0.0.1:${livePort}`, {
                forceNew: true,
                reconnection: false,
                auth: { token: signToken({ userId: "driver-epoch", role: "DRIVER" }) },
            });
            try {
                await new Promise<void>((resolve, reject) => {
                    liveClient.once("connect", () => resolve());
                    liveClient.once("connect_error", reject);
                });

                liveClient.emit("busLocationUpdate", { busId: targetBusId, latitude: 12.9, longitude: 77.5, heading: 0, speed: 10 });
                await firstLookupStarted;

                // Invalidate while findByUserId is still in flight
                await invalidateDriverSockets("driver-epoch");
                const [serverSocket] = await liveIo.fetchSockets();
                expect(serverSocket?.data.assignedBusEpoch).toBe(1);

                // Resolve the stale in-flight lookup; current call evaluates DB result, cache must remain empty
                resolveFirstLookup({ id: "d-epoch", userId: "driver-epoch", assignedBusId: targetBusId });
                await sleep(50);

                expect(locationSpy).toHaveBeenCalledTimes(1);
                expect(serverSocket?.data.assignedBusId).toBeUndefined();
                expect(serverSocket?.data.assignedBusCheckedAt).toBeUndefined();

                // Next event must re-query DB and reject the old bus
                liveClient.emit("busLocationUpdate", { busId: targetBusId, latitude: 12.9, longitude: 77.5, heading: 0, speed: 10 });
                await sleep(50);
                expect(driverSpy).toHaveBeenCalledTimes(2);
                expect(locationSpy).toHaveBeenCalledTimes(1);
            } finally {
                liveClient.close();
                liveIo.close();
                liveServer.close();
            }
        });

        it("should throttle WS-supplied forcePersist per busId", async () => {
            const locationSpy = spyOn(busLocationService, "updateLocation").mockResolvedValue({} as any);
            spies.push(locationSpy);

            const handlers = new Map<string, (data: any) => Promise<void>>();
            let connectionHandler: ((socket: any) => void) | null = null;
            const mockIo: any = {
                on: (event: string, fn: any) => {
                    if (event === "connection") connectionHandler = fn;
                },
                to: () => ({ emit: () => {} }),
            };
            const mockSocket: any = {
                id: "mock-admin-fp",
                data: { user: { userId: "admin-fp", role: "ADMIN" } },
                on: (event: string, fn: any) => handlers.set(event, fn),
                join: () => {},
                leave: () => {},
            };
            registerBusSocket(mockIo);
            connectionHandler!(mockSocket);
            const onLocation = handlers.get("busLocationUpdate")!;

            await onLocation({ busId: "bus-a", latitude: 12.9, longitude: 77.5, heading: 0, speed: 10, forcePersist: true });
            await onLocation({ busId: "bus-a", latitude: 12.91, longitude: 77.51, heading: 0, speed: 10, forcePersist: true });
            await onLocation({ busId: "bus-b", latitude: 12.9, longitude: 77.5, heading: 0, speed: 10, forcePersist: true });

            expect(locationSpy).toHaveBeenNthCalledWith(1, "bus-a", 12.9, 77.5, 0, 10, { forcePersist: true });
            expect(locationSpy).toHaveBeenNthCalledWith(2, "bus-a", 12.91, 77.51, 0, 10, { forcePersist: false });
            expect(locationSpy).toHaveBeenNthCalledWith(3, "bus-b", 12.9, 77.5, 0, 10, { forcePersist: true });
        });

        it("should validate bus:delay / bus:break fields and trim trip:join / trip:leave room names", async () => {
            const handlers = new Map<string, (data: any) => Promise<void>>();
            let connectionHandler: ((socket: any) => void) | null = null;
            const emitted: Array<{ room: string; event: string; payload: any }> = [];
            const joinedRooms: string[] = [];
            const leftRooms: string[] = [];

            const mockIo: any = {
                on: (event: string, fn: any) => {
                    if (event === "connection") connectionHandler = fn;
                },
                to: (room: string) => ({
                    emit: (event: string, payload: any) => emitted.push({ room, event, payload }),
                }),
            };
            const mockSocket: any = {
                id: "mock-admin-val",
                data: { user: { userId: "admin-val", role: "ADMIN" } },
                on: (event: string, fn: any) => handlers.set(event, fn),
                join: (room: string) => joinedRooms.push(room),
                leave: (room: string) => leftRooms.push(room),
            };
            registerBusSocket(mockIo);
            connectionHandler!(mockSocket);

            const onDelay = handlers.get("bus:delay")!;
            const onBreak = handlers.get("bus:break")!;
            const onTripJoin = handlers.get("trip:join")!;
            const onTripLeave = handlers.get("trip:leave")!;

            onTripJoin("  trip-42  " as any);
            onTripLeave("  trip-42  " as any);
            expect(joinedRooms).toEqual(["trip:trip-42"]);
            expect(leftRooms).toEqual(["trip:trip-42"]);

            // Invalid delayMinutes, reason, tripId
            await onDelay({ busId: targetBusId, delayMinutes: MAX_DELAY_MINUTES + 1 });
            await onDelay({ busId: targetBusId, delayMinutes: 10, reason: 123 as any });
            await onDelay({ busId: targetBusId, delayMinutes: 10, tripId: 456 as any });
            await onDelay({ busId: targetBusId, delayMinutes: 10, tripId: "   " });
            await onBreak({ busId: targetBusId, onBreak: true, reason: {} as any });
            await onBreak({ busId: targetBusId, onBreak: true, tripId: [] as any });
            await onBreak({ busId: targetBusId, onBreak: true, tripId: "  " });
            expect(emitted).toHaveLength(0);

            // Valid payloads with trimming, reason capping, and defaults
            const longReason = `  ${"x".repeat(MAX_EVENT_REASON_LENGTH + 50)}  `;
            await onDelay({ busId: targetBusId, tripId: "  trip-1  ", delayMinutes: 20, reason: longReason });
            await onDelay({ busId: targetBusId, delayMinutes: 5, reason: "   " });
            await onBreak({ busId: targetBusId, tripId: "  trip-2  ", onBreak: true, reason: longReason });
            await onBreak({ busId: targetBusId, onBreak: false, reason: "   " });
            await onBreak({ busId: targetBusId, onBreak: false });

            const delayEvents = emitted.filter((e) => e.room === targetBusId && e.event === "bus:delay").map((e) => e.payload);
            const breakEvents = emitted.filter((e) => e.room === targetBusId && e.event === "bus:break").map((e) => e.payload);

            expect(delayEvents[0]).toMatchObject({
                tripId: "trip-1",
                delayMinutes: 20,
                reason: "x".repeat(MAX_EVENT_REASON_LENGTH),
            });
            expect(delayEvents[1]).toMatchObject({
                tripId: undefined,
                delayMinutes: 5,
                reason: "Traffic delay",
            });
            expect(breakEvents[0]).toMatchObject({
                tripId: "trip-2",
                onBreak: true,
                reason: "x".repeat(MAX_EVENT_REASON_LENGTH),
            });
            expect(breakEvents[1]).toMatchObject({ onBreak: false, reason: "" });
            expect(breakEvents[2]).toMatchObject({ onBreak: false, reason: undefined });
        });

        it("should enforce finite coordinate and speed bounds in updateBusLocationSchema", () => {
            expect(updateBusLocationSchema.safeParse({ latitude: 12.9, longitude: 77.5, heading: 90, speed: 0 }).success).toBe(true);
            expect(updateBusLocationSchema.safeParse({ latitude: 90.1, longitude: 77.5, heading: 90, speed: 10 }).success).toBe(false);
            expect(updateBusLocationSchema.safeParse({ latitude: -90.1, longitude: 77.5, heading: 90, speed: 10 }).success).toBe(false);
            expect(updateBusLocationSchema.safeParse({ latitude: 12.9, longitude: 180.1, heading: 90, speed: 10 }).success).toBe(false);
            expect(updateBusLocationSchema.safeParse({ latitude: 12.9, longitude: -180.1, heading: 90, speed: 10 }).success).toBe(false);
            expect(updateBusLocationSchema.safeParse({ latitude: 12.9, longitude: 77.5, heading: 90, speed: -1 }).success).toBe(false);
            expect(updateBusLocationSchema.safeParse({ latitude: Infinity, longitude: 77.5, heading: 90, speed: 10 }).success).toBe(false);
            expect(updateBusLocationSchema.safeParse({ latitude: 12.9, longitude: 77.5, heading: NaN, speed: 10 }).success).toBe(false);
        });
    });
});
