import { prisma, Prisma } from "@buzo/db";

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

    private createStopRelationFilter(stopName: string): Prisma.TripWhereInput {
        return {
            route: {
                stops: {
                    some: {
                        stop: {
                            name: {
                                contains: stopName.trim(),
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
        date?: string
    ): Prisma.TripWhereInput {
        const whereClause: Prisma.TripWhereInput = {};

        if (date) {
            const dateStr = date.includes("T") ? date.split("T")[0] : date;
            const startOfDay = new Date(`${dateStr}T00:00:00.000Z`);
            const endOfDay = new Date(`${dateStr}T23:59:59.999Z`);
            if (!isNaN(startOfDay.getTime()) && !isNaN(endOfDay.getTime())) {
                whereClause.departureTime = {
                    gte: startOfDay,
                    lte: endOfDay,
                };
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
        date?: string
    ) {
        const where = this.buildSearchWhere(origin, destination, date);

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