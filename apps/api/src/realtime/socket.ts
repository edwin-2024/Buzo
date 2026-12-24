import { Server, type Socket } from "socket.io";
import { type SeatStatus } from "@buzo/db";
import { verifyToken } from "../lib/jwt";
import { tokenRevocationService } from "../services/token-revocation.service";
import { registerBusSocket } from "./bus.socket";

let io: Server;

function extractHandshakeToken(socket: Socket): { token?: string; invalid?: boolean } {
    const authToken = socket.handshake.auth?.token;
    if (authToken !== undefined && authToken !== null && authToken !== "") {
        if (typeof authToken !== "string") {
            return { invalid: true };
        }
        const stripped = authToken.replace(/^Bearer\s+/i, "").trim();
        if (!stripped) {
            return { invalid: true };
        }
        return { token: stripped };
    }

    const authHeader = socket.handshake.headers?.authorization;
    if (authHeader !== undefined && authHeader !== null && authHeader !== "") {
        if (typeof authHeader !== "string") {
            return { invalid: true };
        }
        const match = authHeader.match(/^Bearer\s+(.*)$/i);
        const stripped = match?.[1]?.trim();
        if (!stripped) {
            return { invalid: true };
        }
        return { token: stripped };
    }

    return {};
}

export function socketAuthMiddleware(socket: Socket, next: (err?: Error) => void) {
    const { token, invalid } = extractHandshakeToken(socket);

    if (invalid) {
        return next(new Error("Unauthorized: Invalid authorization token format"));
    }

    if (!token) {
        // Allow anonymous guest connections for public tracking & fleet radar observation
        return next();
    }

    try {
        const payload = verifyToken(token);
        if (tokenRevocationService.isRevoked(token, payload)) {
            return next(new Error("Unauthorized: Token has been revoked"));
        }

        socket.data.user = payload;
        socket.data.token = token;
        return next();
    } catch {
        return next(new Error("Unauthorized: Invalid or expired token"));
    }
}

export function initializeSocket(server: any) {
    io = new Server(server, {
        cors: {
            origin: "*",
        },
    });

    io.use(socketAuthMiddleware);
    registerBusSocket(io);

    return io;
}

export function getIO() {
    if (!io) {
        throw new Error("Socket.IO not initialized");
    }

    return io;
}

export function broadcastSeatUpdate(tripId: string, seatIds: string[], status: SeatStatus | string) {
    try {
        if (!io) return;
        const payload = { tripId, seatIds, status, timestamp: new Date().toISOString() };
        io.to(`trip:${tripId}`).emit("seats:updated", payload);
        io.emit("seats:updated", payload);
    } catch {
        // Socket.IO not initialized (e.g. during standalone test execution)
    }
}

export async function invalidateDriverSockets(
    userId: string,
    options?: { disconnect?: boolean }
): Promise<void> {
    if (!io || !userId) {
        return;
    }

    try {
        const sockets = await io.fetchSockets();
        for (const sock of sockets) {
            if (sock.data?.user?.userId !== userId) {
                continue;
            }
            sock.data.assignedBusEpoch = (sock.data.assignedBusEpoch ?? 0) + 1;
            delete sock.data.assignedBusId;
            delete sock.data.assignedBusCheckedAt;
            if (options?.disconnect) {
                sock.disconnect(true);
            }
        }
    } catch (err) {
        console.error("Error invalidating driver sockets:", err);
    }
}
