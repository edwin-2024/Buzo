import { Server, Socket } from "socket.io";
import { busLocationService } from "../services/bus-location.service";
import { driverRepository } from "../repositories/driver.repository";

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

async function canBroadcastForBus(socket: Socket, busId: string): Promise<boolean> {
    const user = socket.data?.user;
    if (!user) {
        return false;
    }

    if (user.role === "ADMIN") {
        return true;
    }

    if (user.role !== "DRIVER") {
        return false;
    }

    // Cache driver assignment in socket session to eliminate 1Hz DB queries
    let assignedBusId: string | null | undefined = socket.data.assignedBusId;
    if (assignedBusId === undefined) {
        try {
            const driver = await driverRepository.findByUserId(user.userId);
            assignedBusId = driver?.assignedBusId ?? null;
            socket.data.assignedBusId = assignedBusId;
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
                socket.join(`trip:${tripId}`);
            }
        });

        socket.on("trip:leave", (tripId: string) => {
            if (typeof tripId === "string" && tripId.trim()) {
                socket.leave(`trip:${tripId}`);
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

            try {
                await busLocationService.updateLocation(
                    busId,
                    data.latitude,
                    data.longitude,
                    heading,
                    speed,
                    { forcePersist: Boolean(data.forcePersist) }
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
                data.delayMinutes < 0
            ) {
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
                tripId: data.tripId,
                delayMinutes: normalizedDelay,
                reason: data.reason || "Traffic delay",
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

            const busId = data.busId.trim();
            if (!(await canBroadcastForBus(socket, busId))) {
                return;
            }

            const payload: BusBreakEvent = {
                busId,
                tripId: data.tripId,
                onBreak: data.onBreak,
                reason: data.reason,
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
