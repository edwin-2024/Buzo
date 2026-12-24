import type { NextFunction, Request, Response } from "express";

import { tripService } from "../services/trip.service";
import { AppError } from "../middleware/error.middleware";

import {
    createTripSchema,
    updateTripSchema,
} from "../validation/trip.schema";

export class TripController {
    getAll = async (
        req: Request,
        res: Response,
        next: NextFunction
    ) => {
        try {
            const { origin, destination, date, tzOffsetMinutes } = req.query;
            if (origin || destination || date || tzOffsetMinutes) {
                const originStr = typeof origin === "string" ? origin : undefined;
                const destinationStr =
                    typeof destination === "string" ? destination : undefined;
                const dateStr = typeof date === "string" ? date : undefined;

                let parsedTzOffsetMinutes: number | undefined;
                if (tzOffsetMinutes !== undefined) {
                    if (typeof tzOffsetMinutes !== "string") {
                        throw new AppError(400, "Invalid tzOffsetMinutes");
                    }
                    const trimmedTz = tzOffsetMinutes.trim();
                    if (trimmedTz !== "") {
                        if (!/^-?\d+$/.test(trimmedTz)) {
                            throw new AppError(400, "Invalid tzOffsetMinutes");
                        }
                        const parsed = Number(trimmedTz);
                        if (
                            !Number.isInteger(parsed) ||
                            parsed < -840 ||
                            parsed > 840
                        ) {
                            throw new AppError(400, "Invalid tzOffsetMinutes");
                        }
                        parsedTzOffsetMinutes = parsed;
                    }
                }

                const trips =
                    parsedTzOffsetMinutes !== undefined
                        ? await tripService.searchTrips(
                              originStr,
                              destinationStr,
                              dateStr,
                              parsedTzOffsetMinutes
                          )
                        : await tripService.searchTrips(
                              originStr,
                              destinationStr,
                              dateStr
                          );
                return res.status(200).json(trips);
            }

            const trips = await tripService.findAll();
            res.status(200).json(trips);
        } catch (error) {
            next(error);
        }
    };

    getMyTrips = async (
        req: Request,
        res: Response,
        next: NextFunction
    ) => {
        try {
            // Find driver profile for the user
            const driver = await tripService.findDriverByUserId(req.user?.userId!);
            if (!driver || !driver.assignedBusId) {
                return res.status(200).json([]);
            }
            
            const trips = await tripService.findTripsByBusId(driver.assignedBusId);
            res.status(200).json(trips);
        } catch (error) {
            next(error);
        }
    };

    private async authorizeDriverTripAccess(
        req: Request,
        res: Response,
        tripId: string,
        forbiddenMessage: string
    ): Promise<boolean> {
        if (req.user?.role !== "DRIVER") {
            return true;
        }

        const trip = await tripService.findById(tripId);

        const driver = await tripService.findDriverByUserId(req.user.userId);
        if (!driver || driver.assignedBusId !== trip.busId) {
            res.status(403).json({
                message: forbiddenMessage,
            });
            return false;
        }

        return true;
    }

    getManifest = async (
        req: Request,
        res: Response,
        next: NextFunction
    ) => {
        try {
            if (!req.user) {
                return res.status(401).json({ message: "Authentication required" });
            }

            const tripId = req.params.id as string;
            const manifest = await tripService.getManifest(tripId, req.user);

            res.status(200).json(manifest);
        } catch (error) {
            next(error);
        }
    };

    getById = async (
        req: Request,
        res: Response,
        next: NextFunction
    ) => {
        try {
            const trip = await tripService.findById(req.params.id as string);

            res.status(200).json(trip);
        } catch (error) {
            next(error);
        }
    };

    create = async (
        req: Request,
        res: Response,
        next: NextFunction
    ) => {
        try {
            const input = createTripSchema.parse(req.body);

            const trip = await tripService.create(input);

            res.status(201).json(trip);
        } catch (error) {
            next(error);
        }
    };

    update = async (
        req: Request,
        res: Response,
        next: NextFunction
    ) => {
        try {
            const input = updateTripSchema.parse(req.body);
            const tripId = req.params.id as string;

            const authorized = await this.authorizeDriverTripAccess(
                req,
                res,
                tripId,
                "Forbidden: You can only update trips assigned to your bus"
            );
            if (!authorized) {
                return;
            }

            const trip = await tripService.update(
                tripId,
                input
            );

            res.status(200).json(trip);
        } catch (error) {
            next(error);
        }
    };

    delete = async (
        req: Request,
        res: Response,
        next: NextFunction
    ) => {
        try {
            await tripService.delete(req.params.id as string);

            res.sendStatus(204);
        } catch (error) {
            next(error);
        }
    };
}

export const tripController = new TripController();