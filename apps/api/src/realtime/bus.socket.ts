import { Server, Socket } from "socket.io";
import { busLocationService } from "../services/bus-location.service";
import { driverRepository } from "../repositories/driver.repository";
import { tokenRevocationService } from "../services/token-revocation.service";

export const ASSIGNED_BUS_CACHE_TTL_MS = 20_000;
export const WS_FORCE_PERSIST_MIN_INTERVAL_MS = 5_000;
export const MAX_DELAY_MINUTES = 1440;
export const MAX_EVENT_REASON_LENGTH = 120;

const lastWsForcePersistByBus = new Map<string, number>();

export function resetWsForcePersistThrottleForTesting(): void {
    lastWsForcePersistByBus.clear();
}

export interface BusDelayEvent {
    busId: string;
    tripId?: string;
    delayMinutes: number;
    reason?: string;
    timestamp: string;
}

export interface BusBreakEvent {
    busId: string;
    tripId?: string;
    onBreak: boolean;
    reason?: string;
    timestamp: string;
}

function parseOptionalTripId(value: unknown): { valid: true; value?: string } | { valid: false } {
    if (value === undefined || value === null) {
        return { valid: true, value: undefined };
    }
    if (typeof value !== "string") {
        return { valid: false };
    }
    const trimmed = value.trim();
    if (!trimmed) {
        return { valid: false };
    }
    return { valid: true, value: trimmed };
}

function parseOptionalReason(
    value: unknown,
    fallback?: string
): { valid: true; value?: string } | { valid: false } {
    if (value === undefined || value === null) {
        return { valid: true, value: fallback };
    }
    if (typeof value !== "string") {
        return { valid: false };
    }
    const trimmed = value.trim().slice(0, MAX_EVENT_REASON_LENGTH);
    if (!trimmed) {
        return { valid: true, value: fallback !== undefined ? fallback : "" };
    }
    return { valid: true, value: trimmed };
}

async function canBroadcastForBus(socket: Socket, busId: string): Promise<boolean> {
    const user = socket.data?.user;
    if (!user) {
        return false;
    }

    const token = typeof socket.data?.token === "string" ? socket.data.token : "";
    if (tokenRevocationService.isRevoked(token, user)) {
        if (typeof socket.disconnect === "function") {
            socket.disconnect(true);
        }
        return false;
    }

    if (user.role === "ADMIN") {
        return true;
    }

    if (user.role !== "DRIVER") {
        return false;
    }

    // Cache driver assignment in socket session with short TTL to eliminate 1Hz DB queries
    const now = Date.now();
    let assignedBusId: string | null | undefined = socket.data.assignedBusId;
    const checkedAt: number | undefined = socket.data.assignedBusCheckedAt;
    const cacheExpired =
        typeof checkedAt !== "number" || now - checkedAt >= ASSIGNED_BUS_CACHE_TTL_MS;

    if (assignedBusId === undefined || cacheExpired) {
        const epochBefore: number = socket.data.assignedBusEpoch ?? 0;
        try {
            const driver = await driverRepository.findByUserId(user.userId);
            assignedBusId = driver?.assignedBusId ?? null;
            if ((socket.data.assignedBusEpoch ?? 0) === epochBefore) {
                socket.data.assignedBusId = assignedBusId;
                socket.data.assignedBusCheckedAt = now;
            }
        } catch (err) {
            console.error("Error verifying driver bus assignment:", err);
            return false;
        }
    }

    return Boolean(assignedBusId && assignedBusId === busId);
}

