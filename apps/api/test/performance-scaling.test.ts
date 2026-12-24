import { describe, it, expect, spyOn, beforeEach, afterEach } from "bun:test";
import { tripRepository } from "../src/repositories/trip.repository";
import { tripService } from "../src/services/trip.service";
import { stopRepository } from "../src/repositories/stop.repository";
import { busRepository } from "../src/repositories/bus.repository";
import { busLocationRepository } from "../src/repositories/bus-location.repository";
import { busLocationService } from "../src/services/bus-location.service";
import { tripController } from "../src/controllers/trip.controller";
import * as socketModule from "../src/realtime/socket";

describe("Performance & Scaling Optimization Suite", () => {
    describe("TripRepository.buildSearchWhere (Database-level Pushdown)", () => {
        it("should construct Prisma where clause with case-insensitive stop filters and date window", () => {
            const where = tripRepository.buildSearchWhere("Bangalore", "Goa", "2026-11-15");

            expect(where).toBeDefined();

            // Check date filter boundary
            expect(where.departureTime).toBeDefined();
            expect((where.departureTime as any)?.gte).toEqual(new Date("2026-11-15T00:00:00.000Z"));
            expect((where.departureTime as any)?.lte).toEqual(new Date("2026-11-15T23:59:59.999Z"));

            // Check stop relation pushdown
            expect(where.AND).toBeDefined();
            const andConditions = where.AND as any[];
            expect(andConditions.length).toBe(2);

            const originStopCheck = andConditions[0].route.stops.some.stop.name;
            expect(originStopCheck.contains).toBe("Bangalore");
            expect(originStopCheck.mode).toBe("insensitive");

            const destStopCheck = andConditions[1].route.stops.some.stop.name;
            expect(destStopCheck.contains).toBe("Goa");
            expect(destStopCheck.mode).toBe("insensitive");
        });

        it("should build search where clause without date filter when date is not provided", () => {
            const where = tripRepository.buildSearchWhere("Mumbai", "Pune");

            expect(where.departureTime).toBeUndefined();
            const andConditions = where.AND as any[];
            expect(andConditions.length).toBe(2);
        });

        it("should trim whitespace-padded CUIDs and match by stopId", () => {
            const cuid = "cmr256we00004lwuxdd4t3p87";
            const where = tripRepository.buildSearchWhere(`  ${cuid}  `);

            const andConditions = where.AND as any[];
            expect(andConditions.length).toBe(1);
            expect(andConditions[0]).toEqual({
                route: {
                    stops: {
                        some: { stopId: cuid },
                    },
                },
            });
        });

        it("should treat short strings starting with 'c' as stop names instead of CUIDs", () => {
            const where = tripRepository.buildSearchWhere("chennai");
            const andConditions = where.AND as any[];
            expect(andConditions[0].route.stops.some.stop.name).toEqual({
                contains: "chennai",
                mode: "insensitive",
            });
        });

        it("should compute IST (tzOffsetMinutes=-330) date boundaries accurately", () => {
            const where = tripRepository.buildSearchWhere(
                "Bangalore",
                undefined,
                "2026-11-15",
                -330
            );

            expect((where.departureTime as any)?.gte).toEqual(
                new Date("2026-11-14T18:30:00.000Z")
            );
            expect((where.departureTime as any)?.lte).toEqual(
                new Date("2026-11-15T18:29:59.999Z")
            );
        });
    });

    describe("TripService.searchTrips (Sequence Ordering & Typo Fallback)", () => {
        const mockTripForward = {
            id: "trip-fwd-1",
            departureTime: new Date("2026-11-15T10:00:00.000Z"),
            route: {
                stops: [
                    { order: 1, stop: { name: "Bangalore Majestic" } },
                    { order: 2, stop: { name: "Hosur Central" } },
                    { order: 3, stop: { name: "Salem Bus Stand" } },
                ],
            },
        };

        const mockTripReverse = {
            id: "trip-rev-2",
            departureTime: new Date("2026-11-15T10:00:00.000Z"),
            route: {
                stops: [
                    { order: 1, stop: { name: "Salem Bus Stand" } },
                    { order: 2, stop: { name: "Hosur Central" } },
                    { order: 3, stop: { name: "Bangalore Majestic" } },
                ],
            },
        };

        it("should retain trips where origin occurs before destination and reject reverse sequence", async () => {
            const repoSpy = spyOn(tripRepository, "searchTrips").mockResolvedValue([
                mockTripForward,
                mockTripReverse,
            ] as any);

            const results = await tripService.searchTrips("Bangalore", "Salem");

            expect(results.length).toBe(1);
            expect(results[0]?.id).toBe("trip-fwd-1");

            repoSpy.mockRestore();
        });

        it("should fall back to Stop table Levenshtein typo resolution when direct DB query yields no results", async () => {
            let callCount = 0;
            const repoSpy = spyOn(tripRepository, "searchTrips").mockImplementation(async (orig, dest) => {
                callCount++;
                if (orig === "Banaglore" || dest === "Salm") {
                    return []; // Misspelled query returns 0 rows from DB
                }
                if (orig === "Bangalore" && dest === "Salem") {
                    return [mockTripForward] as any; // Resolved typo query returns match
                }
                return [];
            });

            const stopSpy = spyOn(stopRepository, "findAll").mockResolvedValue([
                { id: "s1", name: "Bangalore" },
                { id: "s2", name: "Salem" },
                { id: "s3", name: "Chennai" },
            ] as any);

            const results = await tripService.searchTrips("Banaglore", "Salm");

            expect(results.length).toBe(1);
            expect(results[0]?.id).toBe("trip-fwd-1");
            expect(callCount).toBe(2); // Initial query + targeted corrected query

            repoSpy.mockRestore();
            stopSpy.mockRestore();
        });

        it("should filter out trips if calendar date does not match normalized date", async () => {
            const differentDateTrip = {
                ...mockTripForward,
                departureTime: new Date("2026-11-20T10:00:00.000Z"),
            };
            const repoSpy = spyOn(tripRepository, "searchTrips").mockResolvedValue([differentDateTrip] as any);
            const stopSpy = spyOn(stopRepository, "findAll").mockResolvedValue([]);

            const results = await tripService.searchTrips("Bangalore", "Salem", "2026-11-15");
            expect(results.length).toBe(0);

            repoSpy.mockRestore();
            stopSpy.mockRestore();
        });

        it("should fall back to findAll when only whitespace origin is provided", async () => {
            const findAllSpy = spyOn(tripRepository, "findAll").mockResolvedValue([mockTripForward] as any);
            const searchSpy = spyOn(tripRepository, "searchTrips");

            const results = await tripService.searchTrips("  ");

            expect(findAllSpy).toHaveBeenCalledTimes(1);
            expect(searchSpy).not.toHaveBeenCalled();
            expect(results).toEqual([mockTripForward] as any);

            findAllSpy.mockRestore();
            searchSpy.mockRestore();
        });

        it("should return empty array for invalid or impossible dates without querying repository", async () => {
            const searchSpy = spyOn(tripRepository, "searchTrips");
            const findAllSpy = spyOn(tripRepository, "findAll");

            expect(await tripService.searchTrips("Bangalore", "Salem", "not-a-date")).toEqual([]);
            expect(await tripService.searchTrips(undefined, undefined, "2026-02-31")).toEqual([]);

            expect(searchSpy).not.toHaveBeenCalled();
            expect(findAllSpy).not.toHaveBeenCalled();

            searchSpy.mockRestore();
            findAllSpy.mockRestore();
        });

        it("should support whitespace-padded CUID search and skip Levenshtein fallback on no match", async () => {
            const cuid = "cmr256we00004lwuxdd4t3p87";
            const tripWithStopIds = {
                id: "trip-cuid-1",
                departureTime: new Date("2026-11-15T10:00:00.000Z"),
                route: {
                    stops: [
                        { order: 1, stopId: cuid, stop: { name: "Bangalore Majestic" } },
                        { order: 2, stopId: "cmr256we00005lwuxdd4t3p88", stop: { name: "Salem" } },
                    ],
                },
            };

            const repoSpy = spyOn(tripRepository, "searchTrips").mockResolvedValue([tripWithStopIds] as any);
            const stopSpy = spyOn(stopRepository, "findAll").mockResolvedValue([]);

            const found = await tripService.searchTrips(`  ${cuid}  `);
            expect(found.length).toBe(1);
            expect(found[0]?.id).toBe("trip-cuid-1");
            expect(repoSpy).toHaveBeenCalledWith(cuid, undefined, undefined);

            repoSpy.mockResolvedValueOnce([]);
            const empty = await tripService.searchTrips(`  ${cuid}  `);
            expect(empty).toEqual([]);
            expect(stopSpy).not.toHaveBeenCalled();

            repoSpy.mockRestore();
            stopSpy.mockRestore();
        });

        it("should support single-param origin, destination, and date searches", async () => {
            const repoSpy = spyOn(tripRepository, "searchTrips").mockResolvedValue([mockTripForward] as any);
            const stopSpy = spyOn(stopRepository, "findAll").mockResolvedValue([]);

            const byOrigin = await tripService.searchTrips("Bangalore");
            expect(byOrigin).toHaveLength(1);

            const byDest = await tripService.searchTrips(undefined, "Salem");
            expect(byDest).toHaveLength(1);

            const byDate = await tripService.searchTrips(undefined, undefined, "2026-11-15");
            expect(byDate).toHaveLength(1);
            expect(stopSpy).not.toHaveBeenCalled();

            repoSpy.mockRestore();
            stopSpy.mockRestore();
        });

        it("should apply tzOffsetMinutes=-330 (IST) window when filtering trip departure times", async () => {
            const beforeIstStart = {
                ...mockTripForward,
                id: "before-ist",
                departureTime: new Date("2026-11-14T18:29:59.999Z"),
            };
            const atIstStart = {
                ...mockTripForward,
                id: "at-ist-start",
                departureTime: new Date("2026-11-14T18:30:00.000Z"),
            };
            const atIstEnd = {
                ...mockTripForward,
                id: "at-ist-end",
                departureTime: new Date("2026-11-15T18:29:59.999Z"),
            };
            const afterIstEnd = {
                ...mockTripForward,
                id: "after-ist",
                departureTime: new Date("2026-11-15T18:30:00.000Z"),
            };

            const repoSpy = spyOn(tripRepository, "searchTrips").mockResolvedValue([
                beforeIstStart,
                atIstStart,
                atIstEnd,
                afterIstEnd,
            ] as any);

            const results = await tripService.searchTrips(
                "Bangalore",
                "Salem",
                "2026-11-15",
                -330
            );

            expect(repoSpy).toHaveBeenCalledWith("Bangalore", "Salem", "2026-11-15", -330);
            expect(results.map((t) => t.id)).toEqual(["at-ist-start", "at-ist-end"]);

            repoSpy.mockRestore();
        });
    });

    describe("BusLocationService (1Hz Telemetry Stream & Database Throttling)", () => {
        let mockIo: any;
        let emittedRoomEvents: any[] = [];
        let emittedGlobalEvents: any[] = [];

        beforeEach(() => {
            busLocationService.resetThrottleState();
            emittedRoomEvents = [];
            emittedGlobalEvents = [];

            mockIo = {
                to: (room: string) => ({
                    emit: (event: string, payload: any) => {
                        emittedRoomEvents.push({ room, event, payload });
                    },
                }),
                emit: (event: string, payload: any) => {
                    emittedGlobalEvents.push({ event, payload });
                },
            };

            spyOn(socketModule, "getIO").mockReturnValue(mockIo);
        });

        afterEach(() => {
            busLocationService.resetThrottleState();
        });

        it("should broadcast over WebSockets on every tick but throttle DB writes to once within 30s", async () => {
            const busSpy = spyOn(busRepository, "findById").mockResolvedValue({
                id: "bus-throttle-1",
                number: "KA-01-F-1234",
                capacity: 40,
            } as any);

            let upsertCallCount = 0;
            const upsertSpy = spyOn(busLocationRepository, "upsert").mockImplementation(async (busId, lat, lng, head, spd) => {
                upsertCallCount++;
                return {
                    busId,
                    latitude: lat,
                    longitude: lng,
                    heading: head,
                    speed: spd,
                    updatedAt: new Date(),
                } as any;
            });

            // Simulate 5 consecutive 1Hz ticks (1 second apart)
            for (let i = 0; i < 5; i++) {
                await busLocationService.updateLocation(
                    "bus-throttle-1",
                    12.9716 + i * 0.001,
                    77.5946 + i * 0.001,
                    90,
                    45
                );
            }

            // WebSockets must broadcast on EVERY 1Hz tick (smooth marker animation)
            expect(emittedRoomEvents.length).toBe(5);
            expect(emittedGlobalEvents.length).toBe(5);

            // Database upsert must be throttled: exactly 1 write instead of 5
            expect(upsertCallCount).toBe(1);

            // Bus repository findById should be cached and only called once
            expect(busSpy).toHaveBeenCalledTimes(1);

            busSpy.mockRestore();
            upsertSpy.mockRestore();
        });

        it("should immediately persist to DB when forcePersist is true (stop arrival / trip completion)", async () => {
            spyOn(busRepository, "findById").mockResolvedValue({
                id: "bus-force-1",
                number: "KA-01-F-5678",
                capacity: 40,
            } as any);

            let upsertCount = 0;
            const upsertSpy = spyOn(busLocationRepository, "upsert").mockImplementation(async (busId, lat, lng, head, spd) => {
                upsertCount++;
                return { busId, latitude: lat, longitude: lng, heading: head, speed: spd, updatedAt: new Date() } as any;
            });

            // First tick (persisted)
            await busLocationService.updateLocation("bus-force-1", 12.0, 77.0, 0, 0);
            expect(upsertCount).toBe(1);

            // Second tick without forcePersist (throttled)
            await busLocationService.updateLocation("bus-force-1", 12.01, 77.01, 0, 20);
            expect(upsertCount).toBe(1);

            // Third tick with forcePersist: true (e.g. arrived at bus stop)
            await busLocationService.updateLocation("bus-force-1", 12.02, 77.02, 0, 0, { forcePersist: true });
            expect(upsertCount).toBe(2);

            upsertSpy.mockRestore();
        });

        it("should return the latest in-memory coordinates via getLocation without querying DB", async () => {
            spyOn(busRepository, "findById").mockResolvedValue({
                id: "bus-mem-1",
                number: "KA-01-F-9999",
                capacity: 40,
            } as any);

            const dbFindSpy = spyOn(busLocationRepository, "find");
            spyOn(busLocationRepository, "upsert").mockResolvedValue({} as any);

            await busLocationService.updateLocation("bus-mem-1", 13.0827, 80.2707, 180, 50);

            const location = await busLocationService.getLocation("bus-mem-1");
            expect(location).toBeDefined();
            expect(location?.latitude).toBe(13.0827);
            expect(location?.longitude).toBe(80.2707);

            // Verified: DB was not queried for this live coordinate
            expect(dbFindSpy).toHaveBeenCalledTimes(0);

            dbFindSpy.mockRestore();
        });
    });

    describe("TripController.getAll (Search Query Integration)", () => {
        it("should route to searchTrips when origin and destination query params are provided", async () => {
            const searchSpy = spyOn(tripService, "searchTrips").mockResolvedValue([
                { id: "trip-queried-1" } as any,
            ]);

            let jsonResult: any = null;
            const req: any = {
                query: {
                    origin: "Bangalore",
                    destination: "Goa",
                    date: "2026-11-20",
                },
            };
            const res: any = {
                status: (code: number) => ({
                    json: (data: any) => {
                        jsonResult = data;
                    },
                }),
            };

            await tripController.getAll(req, res, (() => {}) as any);

            expect(searchSpy).toHaveBeenCalledWith("Bangalore", "Goa", "2026-11-20");
            expect(jsonResult).toEqual([{ id: "trip-queried-1" }]);

            searchSpy.mockRestore();
        });

        it("should call findAll when query params are absent", async () => {
            const findAllSpy = spyOn(tripService, "findAll").mockResolvedValue([
                { id: "trip-all-1" } as any,
            ]);

            let jsonResult: any = null;
            const req: any = { query: {} };
            const res: any = {
                status: (code: number) => ({
                    json: (data: any) => {
                        jsonResult = data;
                    },
                }),
            };

            await tripController.getAll(req, res, (() => {}) as any);

            expect(findAllSpy).toHaveBeenCalledTimes(1);
            expect(jsonResult).toEqual([{ id: "trip-all-1" }]);

            findAllSpy.mockRestore();
        });

        it("should route single-param and whitespace queries to searchTrips and reject invalid tzOffsetMinutes", async () => {
            const searchSpy = spyOn(tripService, "searchTrips").mockResolvedValue([]);

            const res: any = {
                status: (_code: number) => ({
                    json: (_data: any) => {},
                }),
            };

            await tripController.getAll({ query: { origin: "  " } } as any, res, (() => {}) as any);
            expect(searchSpy).toHaveBeenCalledWith("  ", undefined, undefined);

            await tripController.getAll(
                { query: { destination: "Salem" } } as any,
                res,
                (() => {}) as any
            );
            expect(searchSpy).toHaveBeenCalledWith(undefined, "Salem", undefined);

            await tripController.getAll(
                { query: { date: "2026-11-15", tzOffsetMinutes: "-330" } } as any,
                res,
                (() => {}) as any
            );
            expect(searchSpy).toHaveBeenCalledWith(undefined, undefined, "2026-11-15", -330);

            let capturedError: any = null;
            for (const badOffset of ["abc", "841", "-841", "12.5"]) {
                capturedError = null;
                await tripController.getAll(
                    { query: { date: "2026-11-15", tzOffsetMinutes: badOffset } } as any,
                    res,
                    ((err: any) => {
                        capturedError = err;
                    }) as any
                );
                expect(capturedError?.statusCode).toBe(400);
                expect(capturedError?.message).toBe("Invalid tzOffsetMinutes");
            }

            searchSpy.mockRestore();
        });
    });
});
