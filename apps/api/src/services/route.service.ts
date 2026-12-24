import { routeRepository } from "../repositories/route.repository";
import { stopRepository } from "../repositories/stop.repository";
import { AppError } from "../middleware/error.middleware";

import {
    type CreateRouteInput,
    type UpdateRouteInput,
} from "../validation/route.schema";

export class RouteService {
    async findAll() {
        return routeRepository.findAll();
    }

    async findById(id: string) {
        const route = await routeRepository.findById(id);

        if (!route) {
            throw new AppError(404, "Route not found");
        }

        return route;
    }

    private async validateStopsExist(stopsInput: { stopId: string }[]) {
        const stopIds = stopsInput.map((stop) => stop.stopId);
        const uniqueStopIds = Array.from(new Set(stopIds));

        if (uniqueStopIds.length !== stopIds.length) {
            throw new AppError(400, "Duplicate stop IDs are not allowed");
        }

        const stops = await stopRepository.findManyByIds(uniqueStopIds);

        if (stops.length !== uniqueStopIds.length) {
            throw new AppError(400, "One or more stops do not exist");
        }
    }

    async create(input: CreateRouteInput) {
        // Check duplicate route name
        const existingRoute = await routeRepository.findByName(input.name);

        if (existingRoute) {
            throw new AppError(409, "Route already exists");
        }

        // Validate all stop IDs
        await this.validateStopsExist(input.stops);

        // Create route
        return routeRepository.create({
            name: input.name,
            stops: input.stops.map((stop) => ({
                order: stop.order,
                distanceFromStart: stop.distanceFromStart,
                stop: {
                    connect: {
                        id: stop.stopId,
                    },
                },
            })),
        });
    }

    async update(
        id: string,
        input: UpdateRouteInput
    ) {
        const route = await routeRepository.findById(id);

        if (!route) {
            throw new AppError(404, "Route not found");
        }

        if (input.name !== undefined) {
            const existingRoute = await routeRepository.findByName(
                input.name
            );

            if (existingRoute && existingRoute.id !== id) {
                throw new AppError(409, "Route already exists");
            }
        }

        if (input.stops !== undefined) {
            await this.validateStopsExist(input.stops);
        }

        if (input.name === undefined && input.stops === undefined) {
            return route;
        }

        return routeRepository.update(id, {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.stops !== undefined ? { stops: input.stops } : {}),
        });
    }

    async delete(id: string) {
        const route = await routeRepository.findById(id);

        if (!route) {
            throw new Error("Route not found");
        }

        await routeRepository.delete(id);
    }
}

export const routeService = new RouteService();