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
            socket.join(busId);

            console.log(`${socket.id} joined ${busId}`);
        });

        socket.on("bus:leave", (busId: string) => {
            socket.leave(busId);

            console.log(`${socket.id} left ${busId}`);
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
                typeof data.longitude !== "number" ||
                isNaN(data.latitude) ||
                isNaN(data.longitude)
            ) {
                return;
            }

            if (!(await canBroadcastForBus(socket, data.busId))) {
                return;
            }

            const heading = typeof data.heading === "number" ? data.heading : 0;
            const speed = typeof data.speed === "number" ? data.speed : 0;

            try {
                await busLocationService.updateLocation(
                    data.busId,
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

            if (!(await canBroadcastForBus(socket, data.busId))) {
                return;
            }

            const payload: BusDelayEvent = {
                busId: data.busId,
                tripId: data.tripId,
                delayMinutes: Math.floor(data.delayMinutes),
                reason: data.reason || "Traffic delay",
                timestamp: new Date().toISOString()
            };
            io.to(data.busId).emit("bus:delay", payload);
            io.to("fleet").emit("bus:delay", payload);
            console.log(`⏱️ Delay reported for bus ${data.busId}: +${payload.delayMinutes} mins (${payload.reason})`);
        });

        socket.on("bus:break", async (data: { busId: string; tripId?: string; onBreak: boolean; reason?: string }) => {
            if (!data || typeof data.busId !== "string" || !data.busId.trim() || typeof data.onBreak !== "boolean") {
                return;
            }

            if (!(await canBroadcastForBus(socket, data.busId))) {
                return;
            }

            const payload: BusBreakEvent = {
                busId: data.busId,
                tripId: data.tripId,
                onBreak: data.onBreak,
                reason: data.reason,
                timestamp: new Date().toISOString()
            };
            io.to(data.busId).emit("bus:break", payload);
            io.to("fleet").emit("bus:break", payload);
            console.log(`☕ Bus ${data.busId} break status: ${payload.onBreak ? "ON_BREAK" : "RESUMED"}`);
        });

        socket.on("disconnect", () => {
            console.log(`❌ ${socket.id} disconnected`);
        });
    });
}
