import { prisma, Prisma } from "@buzo/db";

const safeUserSelect = {
    id: true,
    name: true,
    email: true,
    role: true,
    createdAt: true,
    updatedAt: true,
};

export class DriverRepository {
    constructor(private readonly db: typeof prisma = prisma) {}

    async findAll() {
        return this.db.driver.findMany({
            include: {
                user: { select: safeUserSelect },
                assignedBus: true,
            },
        });
    }

    async findById(id: string) {
        return this.db.driver.findUnique({
            where: { id },
            include: {
                user: { select: safeUserSelect },
                assignedBus: true,
            },
        });
    }

    async findByUserId(userId: string) {
        return this.db.driver.findUnique({
            where: { userId },
        });
    }

    async findByAssignedBusId(busId: string) {
        return this.db.driver.findFirst({
            where: {
                assignedBusId: busId,
            },
        });
    }

    async create(data: Prisma.DriverCreateInput) {
        return this.db.driver.create({
            data,
            include: {
                user: { select: safeUserSelect },
                assignedBus: true,
            },
        });
    }

    async assignBus(id: string, busId: string) {
        return this.db.$transaction(async (tx) => {
            await tx.driver.updateMany({
                where: {
                    assignedBusId: busId,
                    id: { not: id },
                },
                data: {
                    assignedBusId: null,
                },
            });

            return tx.driver.update({
                where: { id },
                data: {
                    assignedBus: {
                        connect: {
                            id: busId,
                        },
                    },
                },
                include: {
                    user: { select: safeUserSelect },
                    assignedBus: true,
                },
            });
        });
    }

    async delete(id: string) {
        return this.db.driver.delete({
            where: { id },
        });
    }
}

export const driverRepository = new DriverRepository();