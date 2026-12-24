import { prisma, Prisma, SeatStatus } from "@buzo/db";
import { RESERVATION_HOLD_MS } from "../config/reservation.config";
import { AppError } from "../middleware/error.middleware";

const safePassengerSelect = {
    id: true,
    name: true,
    email: true,
    role: true,
    createdAt: true,
    updatedAt: true,
};

const bookingInclude = {
    passenger: { select: safePassengerSelect },
    seat: true,
    trip: {
        include: {
            route: {
                include: {
                    stops: {
                        include: { stop: true },
                        orderBy: { order: "asc" },
                    },
                },
            },
            bus: true,
        },
    },
} satisfies Prisma.BookingInclude;

export class BookingRepository {
    constructor(private readonly db: typeof prisma = prisma) {}

    private async releasePendingSeats(
        tx: Prisma.TransactionClient,
        bookingIds: string[],
        seatIds: string[],
        cutoffDate?: Date
    ): Promise<{ deletedCount: number; freedCount: number }> {
        let deletedCount = 0;
        if (bookingIds.length > 0) {
            const deleted = await tx.booking.deleteMany({
                where: {
                    id: { in: bookingIds },
                    paymentStatus: "PENDING",
                    ...(cutoffDate ? { createdAt: { lt: cutoffDate } } : {}),
                },
            });
            deletedCount = deleted.count;
        }
        if (bookingIds.length > 0 && deletedCount === 0) {
            return { deletedCount: 0, freedCount: 0 };
        }
        let freedCount = 0;
        if (seatIds.length > 0) {
            const freed = await tx.seat.updateMany({
                where: {
                    id: { in: seatIds },
                    status: SeatStatus.RESERVED,
                    booking: { is: null },
                },
                data: { status: SeatStatus.AVAILABLE },
            });
            freedCount = freed.count;
        }
        return { deletedCount, freedCount };
    }

    private async releaseExpiredByWhere(
        whereClause: Prisma.BookingWhereInput,
        cutoffDate: Date
    ): Promise<{
        releasedCount: number;
        seatIds: string[];
        tripIds: string[];
        tripSeatMap: [string, string[]][];
    }> {
        const candidates = await this.db.booking.findMany({
            where: whereClause,
            select: { id: true, seatId: true, tripId: true },
        });

        if (candidates.length === 0) {
            return { releasedCount: 0, seatIds: [], tripIds: [], tripSeatMap: [] };
        }

        const candidateIds = candidates.map((b) => b.id);

        return this.db.$transaction(async (tx) => {
            const confirmed = await tx.booking.findMany({
                where: {
                    ...whereClause,
                    id: { in: candidateIds },
                },
                select: { id: true, seatId: true, tripId: true },
            });

            if (confirmed.length === 0) {
                return { releasedCount: 0, seatIds: [], tripIds: [], tripSeatMap: [] };
            }

            const bookingIds = confirmed.map((b) => b.id);
            const candidateSeatIds = confirmed.map((b) => b.seatId);

            const { deletedCount, freedCount } = await this.releasePendingSeats(
                tx,
                bookingIds,
                candidateSeatIds,
                cutoffDate
            );

            if (deletedCount === 0 || freedCount === 0) {
                return { releasedCount: 0, seatIds: [], tripIds: [], tripSeatMap: [] };
            }

            let releasedSeats: Array<{ id: string; tripId: string }>;
            if (freedCount < confirmed.length) {
                releasedSeats = await tx.seat.findMany({
                    where: {
                        id: { in: candidateSeatIds },
                        status: SeatStatus.AVAILABLE,
                        booking: { is: null },
                    },
                    select: { id: true, tripId: true },
                });
                if (releasedSeats.length === 0) {
                    return { releasedCount: 0, seatIds: [], tripIds: [], tripSeatMap: [] };
                }
            } else {
                releasedSeats = confirmed.map((b) => ({ id: b.seatId, tripId: b.tripId }));
            }

            const seatIds = releasedSeats.map((s) => s.id);
            const tripIds = Array.from(new Set(releasedSeats.map((s) => s.tripId)));
            const map = new Map<string, string[]>();
            for (const s of releasedSeats) {
                const list = map.get(s.tripId) || [];
                list.push(s.id);
                map.set(s.tripId, list);
            }

            return {
                releasedCount: releasedSeats.length,
                seatIds,
                tripIds,
                tripSeatMap: Array.from(map.entries()),
            };
        }, {
            maxWait: 10000,
            timeout: 20000,
        });
    }

    async findAll() {
        return this.db.booking.findMany({
            include: bookingInclude,
        });
    }

    async findMyBookings(passengerId: string) {
        return this.db.booking.findMany({
            where: { passengerId },
            include: bookingInclude,
            orderBy: {
                trip: {
                    departureTime: "desc"
                }
            }
        });
    }

