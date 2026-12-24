import { UserRole } from "@buzo/db";

import { driverRepository } from "../repositories/driver.repository";
import { userRepository } from "../repositories/user.repository";
import { busRepository } from "../repositories/bus.repository";
import { tokenRevocationService } from "./token-revocation.service";
import { invalidateDriverSockets } from "../realtime/socket";
import { AppError } from "../middleware/error.middleware";

import type {
    AssignBusInput,
    CreateDriverInput,
} from "../validation/driver.schema";

export class DriverService {
    async findAll() {
        return driverRepository.findAll();
    }

    async findById(id: string) {
        const driver = await driverRepository.findById(id);

        if (!driver) {
            throw new AppError(404, "Driver not found");
        }

        return driver;
    }

    async create(input: CreateDriverInput) {
        const user = await userRepository.findByEmail(input.email);

        if (!user) {
            throw new Error("User not found with that email address");
        }

        const existingDriver = await driverRepository.findByUserId(
            user.id
        );

        if (existingDriver) {
            throw new Error("User is already a registered driver");
        }
        
        // Upgrade user to DRIVER role if they aren't already
        if (user.role !== UserRole.DRIVER) {
            await userRepository.updateRole(user.id, UserRole.DRIVER);
        }

        return driverRepository.create({
            user: {
                connect: {
                    id: user.id,
                },
            },
        });
    }

    async assignBus(
        driverId: string,
        input: AssignBusInput
    ) {
        const existingDriver = await this.findById(driverId);

        const bus = await busRepository.findById(input.busId);

        if (!bus) {
            throw new AppError(404, "Bus not found");
        }

        const { driver, previousDriverUserIds } = await driverRepository.assignBus(
            driverId,
            input.busId
        );

        const affectedUserIds = new Set<string>([
            existingDriver.userId,
            driver.userId,
            ...previousDriverUserIds,
        ]);

        await Promise.all(
            Array.from(affectedUserIds, (userId) => invalidateDriverSockets(userId))
        );

        return driver;
    }

    async delete(id: string) {
        const driver = await this.findById(id);

        const result = await driverRepository.delete(id);

        // Security: Revoke all tokens issued to this driver so demoted drivers cannot invoke privileged endpoints
        tokenRevocationService.revokeAllUserTokens(driver.userId);
        await invalidateDriverSockets(driver.userId, { disconnect: true });

        return result;
    }
}

export const driverService = new DriverService();
