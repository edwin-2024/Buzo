import { prisma, Prisma } from "@buzo/db";

export const CUID_REGEX = /^c[a-z0-9]{19,}$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function isValidTzOffsetMinutes(
    tzOffsetMinutes?: number
): tzOffsetMinutes is number {
    return (
        typeof tzOffsetMinutes === "number" &&
        Number.isInteger(tzOffsetMinutes) &&
        tzOffsetMinutes >= -840 &&
        tzOffsetMinutes <= 840
    );
}

export class TripRepository {
    constructor(private readonly db: typeof prisma = prisma) {}

    async findAll() {
        return this.db.trip.findMany({
            include: {
                bus: true,
                route: {
                    include: {
                        stops: {
                            include: {
                                stop: true,
                            },
                            orderBy: {
                                order: "asc",
                            },
                        },
                    },
                },
                seats: {
                    select: {
                        id: true,
                        seatNumber: true,
                        status: true,
                    },
                },
            },
            orderBy: {
                departureTime: "asc",
            },
        });
    }

    async findById(id: string) {
        return this.db.trip.findUnique({
            where: { id },
            include: {
                bus: true,
                route: {
                    include: {
                        stops: {
                            include: { stop: true },
                            orderBy: { order: "asc" }
                        }
                    }
                }
            },
        });
    }

    async findManifestById(id: string) {
        return this.db.trip.findUnique({
            where: { id },
            include: {
                bus: true,
                route: true,
                bookings: {
                    where: {
                        paymentStatus: {
                            in: ["PAID", "PENDING"],
                        },
                    },
                    include: {
                        seat: {
                            select: {
                                seatNumber: true,
                            },
                        },
                        passenger: {
                            select: {
                                id: true,
                                name: true,
                                email: true,
                            },
                        },
                    },
                    orderBy: {
                        seat: {
                            seatNumber: "asc",
                        },
                    },
                },
            },
        });
    }

    private createStopRelationFilter(stopQuery: string): Prisma.TripWhereInput {
        const trimmed = stopQuery.trim();
        const isCuid = CUID_REGEX.test(trimmed);

        return {
            route: {
                stops: {
                    some: isCuid
                        ? { stopId: trimmed }
                        : {
                              stop: {
                                  name: {
                                      contains: trimmed,
                                      mode: "insensitive",
                                  },
                              },
                          },
                },
            },
        };
    }

    buildSearchWhere(
        origin?: string,
        destination?: string,
        date?: string,
        tzOffsetMinutes?: number
    ): Prisma.TripWhereInput {
        const whereClause: Prisma.TripWhereInput = {};

        if (date) {
            const trimmedDate = date.trim();
            const dateStr = trimmedDate.includes("T")
                ? trimmedDate.split("T")[0]
                : trimmedDate;
            if (dateStr && ISO_DATE_REGEX.test(dateStr)) {
                const [yStr, mStr, dStr] = dateStr.split("-");
                const y = Number(yStr);
                const m = Number(mStr);
                const d = Number(dStr);
                const checkDate = new Date(Date.UTC(y, m - 1, d));
                const isRealCalendarDate =
                    checkDate.getUTCFullYear() === y &&
                    checkDate.getUTCMonth() === m - 1 &&
                    checkDate.getUTCDate() === d;

                if (isRealCalendarDate) {
                    const offsetMs = isValidTzOffsetMinutes(tzOffsetMinutes)
                        ? tzOffsetMinutes * 60_000
                        : 0;
                    const startOfDay = new Date(
                        Date.UTC(y, m - 1, d, 0, 0, 0, 0) + offsetMs
                    );
                    const endOfDay = new Date(
                        Date.UTC(y, m - 1, d, 23, 59, 59, 999) + offsetMs
                    );
                    whereClause.departureTime = {
                        gte: startOfDay,
                        lte: endOfDay,
                    };
                }
            }
        }

        const andConditions: Prisma.TripWhereInput[] = [];

        if (origin && origin.trim()) {
            andConditions.push(this.createStopRelationFilter(origin));
        }

        if (destination && destination.trim()) {
            andConditions.push(this.createStopRelationFilter(destination));
        }

        if (andConditions.length > 0) {
            whereClause.AND = andConditions;
        }

        return whereClause;
    }

    async searchTrips(
        origin?: string,
        destination?: string,
        date?: string,
        tzOffsetMinutes?: number
    ) {
        const where = this.buildSearchWhere(
            origin,
            destination,
            date,
            tzOffsetMinutes
        );

        return this.db.trip.findMany({
            where,
            include: {
                bus: true,
                route: {
                    include: {
                        stops: {
                            include: {
                                stop: true,
                            },
                            orderBy: {
                                order: "asc",
                            },
                        },
                    },
                },
                seats: {
                    select: {
                        id: true,
                        seatNumber: true,
                        status: true,
                    },
                },
            },
            orderBy: {
                departureTime: "asc",
            },
        });
    }

    async create(data: Prisma.TripCreateInput) {
        return this.db.trip.create({
            data,
            include: {
                bus: true,
                route: true,
            },
        });
    }

    async update(
        id: string,
        data: Prisma.TripUpdateInput
    ) {
        return this.db.trip.update({
            where: { id },
            data,
            include: {
                bus: true,
                route: true,
            },
        });
    }

    async delete(id: string) {
        return this.db.trip.delete({
            where: { id },
        });
    }

    async findDriverByUserId(userId: string) {
        return this.db.driver.findUnique({
            where: { userId }
        });
    }

    private readonly busTripInclude = {
        bus: true,
        route: {
            include: {
                stops: {
                    include: { stop: true },
                    orderBy: { order: "asc" as const },
                },
            },
        },
    };

    async findTripsByBusId(busId: string) {
        const [activeTrips, recentCompletedTrips] = await Promise.all([
            this.db.trip.findMany({
                where: {
                    busId,
                    status: {
                        in: ["SCHEDULED", "BOARDING", "IN_PROGRESS"],
                    },
                },
                include: this.busTripInclude,
                orderBy: { departureTime: "asc" },
            }),
            this.db.trip.findMany({
                where: {
                    busId,
                    status: "COMPLETED",
                },
                include: this.busTripInclude,
                orderBy: { departureTime: "desc" },
                take: 25,
            }),
        ]);

        return [...activeTrips, ...recentCompletedTrips];
    }
}

export const tripRepository = new TripRepository();