    async createBooking(
        data: Omit<Prisma.BookingCreateInput, 'seat'>,
        seatIds: string[]
    ) {
        return this.db.$transaction(async (tx) => {
            // Step 1: Reclaim any expired reservations specifically holding these seatIds
            const cutoffDate = new Date(Date.now() - RESERVATION_HOLD_MS);
            const expiredOnSeats = await tx.booking.findMany({
                where: {
                    seatId: { in: seatIds },
                    paymentStatus: "PENDING",
                    createdAt: { lt: cutoffDate },
                },
                select: { id: true, seatId: true },
            });

            if (expiredOnSeats.length > 0) {
                const expiredBookingIds = expiredOnSeats.map((b) => b.id);
                const expiredSeatIds = expiredOnSeats.map((b) => b.seatId);

                await this.releasePendingSeats(tx, expiredBookingIds, expiredSeatIds);
            }

            // Step 2: Atomic conditional update with row-level locks
            const updateResult = await tx.seat.updateMany({
                where: {
                    id: { in: seatIds },
                    status: SeatStatus.AVAILABLE,
                },
                data: { status: SeatStatus.RESERVED },
            });

            if (updateResult.count !== seatIds.length) {
                throw new Error("One or more selected seats are no longer available or currently held by another passenger");
            }

            // Step 3: Create pending reservation records
            const bookings = [];
            for (const seatId of seatIds) {
                const booking = await tx.booking.create({
                    data: {
                        ...data,
                        seat: { connect: { id: seatId } },
                    },
                    include: bookingInclude,
                });
                bookings.push(booking);
            }

            return bookings;
        }, {
            maxWait: 10000,
            timeout: 30000,
        });
    }

    async confirmPayment(passengerId: string, tripId: string) {
        return this.db.$transaction(async (tx) => {
            const pendingBookings = await tx.booking.findMany({
                where: {
                    tripId,
                    passengerId,
                    paymentStatus: "PENDING",
                },
                include: { seat: true },
            });

            if (!pendingBookings || pendingBookings.length === 0) {
                throw new Error("No pending reservation found for this trip");
            }

            // Check if reservation hold exceeded 10 minutes
            const cutoffDate = new Date(Date.now() - RESERVATION_HOLD_MS);
            const isExpired = pendingBookings.some((b) => b.createdAt < cutoffDate);

            if (isExpired) {
                const seatIds = pendingBookings.map((b) => b.seatId);
                await this.releasePendingSeats(tx, pendingBookings.map((b) => b.id), seatIds);
                throw new Error("Reservation has expired (10-minute hold exceeded). Please select your seats again.");
            }

            // Confirm payment & lock seats to BOOKED status
            const bookingIds = pendingBookings.map((b) => b.id);
            const seatIds = pendingBookings.map((b) => b.seatId);
            const updatedBookings = await tx.booking.updateMany({
                where: {
                    id: { in: bookingIds },
                    paymentStatus: "PENDING",
                },
                data: { paymentStatus: "PAID" },
            });
            if (updatedBookings.count !== pendingBookings.length) {
                throw new AppError(
                    409,
                    "One or more pending reservations were modified or expired before payment could be confirmed"
                );
            }
            await tx.seat.updateMany({
                where: { id: { in: seatIds } },
                data: { status: SeatStatus.BOOKED },
            });

            return {
                seatIds,
                bookings: pendingBookings,
            };
        }, {
            maxWait: 10000,
            timeout: 30000,
        });
    }

    async releaseExpiredReservationsForPassenger(passengerId: string): Promise<{
        releasedCount: number;
        tripSeatMap: [string, string[]][];
    }> {
        const cutoffDate = new Date(Date.now() - RESERVATION_HOLD_MS);
        const { releasedCount, tripSeatMap } = await this.releaseExpiredByWhere(
            {
                passengerId,
                paymentStatus: "PENDING",
                createdAt: { lt: cutoffDate },
            },
            cutoffDate
        );

        return { releasedCount, tripSeatMap };
    }

    async cleanupExpiredReservations(tripId?: string) {
        const cutoffDate = new Date(Date.now() - RESERVATION_HOLD_MS);
        return this.releaseExpiredByWhere(
            {
                paymentStatus: "PENDING",
                createdAt: { lt: cutoffDate },
                ...(tripId ? { tripId } : {}),
            },
            cutoffDate
        );
    }

    async cancelPendingReservations(passengerId: string, tripId: string) {
        return this.db.$transaction(async (tx) => {
            const pendingBookings = await tx.booking.findMany({
                where: {
                    passengerId,
                    tripId,
                    paymentStatus: "PENDING",
                },
                select: { id: true, seatId: true },
            });

            if (pendingBookings.length === 0) {
                return [];
            }

            const bookingIds = pendingBookings.map((b) => b.id);
            const seatIds = pendingBookings.map((b) => b.seatId);

            const { deletedCount, freedCount } = await this.releasePendingSeats(
                tx,
                bookingIds,
                seatIds
            );

            if (deletedCount === 0 || freedCount === 0) {
                return [];
            }

            if (freedCount < seatIds.length) {
                const freedSeats = await tx.seat.findMany({
                    where: {
                        id: { in: seatIds },
                        status: SeatStatus.AVAILABLE,
                        booking: { is: null },
                    },
                    select: { id: true },
                });
                return freedSeats.map((s) => s.id);
            }

            return seatIds;
        });
    }

    async findById(id: string) {
        return this.db.booking.findUnique({
            where: { id },
            include: bookingInclude,
        });
    }

    async create(data: Prisma.BookingCreateInput) {
        return this.db.booking.create({
            data,
            include: bookingInclude,
        });
    }

    async delete(id: string) {
        return this.db.booking.delete({
            where: { id },
        });
    }
}

export const bookingRepository =
    new BookingRepository();
