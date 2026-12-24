import { describe, it, expect, spyOn, afterEach } from "bun:test";
import { DriverRepository } from "../src/repositories/driver.repository";
import { driverRepository } from "../src/repositories/driver.repository";
import { driverService } from "../src/services/driver.service";
import { busRepository } from "../src/repositories/bus.repository";
import { tokenRevocationService } from "../src/services/token-revocation.service";
import * as socketModule from "../src/realtime/socket";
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
        let findManyArgs: any = null;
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
                        findMany: async (args: any) => {
                            callOrder.push("findMany");
                            findManyArgs = args;
                            return [{ userId: "user-a" }];
                        },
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

        expect(result).toEqual({
            driver: updatedDriver as any,
            previousDriverUserIds: ["user-a"],
        });
        expect(callOrder).toEqual(["transaction:start", "findMany", "updateMany", "update", "transaction:end"]);
        expect(findManyArgs).toEqual({
            where: {
                assignedBusId: "bus-1",
                id: { not: "driver-b" },
            },
            select: {
                userId: true,
            },
        });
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
                        findMany: async () => [],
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
        expect(result.driver.id).toBe("driver-a");
        expect(result.driver.assignedBusId).toBe("bus-1");
        expect(result.previousDriverUserIds).toEqual([]);
    });

    it("reassigns via DriverService.assignBus, returns unwrapped driver, and invalidates both drivers' sockets", async () => {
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
        const assignedDriver = {
            id: "driver-b",
            userId: "user-b",
            assignedBusId: "cmr256we00004lwuxdd4t3p87",
        };
        const assignSpy = spyOn(driverRepository, "assignBus").mockResolvedValue({
            driver: assignedDriver,
            previousDriverUserIds: ["user-prev"],
        } as any);
        const invalidateSpy = spyOn(socketModule, "invalidateDriverSockets").mockResolvedValue();
        spies.push(findDriverSpy, findBusSpy, assignSpy, invalidateSpy);

        const result = await driverService.assignBus("driver-b", {
            busId: "cmr256we00004lwuxdd4t3p87",
        });

        expect(assignSpy).toHaveBeenCalledWith("driver-b", "cmr256we00004lwuxdd4t3p87");
        expect(result).toEqual(assignedDriver as any);
        expect(invalidateSpy).toHaveBeenCalledTimes(2);
        expect(invalidateSpy).toHaveBeenCalledWith("user-b");
        expect(invalidateSpy).toHaveBeenCalledWith("user-prev");
    });

    it("deletes driver in DB before revoking tokens and disconnecting sockets", async () => {
        const callOrder: string[] = [];
        const findDriverSpy = spyOn(driverRepository, "findById").mockResolvedValue({
            id: "driver-del",
            userId: "user-del",
            assignedBusId: "bus-1",
        } as any);
        const deleteSpy = spyOn(driverRepository, "delete").mockImplementation(async () => {
            callOrder.push("delete");
            return { id: "driver-del", userId: "user-del" } as any;
        });
        const revokeSpy = spyOn(tokenRevocationService, "revokeAllUserTokens").mockImplementation(() => {
            callOrder.push("revoke");
        });
        const invalidateSpy = spyOn(socketModule, "invalidateDriverSockets").mockImplementation(async () => {
            callOrder.push("invalidate");
        });
        spies.push(findDriverSpy, deleteSpy, revokeSpy, invalidateSpy);

        await driverService.delete("driver-del");

        expect(callOrder).toEqual(["delete", "revoke", "invalidate"]);
        expect(deleteSpy).toHaveBeenCalledWith("driver-del");
        expect(revokeSpy).toHaveBeenCalledWith("user-del");
        expect(invalidateSpy).toHaveBeenCalledWith("user-del", { disconnect: true });
    });

    it("does not revoke tokens or disconnect sockets when driverRepository.delete fails", async () => {
        const findDriverSpy = spyOn(driverRepository, "findById").mockResolvedValue({
            id: "driver-del-fail",
            userId: "user-del-fail",
            assignedBusId: "bus-1",
        } as any);
        const deleteSpy = spyOn(driverRepository, "delete").mockRejectedValue(new Error("DB delete failed"));
        const revokeSpy = spyOn(tokenRevocationService, "revokeAllUserTokens").mockImplementation(() => {});
        const invalidateSpy = spyOn(socketModule, "invalidateDriverSockets").mockResolvedValue();
        spies.push(findDriverSpy, deleteSpy, revokeSpy, invalidateSpy);

        await expect(driverService.delete("driver-del-fail")).rejects.toThrow("DB delete failed");
        expect(revokeSpy).not.toHaveBeenCalled();
        expect(invalidateSpy).not.toHaveBeenCalled();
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
