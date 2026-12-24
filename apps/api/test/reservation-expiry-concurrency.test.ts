import { describe, it, expect, spyOn } from "bun:test";
import { errorHandler } from "../src/middleware/error.middleware";
import { bookingService } from "../src/services/booking.service";
import { bookingRepository, BookingRepository } from "../src/repositories/booking.repository";
import { userRepository } from "../src/repositories/user.repository";
import { tripRepository } from "../src/repositories/trip.repository";
import { seatRepository } from "../src/repositories/seat.repository";
import * as socketModule from "../src/realtime/socket";
import { RESERVATION_HOLD_MS, RESERVATION_HOLD_MINUTES } from "../src/config/reservation.config";

const SeatStatus = {
    AVAILABLE: "AVAILABLE" as const,
    RESERVED: "RESERVED" as const,
    BOOKED: "BOOKED" as const,
};

describe("Reservation Hold, Expiry & Concurrency Suite", () => {
    describe("Reservation Configuration", () => {
        it("should enforce a 10-minute hold window (600,000 ms)", () => {
            expect(RESERVATION_HOLD_MINUTES).toBe(10);
            expect(RESERVATION_HOLD_MS).toBe(10 * 60 * 1000);
        });
    });

    describe("Error Middleware HTTP Status Mapping", () => {
        it("should map 'already reserved or no longer available' to HTTP 409 Conflict", () => {
            const err = new Error("One or more selected seats are already reserved or no longer available.");
            let statusCode = 0;
            let responseJson: any = null;

            const res: any = {
                status: (code: number) => {
                    statusCode = code;
                    return {
                        json: (data: any) => {
                            responseJson = data;
                        },
                    };
                },
            };

            errorHandler(err, {} as any, res, (() => {}) as any);
            expect(statusCode).toBe(409);
            expect(responseJson.message).toContain("already reserved or no longer available");
        });

        it("should map 'Reservation hold has expired' to HTTP 410 Gone", () => {
            const err = new Error("Reservation hold has expired. Please re-select your seats.");
            let statusCode = 0;
            let responseJson: any = null;

            const res: any = {
                status: (code: number) => {
                    statusCode = code;
                    return {
                        json: (data: any) => {
                            responseJson = data;
                        },
                    };
                },
            };

            errorHandler(err, {} as any, res, (() => {}) as any);
            expect(statusCode).toBe(410);
            expect(responseJson.message).toContain("Reservation hold has expired");
        });
    });

    describe("Booking Service - Concurrency & Race Condition Guard", () => {
        it("should successfully reserve when seats are available and broadcast RESERVED status", async () => {
            const mockUser = { id: "passenger-1", name: "Alice", email: "alice@example.com" };
            const mockTrip = { id: "trip-1", routeId: "route-1" };
            const mockSeat = { id: "seat-1", tripId: "trip-1", seatNumber: 1, status: SeatStatus.AVAILABLE };
            const mockBookings = [
                {
                    id: "booking-101",
                    passengerId: "passenger-1",
                    seatId: "seat-1",
                    tripId: "trip-1",
                    paymentStatus: "PENDING" as const,
                    createdAt: new Date(),
                    seat: { id: "seat-1", seatNumber: 1, status: SeatStatus.RESERVED },
                },
            ];

            const cleanupSpy = spyOn(bookingRepository, "cleanupExpiredReservations").mockResolvedValue({
                releasedCount: 0,
                seatIds: [],
                tripIds: [],
                tripSeatMap: [],
            });
            const userSpy = spyOn(userRepository, "findById").mockResolvedValue(mockUser as any);
            const tripSpy = spyOn(tripRepository, "findById").mockResolvedValue(mockTrip as any);
            const seatSpy = spyOn(seatRepository, "findById").mockResolvedValue(mockSeat as any);
            const createRepoSpy = spyOn(bookingRepository, "createBooking").mockResolvedValue(mockBookings as any);
            const broadcastSpy = spyOn(socketModule, "broadcastSeatUpdate").mockImplementation(() => {});

            const result = await bookingService.create("passenger-1", {
                tripId: "trip-1",
                seatIds: ["seat-1"],
            });

            expect(result).toHaveLength(1);
            expect(result[0]?.paymentStatus).toBe("PENDING");
            expect(broadcastSpy).toHaveBeenCalledWith("trip-1", ["seat-1"], SeatStatus.RESERVED);

            cleanupSpy.mockRestore();
            userSpy.mockRestore();
            tripSpy.mockRestore();
            seatSpy.mockRestore();
            createRepoSpy.mockRestore();
            broadcastSpy.mockRestore();
        });

        it("should reject concurrent reservation if another transaction locked/claimed the seat first", async () => {
            const mockUser = { id: "passenger-2", name: "Bob", email: "bob@example.com" };
            const mockTrip = { id: "trip-1", routeId: "route-1" };
            const mockSeat = { id: "seat-1", tripId: "trip-1", seatNumber: 1, status: SeatStatus.AVAILABLE };
            const conflictError = new Error("One or more selected seats are no longer available or currently held by another passenger");

            const cleanupSpy = spyOn(bookingRepository, "cleanupExpiredReservations").mockResolvedValue({
                releasedCount: 0,
                seatIds: [],
                tripIds: [],
                tripSeatMap: [],
            });
            const userSpy = spyOn(userRepository, "findById").mockResolvedValue(mockUser as any);
            const tripSpy = spyOn(tripRepository, "findById").mockResolvedValue(mockTrip as any);
            const seatSpy = spyOn(seatRepository, "findById").mockResolvedValue(mockSeat as any);
            const createRepoSpy = spyOn(bookingRepository, "createBooking").mockRejectedValue(conflictError);

            await expect(
                bookingService.create("passenger-2", {
                    tripId: "trip-1",
                    seatIds: ["seat-1"],
                })
            ).rejects.toThrow("no longer available or currently held by another passenger");

            cleanupSpy.mockRestore();
            userSpy.mockRestore();
            tripSpy.mockRestore();
            seatSpy.mockRestore();
            createRepoSpy.mockRestore();
        });
    });

    describe("Booking Service - Payment Confirmation within Hold vs Expired", () => {
        it("should confirm payment and broadcast BOOKED status when completed within 10-minute hold", async () => {
            const mockResult = {
                seatIds: ["seat-1"],
                bookings: [
                    {
                        id: "booking-101",
                        passengerId: "passenger-1",
                        seatId: "seat-1",
                        tripId: "trip-1",
                        paymentStatus: "PAID",
                        createdAt: new Date(Date.now() - 3 * 60 * 1000), // 3 minutes ago
                    },
                ],
            };

            const confirmSpy = spyOn(bookingRepository, "confirmPayment").mockResolvedValue(mockResult as any);
            const broadcastSpy = spyOn(socketModule, "broadcastSeatUpdate").mockImplementation(() => {});

            const result = await bookingService.confirmPayment("passenger-1", "trip-1");

            expect(result.seatIds).toEqual(["seat-1"]);
            expect(broadcastSpy).toHaveBeenCalledWith("trip-1", ["seat-1"], SeatStatus.BOOKED);

            confirmSpy.mockRestore();
            broadcastSpy.mockRestore();
        });

        it("should reject payment confirmation when hold has expired beyond 10 minutes", async () => {
            const expiredError = new Error("Reservation has expired (10-minute hold exceeded). Please select your seats again.");
            const confirmSpy = spyOn(bookingRepository, "confirmPayment").mockRejectedValue(expiredError);

            await expect(
                bookingService.confirmPayment("passenger-1", "trip-1")
            ).rejects.toThrow("Reservation has expired");

            confirmSpy.mockRestore();
        });
    });

    describe("Booking Service - Cancellation and Active Sweeper", () => {
        it("cancelPendingReservations should release seats back to AVAILABLE and broadcast update", async () => {
            const cancelSpy = spyOn(bookingRepository, "cancelPendingReservations").mockResolvedValue(["seat-1", "seat-2"]);
            const broadcastSpy = spyOn(socketModule, "broadcastSeatUpdate").mockImplementation(() => {});

            const result = await bookingService.cancelPendingReservations("passenger-1", "trip-1");

            expect(result).toEqual(["seat-1", "seat-2"]);
            expect(broadcastSpy).toHaveBeenCalledWith("trip-1", ["seat-1", "seat-2"], SeatStatus.AVAILABLE);

            cancelSpy.mockRestore();
            broadcastSpy.mockRestore();
        });

        it("cancelPendingReservations returns [] and skips broadcast when concurrent confirmPayment wins completely", async () => {
            let seatUpdateCalled = false;
            const deletedZeroDb = {
                $transaction: async (fn: (tx: any) => Promise<any>) =>
                    fn({
                        booking: {
                            findMany: async () => [{ id: "b-paid-1", seatId: "s-paid-1" }],
                            deleteMany: async () => ({ count: 0 }),
                        },
                        seat: {
                            updateMany: async () => {
                                seatUpdateCalled = true;
                                return { count: 0 };
                            },
                        },
                    }),
            };

            const repoDeleteZero = new BookingRepository(deletedZeroDb as any);
            const deleteZeroResult = await repoDeleteZero.cancelPendingReservations("passenger-1", "trip-1");
            expect(seatUpdateCalled).toBe(false);
            expect(deleteZeroResult).toEqual([]);

            const freedZeroDb = {
                $transaction: async (fn: (tx: any) => Promise<any>) =>
                    fn({
                        booking: {
                            findMany: async () => [{ id: "b-paid-2", seatId: "s-paid-2" }],
                            deleteMany: async () => ({ count: 1 }),
                        },
                        seat: {
                            updateMany: async () => ({ count: 0 }),
                        },
                    }),
            };

            const repoFreedZero = new BookingRepository(freedZeroDb as any);
            const freedZeroResult = await repoFreedZero.cancelPendingReservations("passenger-1", "trip-1");
            expect(freedZeroResult).toEqual([]);

            const cancelSpy = spyOn(bookingRepository, "cancelPendingReservations").mockResolvedValue(deleteZeroResult);
            const broadcastSpy = spyOn(socketModule, "broadcastSeatUpdate").mockImplementation(() => {});
            try {
                const serviceResult = await bookingService.cancelPendingReservations("passenger-1", "trip-1");
                expect(serviceResult).toEqual([]);
                expect(broadcastSpy).not.toHaveBeenCalled();
            } finally {
                cancelSpy.mockRestore();
                broadcastSpy.mockRestore();
            }
        });

        it("cancelPendingReservations returns and broadcasts only actually-freed seats on partial concurrent confirmPayment", async () => {
            let findManyArgs: any = null;
            const partialDb = {
                $transaction: async (fn: (tx: any) => Promise<any>) =>
                    fn({
                        booking: {
                            findMany: async () => [
                                { id: "b-paid", seatId: "s-paid" },
                                { id: "b-freed", seatId: "s-freed" },
                            ],
                            deleteMany: async () => ({ count: 1 }),
                        },
                        seat: {
                            updateMany: async () => ({ count: 1 }),
                            findMany: async (args: any) => {
                                findManyArgs = args;
                                return [{ id: "s-freed" }];
                            },
                        },
                    }),
            };

            const repo = new BookingRepository(partialDb as any);
            const releasedSeatIds = await repo.cancelPendingReservations("passenger-1", "trip-1");

            expect(findManyArgs).toEqual({
                where: {
                    id: { in: ["s-paid", "s-freed"] },
                    status: SeatStatus.AVAILABLE,
                    booking: { is: null },
                },
                select: { id: true },
            });
            expect(releasedSeatIds).toEqual(["s-freed"]);

            const cancelSpy = spyOn(bookingRepository, "cancelPendingReservations").mockResolvedValue(releasedSeatIds);
            const broadcastSpy = spyOn(socketModule, "broadcastSeatUpdate").mockImplementation(() => {});
            try {
                const serviceResult = await bookingService.cancelPendingReservations("passenger-1", "trip-1");
                expect(serviceResult).toEqual(["s-freed"]);
                expect(broadcastSpy).toHaveBeenCalledTimes(1);
                expect(broadcastSpy).toHaveBeenCalledWith("trip-1", ["s-freed"], SeatStatus.AVAILABLE);
            } finally {
                cancelSpy.mockRestore();
                broadcastSpy.mockRestore();
            }
        });

        it("cleanupExpiredReservations should sweep stale holds across trips and broadcast updates", async () => {
            const cleanupSpy = spyOn(bookingRepository, "cleanupExpiredReservations").mockResolvedValue({
                releasedCount: 1,
                seatIds: ["seat-5"],
                tripIds: ["trip-1"],
                tripSeatMap: [["trip-1", ["seat-5"]]],
            });
            const broadcastSpy = spyOn(socketModule, "broadcastSeatUpdate").mockImplementation(() => {});

            const result = await bookingService.cleanupExpiredReservations();

            expect(result.releasedCount).toBe(1);
            expect(broadcastSpy).toHaveBeenCalledWith("trip-1", ["seat-5"], SeatStatus.AVAILABLE);

            cleanupSpy.mockRestore();
            broadcastSpy.mockRestore();
        });
    });

    describe("Booking Repository & Service - Passenger-Scoped Lazy Expiry", () => {
        it("performs zero transactions when passenger has no expired pending reservations", async () => {
            let capturedWhere: any = null;
            let transactionCount = 0;

            const mockDb = {
                booking: {
                    findMany: async (args: any) => {
                        capturedWhere = args.where;
                        return [];
                    },
                },
                $transaction: async () => {
                    transactionCount++;
                },
            };

            const repo = new BookingRepository(mockDb as any);
            const result = await repo.releaseExpiredReservationsForPassenger("passenger-clean");

            expect(capturedWhere.passengerId).toBe("passenger-clean");
            expect(capturedWhere.paymentStatus).toBe("PENDING");
            expect(capturedWhere.createdAt.lt).toBeInstanceOf(Date);
            expect(transactionCount).toBe(0);
            expect(result).toEqual({ releasedCount: 0, tripSeatMap: [] });

            const releaseSpy = spyOn(bookingRepository, "releaseExpiredReservationsForPassenger").mockResolvedValue(
                result
            );
            const myBookingsSpy = spyOn(bookingRepository, "findMyBookings").mockResolvedValue([]);
            const broadcastSpy = spyOn(socketModule, "broadcastSeatUpdate").mockImplementation(() => {});

            try {
                await bookingService.findMyBookings("passenger-clean");
                expect(broadcastSpy).not.toHaveBeenCalled();
            } finally {
                releaseSpy.mockRestore();
                myBookingsSpy.mockRestore();
                broadcastSpy.mockRestore();
            }
        });

        it("releases only expired holds for that passenger inside a transaction and broadcasts seat updates", async () => {
            let deletedBookingIds: string[] = [];
            let deleteWhere: any = null;
            let freedSeatIds: string[] = [];
            let seatUpdateWhere: any = null;
            let transactionCount = 0;

            const mockRows = [
                { id: "b-exp-1", seatId: "s-1", tripId: "trip-a" },
                { id: "b-exp-2", seatId: "s-2", tripId: "trip-a" },
                { id: "b-exp-3", seatId: "s-3", tripId: "trip-b" },
            ];

            const mockDb = {
                booking: {
                    findMany: async () => mockRows,
                },
                $transaction: async (fn: (tx: any) => Promise<any>) => {
                    transactionCount++;
                    return fn({
                        booking: {
                            findMany: async () => mockRows,
                            deleteMany: async (args: any) => {
                                deleteWhere = args.where;
                                deletedBookingIds = args.where.id.in;
                                return { count: deletedBookingIds.length };
                            },
                        },
                        seat: {
                            updateMany: async (args: any) => {
                                seatUpdateWhere = args.where;
                                freedSeatIds = args.where.id.in;
                                return { count: freedSeatIds.length };
                            },
                        },
                    });
                },
            };

            const repo = new BookingRepository(mockDb as any);
            const releaseResult = await repo.releaseExpiredReservationsForPassenger("passenger-exp");

            expect(transactionCount).toBe(1);
            expect(deletedBookingIds).toEqual(["b-exp-1", "b-exp-2", "b-exp-3"]);
            expect(deleteWhere.paymentStatus).toBe("PENDING");
            expect(deleteWhere.createdAt?.lt).toBeInstanceOf(Date);
            expect(freedSeatIds).toEqual(["s-1", "s-2", "s-3"]);
            expect(seatUpdateWhere.status).toBe(SeatStatus.RESERVED);
            expect(seatUpdateWhere.booking).toEqual({ is: null });
            expect(releaseResult).toEqual({
                releasedCount: 3,
                tripSeatMap: [
                    ["trip-a", ["s-1", "s-2"]],
                    ["trip-b", ["s-3"]],
                ],
            });

            const releaseSpy = spyOn(bookingRepository, "releaseExpiredReservationsForPassenger").mockResolvedValue(
                releaseResult
            );
            const myBookingsSpy = spyOn(bookingRepository, "findMyBookings").mockResolvedValue([]);
            const broadcastSpy = spyOn(socketModule, "broadcastSeatUpdate").mockImplementation(() => {});

            try {
                const bookings = await bookingService.findMyBookings("passenger-exp");

                expect(bookings).toEqual([]);
                expect(broadcastSpy).toHaveBeenCalledTimes(2);
                expect(broadcastSpy).toHaveBeenCalledWith("trip-a", ["s-1", "s-2"], SeatStatus.AVAILABLE);
                expect(broadcastSpy).toHaveBeenCalledWith("trip-b", ["s-3"], SeatStatus.AVAILABLE);
            } finally {
                releaseSpy.mockRestore();
                myBookingsSpy.mockRestore();
                broadcastSpy.mockRestore();
            }
        });

        it("skips deletion and seat updates when a concurrent payment or sweeper wins the TOCTOU race", async () => {
            let deleteCalled = false;
            let seatUpdateCalled = false;

            const mockDb = {
                booking: {
                    findMany: async () => [{ id: "b-race-1", seatId: "s-race-1", tripId: "trip-race" }],
                },
                $transaction: async (fn: (tx: any) => Promise<any>) => {
                    return fn({
                        booking: {
                            findMany: async () => [],
                            deleteMany: async () => {
                                deleteCalled = true;
                                return { count: 0 };
                            },
                        },
                        seat: {
                            updateMany: async () => {
                                seatUpdateCalled = true;
                                return { count: 0 };
                            },
                        },
                    });
                },
            };

            const repo = new BookingRepository(mockDb as any);
            const releaseResult = await repo.releaseExpiredReservationsForPassenger("passenger-race");

            expect(deleteCalled).toBe(false);
            expect(seatUpdateCalled).toBe(false);
            expect(releaseResult).toEqual({ releasedCount: 0, tripSeatMap: [] });
        });

        it("returns zero releasedCount and skips seat update when concurrent confirmPayment makes deleteMany return count 0", async () => {
            let seatUpdateCalled = false;
            const mockDb = {
                booking: {
                    findMany: async () => [{ id: "b-paid-1", seatId: "s-paid-1", tripId: "trip-paid" }],
                },
                $transaction: async (fn: (tx: any) => Promise<any>) =>
                    fn({
                        booking: {
                            findMany: async () => [{ id: "b-paid-1", seatId: "s-paid-1", tripId: "trip-paid" }],
                            deleteMany: async () => ({ count: 0 }),
                        },
                        seat: {
                            updateMany: async () => {
                                seatUpdateCalled = true;
                                return { count: 0 };
                            },
                        },
                    }),
            };

            const repo = new BookingRepository(mockDb as any);
            const result = await repo.cleanupExpiredReservations("trip-paid");

            expect(seatUpdateCalled).toBe(false);
            expect(result).toEqual({
                releasedCount: 0,
                seatIds: [],
                tripIds: [],
                tripSeatMap: [],
            });
        });

        it("returns zero releasedCount when deleted bookings free zero seats (no phantom broadcast)", async () => {
            const mockDb = {
                booking: {
                    findMany: async () => [{ id: "b-phantom-1", seatId: "s-phantom-1", tripId: "trip-p" }],
                },
                $transaction: async (fn: (tx: any) => Promise<any>) =>
                    fn({
                        booking: {
                            findMany: async () => [{ id: "b-phantom-1", seatId: "s-phantom-1", tripId: "trip-p" }],
                            deleteMany: async () => ({ count: 1 }),
                        },
                        seat: {
                            updateMany: async () => ({ count: 0 }),
                        },
                    }),
            };

            const repo = new BookingRepository(mockDb as any);
            const result = await repo.releaseExpiredReservationsForPassenger("passenger-p");

            expect(result).toEqual({ releasedCount: 0, tripSeatMap: [] });
        });

        it("re-queries freed seats on partial concurrent confirmPayment so only actually-freed seats are returned", async () => {
            let findManyWhere: any = null;
            const mockRows = [
                { id: "b-paid", seatId: "s-paid", tripId: "trip-1" },
                { id: "b-freed", seatId: "s-freed", tripId: "trip-2" },
            ];
            const mockDb = {
                booking: {
                    findMany: async () => mockRows,
                },
                $transaction: async (fn: (tx: any) => Promise<any>) =>
                    fn({
                        booking: {
                            findMany: async () => mockRows,
                            deleteMany: async () => ({ count: 1 }),
                        },
                        seat: {
                            updateMany: async () => ({ count: 1 }),
                            findMany: async (args: any) => {
                                findManyWhere = args.where;
                                return [{ id: "s-freed", tripId: "trip-2" }];
                            },
                        },
                    }),
            };

            const repo = new BookingRepository(mockDb as any);
            const result = await repo.cleanupExpiredReservations();

            expect(findManyWhere).toEqual({
                id: { in: ["s-paid", "s-freed"] },
                status: SeatStatus.AVAILABLE,
                booking: { is: null },
            });
            expect(result).toEqual({
                releasedCount: 1,
                seatIds: ["s-freed"],
                tripIds: ["trip-2"],
                tripSeatMap: [["trip-2", ["s-freed"]]],
            });
        });
    });

    describe("Client-side Hold Expiry Math Verification", () => {
        it("should evaluate hold as active within 10 minutes", () => {
            const createdAt = new Date(Date.now() - 4 * 60 * 1000); // 4 minutes ago
            const ageMs = Date.now() - createdAt.getTime();
            const isHoldExpired = ageMs > RESERVATION_HOLD_MS;
            const remainingMinutes = Math.max(1, Math.ceil((RESERVATION_HOLD_MS - ageMs) / 60000));

            expect(isHoldExpired).toBe(false);
            expect(remainingMinutes).toBe(6);
        });

        it("should evaluate hold as expired past 10 minutes", () => {
            const createdAt = new Date(Date.now() - 11 * 60 * 1000); // 11 minutes ago
            const ageMs = Date.now() - createdAt.getTime();
            const isHoldExpired = ageMs > RESERVATION_HOLD_MS;

            expect(isHoldExpired).toBe(true);
        });
    });
});
