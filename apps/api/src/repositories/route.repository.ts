import { prisma, Prisma } from "@buzo/db";

const routeWithStopsInclude = {
    stops: {
        include: {
            stop: true,
        },
        orderBy: {
            order: "asc",
        },
    },
} satisfies Prisma.RouteInclude;

export interface UpdateRouteStopData {
    stopId: string;
    order: number;
    distanceFromStart: number;
}

export interface UpdateRouteData {
    name?: string;
    stops?: UpdateRouteStopData[];
}

export class RouteRepository {
    constructor(private readonly db: typeof prisma = prisma) {}

    async findAll() {
        return this.db.route.findMany({
            include: routeWithStopsInclude,
            orderBy: {
                name: "asc",
            },
        });
    }

    async findById(id: string) {
        return this.db.route.findUnique({
            where: {
                id,
            },
            include: routeWithStopsInclude,
        });
    }

    async findByName(name: string) {
        return this.db.route.findFirst({
            where: {
                name: {
                    equals: name,
                    mode: "insensitive",
                },
            },
        });
    }


    async create(data: {
        name: string;
        stops: Prisma.RouteStopCreateWithoutRouteInput[];
    }) {
        return this.db.route.create({
            data: {
                name: data.name,
                stops: {
                    create: data.stops,
                },
            },
            include: routeWithStopsInclude,
        });
    }

    async update(id: string, data: string | UpdateRouteData) {
        const payload: UpdateRouteData =
            typeof data === "string" ? { name: data } : data;

        if (payload.stops !== undefined) {
            return this.db.$transaction(async (tx) => {
                await tx.routeStop.deleteMany({
                    where: { routeId: id },
                });

                return tx.route.update({
                    where: { id },
                    data: {
                        ...(payload.name !== undefined
                            ? { name: payload.name }
                            : {}),
                        stops: {
                            create: payload.stops!.map((stop) => ({
                                order: stop.order,
                                distanceFromStart: stop.distanceFromStart,
                                stop: {
                                    connect: {
                                        id: stop.stopId,
                                    },
                                },
                            })),
                        },
                    },
                    include: routeWithStopsInclude,
                });
            });
        }

        return this.db.route.update({
            where: {
                id,
            },
            data: payload.name !== undefined ? { name: payload.name } : {},
            include: routeWithStopsInclude,
        });
    }

    async delete(id: string) {
        return this.db.route.delete({
            where: {
                id,
            },
        });
    }
}

export const routeRepository = new RouteRepository();