export function registerBusSocket(io: Server) {
    io.on("connection", (socket: Socket) => {
        console.log(`🔌 ${socket.id} connected`);

        socket.on("bus:join", (busId: string) => {
            if (typeof busId === "string" && busId.trim()) {
                const trimmedBusId = busId.trim();
                socket.join(trimmedBusId);
                console.log(`${socket.id} joined ${trimmedBusId}`);
            }
        });

        socket.on("bus:leave", (busId: string) => {
            if (typeof busId === "string" && busId.trim()) {
                const trimmedBusId = busId.trim();
                socket.leave(trimmedBusId);
                console.log(`${socket.id} left ${trimmedBusId}`);
            }
        });

        socket.on("trip:join", (tripId: string) => {
            if (typeof tripId === "string" && tripId.trim()) {
                const trimmedTripId = tripId.trim();
                socket.join(`trip:${trimmedTripId}`);
            }
        });

        socket.on("trip:leave", (tripId: string) => {
            if (typeof tripId === "string" && tripId.trim()) {
                const trimmedTripId = tripId.trim();
                socket.leave(`trip:${trimmedTripId}`);
            }
        });

        socket.on("fleet:join", () => {
            socket.join("fleet");
        });

        socket.on("fleet:leave", () => {
            socket.leave("fleet");
        });

        socket.on("busLocationUpdate", async (data: any) => {
            if (
                !data ||
                typeof data.busId !== "string" ||
                !data.busId.trim() ||
                typeof data.latitude !== "number" ||
                !Number.isFinite(data.latitude) ||
                data.latitude < -90 ||
                data.latitude > 90 ||
                typeof data.longitude !== "number" ||
                !Number.isFinite(data.longitude) ||
                data.longitude < -180 ||
                data.longitude > 180
            ) {
                return;
            }

            let heading = 0;
            if (data.heading !== undefined && data.heading !== null) {
                if (typeof data.heading !== "number" || !Number.isFinite(data.heading)) {
                    return;
                }
                heading = ((data.heading % 360) + 360) % 360;
            }

            let speed = 0;
            if (data.speed !== undefined && data.speed !== null) {
                if (typeof data.speed !== "number" || !Number.isFinite(data.speed) || data.speed < 0) {
                    return;
                }
                speed = data.speed;
            }

            const busId = data.busId.trim();
            if (!(await canBroadcastForBus(socket, busId))) {
                return;
            }

            let forcePersist = false;
            if (data.forcePersist === true) {
                const now = Date.now();
                const lastForced = lastWsForcePersistByBus.get(busId) ?? 0;
                if (now - lastForced >= WS_FORCE_PERSIST_MIN_INTERVAL_MS) {
                    forcePersist = true;
                    lastWsForcePersistByBus.set(busId, now);
                }
            }

            try {
                await busLocationService.updateLocation(
                    busId,
                    data.latitude,
                    data.longitude,
                    heading,
                    speed,
                    { forcePersist }
                );
            } catch (err) {
                console.error("Error updating bus location via socket:", err);
            }
        });

        socket.on("bus:delay", async (data: { busId: string; tripId?: string; delayMinutes: number; reason?: string }) => {
            if (
                !data ||
                typeof data.busId !== "string" ||
                !data.busId.trim() ||
                typeof data.delayMinutes !== "number" ||
                !Number.isFinite(data.delayMinutes) ||
                data.delayMinutes < 0 ||
                data.delayMinutes > MAX_DELAY_MINUTES
            ) {
                return;
            }

            const parsedTripId = parseOptionalTripId(data.tripId);
            const parsedReason = parseOptionalReason(data.reason, "Traffic delay");
            if (!parsedTripId.valid || !parsedReason.valid) {
                return;
            }

            const busId = data.busId.trim();
            if (!(await canBroadcastForBus(socket, busId))) {
                return;
            }

            const normalizedDelay =
                data.delayMinutes === 0
                    ? 0
                    : data.delayMinutes < 1
                        ? 1
                        : Math.floor(data.delayMinutes);

            const payload: BusDelayEvent = {
                busId,
                tripId: parsedTripId.value,
                delayMinutes: normalizedDelay,
                reason: parsedReason.value,
                timestamp: new Date().toISOString()
            };
            io.to(busId).emit("bus:delay", payload);
            io.to("fleet").emit("bus:delay", payload);
            console.log(`⏱️ Delay reported for bus ${busId}: +${payload.delayMinutes} mins (${payload.reason})`);
        });

        socket.on("bus:break", async (data: { busId: string; tripId?: string; onBreak: boolean; reason?: string }) => {
            if (!data || typeof data.busId !== "string" || !data.busId.trim() || typeof data.onBreak !== "boolean") {
                return;
            }

            const parsedTripId = parseOptionalTripId(data.tripId);
            const parsedReason = parseOptionalReason(data.reason);
            if (!parsedTripId.valid || !parsedReason.valid) {
                return;
            }

            const busId = data.busId.trim();
            if (!(await canBroadcastForBus(socket, busId))) {
                return;
            }

            const payload: BusBreakEvent = {
                busId,
                tripId: parsedTripId.value,
                onBreak: data.onBreak,
                reason: parsedReason.value,
                timestamp: new Date().toISOString()
            };
            io.to(busId).emit("bus:break", payload);
            io.to("fleet").emit("bus:break", payload);
            console.log(`☕ Bus ${busId} break status: ${payload.onBreak ? "ON_BREAK" : "RESUMED"}`);
        });

        socket.on("disconnect", () => {
            console.log(`❌ ${socket.id} disconnected`);
        });
    });
}
