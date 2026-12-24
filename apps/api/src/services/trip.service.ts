import {
    tripRepository,
    CUID_REGEX,
    isValidTzOffsetMinutes,
} from "../repositories/trip.repository";
import { busRepository } from "../repositories/bus.repository";
import { routeRepository } from "../repositories/route.repository";
import { SeatStatus } from "@buzo/db";

import type {
    CreateTripInput,
    UpdateTripInput,
} from "../validation/trip.schema";
import { seatRepository } from "../repositories/seat.repository";
import { stopRepository } from "../repositories/stop.repository";
import { AppError } from "../middleware/error.middleware";

export class TripService {
    async findAll() {
        return tripRepository.findAll();
    }

    async findById(id: string) {
        const trip = await tripRepository.findById(id);

        if (!trip) throw new AppError(404, "Trip not found");

        return trip;
    }

    async create(input: CreateTripInput) {
        const bus = await busRepository.findById(input.busId);

        if (!bus) throw new Error("Bus not found");

        const route = await routeRepository.findById(
            input.routeId
        );

        if (!route) throw new Error("Route not found");

        if (input.arrivalTime <= input.departureTime) {
            throw new Error(
                "Arrival time must be after departure time"
            );
        }
        const trip = await tripRepository.create({
            departureTime: input.departureTime,
            arrivalTime: input.arrivalTime,
            status: input.status,
            bus: {
                connect: {
                    id: input.busId,
                },
            },
            route: {
                connect: {
                    id: input.routeId,
                },
            },
        });

        const seats = Array.from(
            { length: bus.capacity },
            (_, index) => ({
                tripId: trip.id,
                seatNumber: index + 1,
                status: SeatStatus.AVAILABLE,
            })
        );

        await seatRepository.createMany(seats);

        return trip;

    }

    async update(
        id: string,
        input: UpdateTripInput
    ) {
        await this.findById(id);

        return tripRepository.update(id, input);
    }

    /**
     * Normalize a date string that might be a relative date
     * (e.g. "tomorrow", "today") or a YYYY-MM-DD string.
     * Returns YYYY-MM-DD or undefined if unparseable.
     */
    private normalizeDate(date: string): string | undefined {
        const trimmed = date.trim();
        if (!trimmed) {
            return undefined;
        }

        const lower = trimmed.toLowerCase();
        const now = new Date();

        if (lower === "today") {
            return now.toISOString().split("T")[0];
        }
        if (lower === "tomorrow") {
            const d = new Date(now);
            d.setUTCDate(d.getUTCDate() + 1);
            return d.toISOString().split("T")[0];
        }
        if (lower === "day after tomorrow") {
            const d = new Date(now);
            d.setUTCDate(d.getUTCDate() + 2);
            return d.toISOString().split("T")[0];
        }

        const isoDateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
        if (isoDateMatch) {
            const y = Number(isoDateMatch[1]);
            const m = Number(isoDateMatch[2]);
            const d = Number(isoDateMatch[3]);
            const check = new Date(Date.UTC(y, m - 1, d));
            if (
                check.getUTCFullYear() === y &&
                check.getUTCMonth() === m - 1 &&
                check.getUTCDate() === d
            ) {
                return trimmed;
            }
            return undefined;
        }

        const isoDatePrefixMatch = /^(\d{4})-(\d{2})-(\d{2})T/.exec(trimmed);
        if (isoDatePrefixMatch) {
            const y = Number(isoDatePrefixMatch[1]);
            const m = Number(isoDatePrefixMatch[2]);
            const d = Number(isoDatePrefixMatch[3]);
            const check = new Date(Date.UTC(y, m - 1, d));
            if (
                check.getUTCFullYear() !== y ||
                check.getUTCMonth() !== m - 1 ||
                check.getUTCDate() !== d
            ) {
                return undefined;
            }
        }

        // Try to parse as a date string
        const parsed = new Date(trimmed);
        if (!isNaN(parsed.getTime())) {
            return parsed.toISOString().split("T")[0];
        }

        return undefined;
    }

