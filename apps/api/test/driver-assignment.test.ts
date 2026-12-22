import { describe, it, expect, spyOn, afterEach } from "bun:test";
import { DriverRepository } from "../src/repositories/driver.repository";
import { driverRepository } from "../src/repositories/driver.repository";
import { driverService } from "../src/services/driver.service";
import { busRepository } from "../src/repositories/bus.repository";
import { AppError } from "../src/middleware/error.middleware";

describe("Driver Bus Assignment & Reassignment Suite", () => {
    const spies: Array<{ mockRestore: () => void }> = [];

    afterEach(() => {
        while (spies.length > 0) {
            spies.pop()?.mockRestore();
        }
    });

    it("atomically clears previous driver and assigns bus to target driver inside a transaction", async () => {
        const callOrder: string[] = [];
        let updateManyArgs: any = null;
        let updateArgs: any = null;
        const updatedDriver = {
            id: "driver-b",
            userId: "user-b",
            assignedBusId: "bus-1",
            user: { id: "user-b", name: "Bob", email: "bob@buzo.test", role: "DRIVER" },
            assignedBus: { id: "bus-1", number: "KA-01-A-1111", capacity: 40 },
        };

        const mockDb = {
            $transaction: async (fn: (tx: any) => Promise<any>) => {
                callOrder.push("transaction:start");
                const tx = {
                    driver: {
                        updateMany: async (args: any) => {
                            callOrder.push("updateMany");
                            updateManyArgs = args;
                            return { count: 1 };
                        },
                        update: async (args: any) => {
                            callOrder.push("update");
                            updateArgs = args;
                            return updatedDriver;
                        },
                    },
                };
                const res = await fn(tx);
                callOrder.push("transaction:end");
                return res;
            },
        };

        const repo = new DriverRepository(mockDb as any);
        const result = await repo.assignBus("driver-b", "bus-1");

        expect(result).toEqual(updatedDriver as any);
        expect(callOrder).toEqual(["transaction:start", "updateMany", "update", "transaction:end"]);
        expect(updateManyArgs).toEqual({
            where: {
                assignedBusId: "bus-1",
                id: { not: "driver-b" },
            },
            data: {
                assignedBusId: null,
            },
        });
        expect(updateArgs.where).toEqual({ id: "driver-b" });
        expect(updateArgs.data).toEqual({
            assignedBus: {
                connect: {
                    id: "bus-1",
                },
            },
        });
        expect(updateArgs.include).toEqual({
            user: {
                select: {
                    id: true,
                    name: true,
                    email: true,
                    role: true,
                    createdAt: true,
                    updatedAt: true,
                },
            },
            assignedBus: true,
        });
    });

    it("supports idempotent reassignment to the same driver without clearing that driver", async () => {
        let capturedNotId: string | undefined;
        const mockDb = {
            $transaction: async (fn: (tx: any) => Promise<any>) =>
                fn({
                    driver: {
                        updateMany: async (args: any) => {
                            capturedNotId = args.where.id.not;
                            return { count: 0 };
                        },
                        update: async (args: any) => ({
                            id: args.where.id,
                            assignedBusId: args.data.assignedBus.connect.id,
                        }),
                    },
                }),
        };

        const repo = new DriverRepository(mockDb as any);
        const result = await repo.assignBus("driver-a", "bus-1");

        expect(capturedNotId).toBe("driver-a");
        expect(result.id).toBe("driver-a");
        expect(result.assignedBusId).toBe("bus-1");
    });

    it("reassigns via DriverService.assignBus without throwing Bus already assigned", async () => {
        const findDriverSpy = spyOn(driverRepository, "findById").mockResolvedValue({
            id: "driver-b",
            userId: "user-b",
            assignedBusId: null,
        } as any);
        const findBusSpy = spyOn(busRepository, "findById").mockResolvedValue({
            id: "cmr256we00004lwuxdd4t3p87",
            number: "KA-01-B-2222",
            capacity: 40,
        } as any);
        const assignSpy = spyOn(driverRepository, "assignBus").mockResolvedValue({
            id: "driver-b",
            userId: "user-b",
            assignedBusId: "cmr256we00004lwuxdd4t3p87",
        } as any);
        spies.push(findDriverSpy, findBusSpy, assignSpy);

        const result = await driverService.assignBus("driver-b", {
            busId: "cmr256we00004lwuxdd4t3p87",
        });

        expect(assignSpy).toHaveBeenCalledWith("driver-b", "cmr256we00004lwuxdd4t3p87");
        expect(result.assignedBusId).toBe("cmr256we00004lwuxdd4t3p87");
    });

    it("throws AppError(404, 'Driver not found') when driver does not exist", async () => {
        const findDriverSpy = spyOn(driverRepository, "findById").mockResolvedValue(null);
        spies.push(findDriverSpy);

        try {
            await driverService.assignBus("missing-driver", {
                busId: "cmr256we00004lwuxdd4t3p87",
            });
            expect.unreachable("Expected AppError 404");
        } catch (err) {
            expect(err).toBeInstanceOf(AppError);
            expect((err as AppError).statusCode).toBe(404);
            expect((err as AppError).message).toBe("Driver not found");
        }
    });

    it("throws AppError(404, 'Bus not found') when bus does not exist", async () => {
        const findDriverSpy = spyOn(driverRepository, "findById").mockResolvedValue({
            id: "driver-b",
            userId: "user-b",
            assignedBusId: null,
        } as any);
        const findBusSpy = spyOn(busRepository, "findById").mockResolvedValue(null);
        spies.push(findDriverSpy, findBusSpy);

        try {
            await driverService.assignBus("driver-b", {
                busId: "cmr256we00004lwuxdd4t3p87",
            });
            expect.unreachable("Expected AppError 404");
        } catch (err) {
            expect(err).toBeInstanceOf(AppError);
            expect((err as AppError).statusCode).toBe(404);
            expect((err as AppError).message).toBe("Bus not found");
        }
    });
});