    private levenshteinDistance(a: string, b: string): number {
        const aLen = a.length;
        const bLen = b.length;
        if (aLen === 0) return bLen;
        if (bLen === 0) return aLen;

        const matrix: number[][] = Array.from({ length: aLen + 1 }, () => Array(bLen + 1).fill(0));
        for (let i = 0; i <= aLen; i++) {
            const row = matrix[i];
            if (row) row[0] = i;
        }
        const firstRow = matrix[0];
        if (firstRow) {
            for (let j = 0; j <= bLen; j++) firstRow[j] = j;
        }
        for (let i = 1; i <= aLen; i++) {
            const row = matrix[i];
            const prevRow = matrix[i - 1];
            if (!row || !prevRow) continue;
            for (let j = 1; j <= bLen; j++) {
                if (a[i - 1] === b[j - 1]) {
                    row[j] = prevRow[j - 1] ?? 0;
                } else {
                    row[j] = Math.min(
                        prevRow[j - 1] ?? 0,
                        row[j - 1] ?? 0,
                        prevRow[j] ?? 0
                    ) + 1;
                }
            }
        }
        return matrix[aLen]?.[bLen] ?? 99;
    }

    private cleanStopName(name: string): string {
        return name.toLowerCase().replace(/[^a-z0-9]/g, '');
    }

    private findClosestStopName(query: string, candidateNames: string[]): string | null {
        const cleanQuery = this.cleanStopName(query);
        if (!cleanQuery) return null;

        let bestMatch: string | null = null;
        let lowestDistance = 999;

        for (const name of candidateNames) {
            const cleanName = this.cleanStopName(name);
            if (cleanName === cleanQuery || cleanName.includes(cleanQuery) || cleanQuery.includes(cleanName)) {
                return name;
            }

            const dist = this.levenshteinDistance(cleanQuery, cleanName);
            if (dist <= 3 && dist < lowestDistance) {
                lowestDistance = dist;
                bestMatch = name;
            }
        }

        return bestMatch;
    }

    isSimilar(a: string, b: string): boolean {
        const cleanA = this.cleanStopName(a);
        const cleanB = this.cleanStopName(b);
        if (cleanA.includes(cleanB) || cleanB.includes(cleanA)) return true;
        return this.levenshteinDistance(cleanA, cleanB) <= 3;
    }

    private getDateWindow(
        isoDate: string,
        tzOffsetMinutes?: number
    ): { start: Date; end: Date } | undefined {
        const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
        if (!match) return undefined;

        const y = Number(match[1]);
        const m = Number(match[2]);
        const d = Number(match[3]);
        const offsetMs = isValidTzOffsetMinutes(tzOffsetMinutes)
            ? tzOffsetMinutes * 60_000
            : 0;

        return {
            start: new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0) + offsetMs),
            end: new Date(Date.UTC(y, m - 1, d, 23, 59, 59, 999) + offsetMs),
        };
    }

    async searchTrips(
        origin?: string,
        destination?: string,
        date?: string,
        tzOffsetMinutes?: number
    ) {
        const cleanOrigin = origin?.trim() || undefined;
        const cleanDestination = destination?.trim() || undefined;
        const cleanDate = date?.trim() || undefined;

        if (!cleanOrigin && !cleanDestination && !cleanDate) {
            return this.findAll();
        }

        const normalizedDate = cleanDate
            ? this.normalizeDate(cleanDate)
            : undefined;
        if (cleanDate && !normalizedDate) {
            return [];
        }

        const dateWindow = normalizedDate
            ? this.getDateWindow(normalizedDate, tzOffsetMinutes)
            : undefined;

        // Step 1: Indexed, relation-filtered query pushed to PostgreSQL
        let candidateTrips =
            tzOffsetMinutes !== undefined
                ? await tripRepository.searchTrips(
                      cleanOrigin,
                      cleanDestination,
                      normalizedDate,
                      tzOffsetMinutes
                  )
                : await tripRepository.searchTrips(
                      cleanOrigin,
                      cleanDestination,
                      normalizedDate
                  );

        const filterStopOrder = (
            trips: typeof candidateTrips,
            orig?: string,
            dest?: string
        ) => {
            const trimmedOrig = orig?.trim() || "";
            const trimmedDest = dest?.trim() || "";
            const isOrigCuid = trimmedOrig ? CUID_REGEX.test(trimmedOrig) : false;
            const isDestCuid = trimmedDest ? CUID_REGEX.test(trimmedDest) : false;
            const cleanOrig = trimmedOrig ? this.cleanStopName(trimmedOrig) : "";
            const cleanDest = trimmedDest ? this.cleanStopName(trimmedDest) : "";

            return trips.filter((trip) => {
                let originIndex = -1;
                let destinationIndex = -1;

                if (trimmedOrig) {
                    originIndex = trip.route.stops.findIndex((s) => {
                        if (isOrigCuid) {
                            return s.stopId === trimmedOrig;
                        }
                        const stopName = this.cleanStopName(s.stop.name);
                        return (
                            Boolean(cleanOrig) &&
                            (stopName.includes(cleanOrig) || cleanOrig.includes(stopName))
                        );
                    });
                    if (originIndex === -1) {
                        return false;
                    }
                }

                if (trimmedDest) {
                    destinationIndex = trip.route.stops.findIndex((s) => {
                        if (isDestCuid) {
                            return s.stopId === trimmedDest;
                        }
                        const stopName = this.cleanStopName(s.stop.name);
                        return (
                            Boolean(cleanDest) &&
                            (stopName.includes(cleanDest) || cleanDest.includes(stopName))
                        );
                    });
                    if (destinationIndex === -1) {
                        return false;
                    }
                }

                if (trimmedOrig && trimmedDest && originIndex >= destinationIndex) {
                    return false;
                }

                if (dateWindow) {
                    const time = trip.departureTime.getTime();
                    if (
                        time < dateWindow.start.getTime() ||
                        time > dateWindow.end.getTime()
                    ) {
                        return false;
                    }
                }

                return true;
            });
        };

        let matches = filterStopOrder(candidateTrips, cleanOrigin, cleanDestination);
        if (matches.length > 0) {
            return matches;
        }

        const canFuzzyOrigin = Boolean(
            cleanOrigin && !CUID_REGEX.test(cleanOrigin)
        );
        const canFuzzyDest = Boolean(
            cleanDestination && !CUID_REGEX.test(cleanDestination)
        );

        if (!canFuzzyOrigin && !canFuzzyDest) {
            return matches;
        }

        // Step 2: Typo-tolerant fallback - resolve closest stop names from Stop table instead of scanning trips
        const allStops = await stopRepository.findAll();
        const candidateNames = allStops.map((s) => s.name);
        const resolvedOrigin = canFuzzyOrigin
            ? this.findClosestStopName(cleanOrigin!, candidateNames) || cleanOrigin
            : cleanOrigin;
        const resolvedDest = canFuzzyDest
            ? this.findClosestStopName(cleanDestination!, candidateNames) || cleanDestination
            : cleanDestination;

        if (resolvedOrigin !== cleanOrigin || resolvedDest !== cleanDestination) {
            candidateTrips =
                tzOffsetMinutes !== undefined
                    ? await tripRepository.searchTrips(
                          resolvedOrigin,
                          resolvedDest,
                          normalizedDate,
                          tzOffsetMinutes
                      )
                    : await tripRepository.searchTrips(
                          resolvedOrigin,
                          resolvedDest,
                          normalizedDate
                      );
            matches = filterStopOrder(candidateTrips, resolvedOrigin, resolvedDest);
        }

        return matches;
    }

    async delete(id: string) {
        await this.findById(id);

        return tripRepository.delete(id);
    }

    async findDriverByUserId(userId: string) {
        return tripRepository.findDriverByUserId(userId);
    }

    async findTripsByBusId(busId: string) {
        return tripRepository.findTripsByBusId(busId);
    }

    async getManifest(
        id: string,
        requester?: { userId: string; role: string }
    ) {
        const trip = await tripRepository.findManifestById(id);

        if (!trip) {
            throw new AppError(404, "Trip not found");
        }

        if (requester?.role === "DRIVER") {
            const driver = await tripRepository.findDriverByUserId(requester.userId);
            if (!driver || driver.assignedBusId !== trip.busId) {
                throw new AppError(
                    403,
                    "Forbidden: You can only view the manifest for trips assigned to your bus"
                );
            }
        }

        const passengers = trip.bookings
            .filter(
                (booking) =>
                    booking.paymentStatus === "PAID" ||
                    booking.paymentStatus === "PENDING"
            )
            .map((booking) => ({
                bookingId: booking.id,
                seatNumber: booking.seat.seatNumber,
                paymentStatus: booking.paymentStatus,
                passengerName: booking.passenger.name,
                passengerEmail: booking.passenger.email,
            }))
            .sort((a, b) => a.seatNumber - b.seatNumber);

        return {
            tripId: trip.id,
            routeName: trip.route.name,
            busNumber: trip.bus.number,
            capacity: trip.bus.capacity,
            passengers,
        };
    }
}

export const tripService = new TripService();