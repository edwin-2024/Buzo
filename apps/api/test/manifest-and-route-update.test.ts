import { describe, it, expect, spyOn, beforeAll, afterAll, afterEach } from "bun:test";
import { createServer, type Server } from "http";
import app from "../src/app";
import { signToken } from "../src/lib/jwt";
import { tripRepository, TripRepository } from "../src/repositories/trip.repository";
import { routeRepository, RouteRepository } from "../src/repositories/route.repository";
import { routeService } from "../src/services/route.service";
import { stopRepository } from "../src/repositories/stop.repository";
import { BookingRepository, bookingRepository } from "../src/repositories/booking.repository";
import { bookingService } from "../src/services/booking.service";
import { busLocationService } from "../src/services/bus-location.service";
import { tokenRevocationService } from "../src/services/token-revocation.service";
import { createRouteSchema, updateRouteSchema } from "../src/validation/route.schema";
import { tripService } from "../src/services/trip.service";
import { AppError } from "../src/middleware/error.middleware";

describe("Trip Manifest Endpoint & Route Stops Update Suite", () => {
    const spies: Array<{ mockRestore: () => void }> = [];

    afterEach(() => {
        while (spies.length > 0) {
            spies.pop()?.mockRestore();
        }
        tokenRevocationService.clearForTesting();
    });

    describe("GET /api/trips/:id/manifest", () => {
        let server: Server;
        let baseUrl: string;

        const passengerToken = signToken({ userId: "passenger-user-1", role: "PASSENGER" });
        const assignedDriverToken = signToken({ userId: "driver-user-1", role: "DRIVER" });
        const otherDriverToken = signToken({ userId: "driver-user-2", role: "DRIVER" });
        const adminToken = signToken({ userId: "admin-user-1", role: "ADMIN" });

        const mockTrip = {
            id: "trip-manifest-1",
            busId: "bus-100",
            routeId: "route-100",
            bus: { id: "bus-100", number: "KA-01-BZ-100", capacity: 40 },
            route: { id: "route-100", name: "Bangalore - Mysore Express", stops: [] },
        };

        const mockTripWithBookings = {
            ...mockTrip,
            bookings: [
                {
                    id: "booking-seat-12",
                    paymentStatus: "PENDING",
                    seat: { seatNumber: 12 },
                    passenger: {
                        id: "u-2",
                        name: "Bob Pending",
                        email: "bob@example.com",
                        password: "hashed-secret-should-never-leak",
                    },
                },
                {
                    id: "booking-seat-3",
                    paymentStatus: "PAID",
                    seat: { seatNumber: 3 },
                    passenger: {
                        id: "u-1",
                        name: "Alice Paid",
                        email: "alice@example.com",
                        password: "hashed-secret-should-never-leak",
                    },
                },
                {
                    id: "booking-refunded",
                    paymentStatus: "REFUNDED",
                    seat: { seatNumber: 5 },
                    passenger: {
                        id: "u-3",
                        name: "Charlie Refunded",
                        email: "charlie@example.com",
                    },
                },
            ],
        };

        beforeAll((done) => {
            server = createServer(app);
            server.listen(0, () => {
                const port = (server.address() as any).port;
                baseUrl = `http://127.0.0.1:${port}/api/trips`;
                done();
            });
        });

        afterAll((done) => {
            server.close(done);
        });

        it("should return 401 when request is unauthenticated", async () => {
            const response = await fetch(`${baseUrl}/trip-manifest-1/manifest`);
            expect(response.status).toBe(401);
        });

        it("should return 401 when token is revoked", async () => {
            const token = signToken({ userId: "driver-revoked", role: "DRIVER" });
            tokenRevocationService.revokeToken(token);

            const response = await fetch(`${baseUrl}/trip-manifest-1/manifest`, {
                headers: { Authorization: `Bearer ${token}` },
            });
            expect(response.status).toBe(401);
        });

        it("should return 403 when authenticated as PASSENGER", async () => {
            const response = await fetch(`${baseUrl}/trip-manifest-1/manifest`, {
                headers: { Authorization: `Bearer ${passengerToken}` },
            });
            expect(response.status).toBe(403);
            const data = (await response.json()) as any;
            expect(data.message).toContain("Insufficient permissions");
        });

        it("should return 403 when DRIVER is assigned to a different bus without double trip lookup or PII leakage", async () => {
            const findByIdSpy = spyOn(tripRepository, "findById");
            spies.push(
                findByIdSpy,
                spyOn(tripRepository, "findManifestById").mockResolvedValue(
                    mockTripWithBookings as any
                ),
                spyOn(tripRepository, "findDriverByUserId").mockResolvedValue({
                    id: "driver-rec-2",
                    userId: "driver-user-2",
                    assignedBusId: "bus-999",
                } as any)
            );

            const response = await fetch(`${baseUrl}/trip-manifest-1/manifest`, {
                headers: { Authorization: `Bearer ${otherDriverToken}` },
            });

            expect(response.status).toBe(403);
            const rawText = await response.text();
            expect(rawText).not.toContain("alice@example.com");
            expect(rawText).not.toContain("passengers");
            const data = JSON.parse(rawText) as any;
            expect(data.message).toContain("Forbidden");
            expect(findByIdSpy).not.toHaveBeenCalled();
        });

        it("should return 403 when DRIVER has no assigned bus", async () => {
            const findByIdSpy = spyOn(tripRepository, "findById");
            spies.push(
                findByIdSpy,
                spyOn(tripRepository, "findManifestById").mockResolvedValue(
                    mockTripWithBookings as any
                ),
                spyOn(tripRepository, "findDriverByUserId").mockResolvedValue({
                    id: "driver-rec-unassigned",
                    userId: "driver-user-2",
                    assignedBusId: null,
                } as any)
            );

            const response = await fetch(`${baseUrl}/trip-manifest-1/manifest`, {
                headers: { Authorization: `Bearer ${otherDriverToken}` },
            });

            expect(response.status).toBe(403);
            expect(findByIdSpy).not.toHaveBeenCalled();
        });

        it("should return 404 when trip does not exist for DRIVER", async () => {
            const findByIdSpy = spyOn(tripRepository, "findById");
            spies.push(
                findByIdSpy,
                spyOn(tripRepository, "findManifestById").mockResolvedValue(null)
            );

            const response = await fetch(`${baseUrl}/missing-trip/manifest`, {
                headers: { Authorization: `Bearer ${assignedDriverToken}` },
            });

            expect(response.status).toBe(404);
            const data = (await response.json()) as any;
            expect(data.message).toBe("Trip not found");
            expect(findByIdSpy).not.toHaveBeenCalled();
        });

        it("should return 404 when trip does not exist for ADMIN", async () => {
            spies.push(spyOn(tripRepository, "findManifestById").mockResolvedValue(null));

            const response = await fetch(`${baseUrl}/missing-trip/manifest`, {
                headers: { Authorization: `Bearer ${adminToken}` },
            });

            expect(response.status).toBe(404);
            const data = (await response.json()) as any;
            expect(data.message).toBe("Trip not found");
        });

        it("should return 200 with ordered safe manifest for assigned DRIVER without double lookup and never expose password", async () => {
            const findByIdSpy = spyOn(tripRepository, "findById");
            spies.push(
                findByIdSpy,
                spyOn(tripRepository, "findDriverByUserId").mockResolvedValue({
                    id: "driver-rec-1",
                    userId: "driver-user-1",
                    assignedBusId: "bus-100",
                } as any),
                spyOn(tripRepository, "findManifestById").mockResolvedValue(
                    mockTripWithBookings as any
                )
            );

            const response = await fetch(`${baseUrl}/trip-manifest-1/manifest`, {
                headers: { Authorization: `Bearer ${assignedDriverToken}` },
            });

            expect(response.status).toBe(200);
            expect(findByIdSpy).not.toHaveBeenCalled();
            const rawText = await response.text();
            expect(rawText).not.toContain("hashed-secret-should-never-leak");
            expect(rawText).not.toContain("password");

            const data = JSON.parse(rawText);
            expect(data).toEqual({
                tripId: "trip-manifest-1",
                routeName: "Bangalore - Mysore Express",
                busNumber: "KA-01-BZ-100",
                capacity: 40,
                passengers: [
                    {
                        bookingId: "booking-seat-3",
                        seatNumber: 3,
                        paymentStatus: "PAID",
                        passengerName: "Alice Paid",
                        passengerEmail: "alice@example.com",
                    },
                    {
                        bookingId: "booking-seat-12",
                        seatNumber: 12,
                        paymentStatus: "PENDING",
                        passengerName: "Bob Pending",
                        passengerEmail: "bob@example.com",
                    },
                ],
            });
        });

        it("should return 200 with manifest for ADMIN without requiring driver bus ownership", async () => {
            const driverLookupSpy = spyOn(tripRepository, "findDriverByUserId");
            spies.push(
                driverLookupSpy,
                spyOn(tripRepository, "findManifestById").mockResolvedValue(
                    mockTripWithBookings as any
                )
            );

            const response = await fetch(`${baseUrl}/trip-manifest-1/manifest`, {
                headers: { Authorization: `Bearer ${adminToken}` },
            });

            expect(response.status).toBe(200);
            const data = (await response.json()) as any;
            expect(data.tripId).toBe("trip-manifest-1");
            expect(data.passengers).toHaveLength(2);
            expect(driverLookupSpy).not.toHaveBeenCalled();
        });

        it("TripRepository.findManifestById should query safe passenger select without password", async () => {
            let capturedArgs: any = null;
            const repo = new TripRepository({
                trip: {
                    findUnique: async (args: any) => {
                        capturedArgs = args;
                        return mockTripWithBookings;
                    },
                },
            } as any);

            const result = await repo.findManifestById("trip-manifest-1");
            expect(result).toBeDefined();
            expect(capturedArgs.where).toEqual({ id: "trip-manifest-1" });
            expect(capturedArgs.include.bookings.where.paymentStatus.in).toEqual([
                "PAID",
                "PENDING",
            ]);
            expect(capturedArgs.include.bookings.include.passenger.select).toEqual({
                id: true,
                name: true,
                email: true,
            });
            expect(capturedArgs.include.bookings.include.passenger.select.password).toBeUndefined();
            expect(capturedArgs.include.bookings.orderBy).toEqual({
                seat: { seatNumber: "asc" },
            });
        });
    });

    describe("RouteService.update & RouteRepository.update (Stops Update)", () => {
        const existingRoute = {
            id: "route-1",
            name: "Old Corridor",
            stops: [
                {
                    routeId: "route-1",
                    stopId: "stop-a",
                    order: 1,
                    distanceFromStart: 0,
                    stop: { id: "stop-a", name: "Stop A", latitude: 12.9, longitude: 77.5 },
                },
                {
                    routeId: "route-1",
                    stopId: "stop-b",
                    order: 2,
                    distanceFromStart: 50,
                    stop: { id: "stop-b", name: "Stop B", latitude: 13.0, longitude: 77.6 },
                },
            ],
        };

        it("should preserve name-only update behavior without querying stops", async () => {
            const stopLookupSpy = spyOn(stopRepository, "findManyByIds");
            const repoUpdateSpy = spyOn(routeRepository, "update").mockResolvedValue({
                ...existingRoute,
                name: "Renamed Corridor",
            } as any);

            spies.push(
                spyOn(routeRepository, "findById").mockResolvedValue(existingRoute as any),
                spyOn(routeRepository, "findByName").mockResolvedValue(null),
                stopLookupSpy,
                repoUpdateSpy
            );

            const updated = await routeService.update("route-1", { name: "Renamed Corridor" });

            expect(updated.name).toBe("Renamed Corridor");
            expect(stopLookupSpy).not.toHaveBeenCalled();
            expect(repoUpdateSpy).toHaveBeenCalledWith("route-1", { name: "Renamed Corridor" });
        });

        it("should reject duplicate route name belonging to another route", async () => {
            const repoUpdateSpy = spyOn(routeRepository, "update");
            spies.push(
                spyOn(routeRepository, "findById").mockResolvedValue(existingRoute as any),
                spyOn(routeRepository, "findByName").mockResolvedValue({
                    id: "route-other",
                    name: "Taken Corridor",
                } as any),
                repoUpdateSpy
            );

            await expect(
                routeService.update("route-1", { name: "Taken Corridor" })
            ).rejects.toThrow("Route already exists");
            expect(repoUpdateSpy).not.toHaveBeenCalled();
        });

        it("should throw when one or more stopIds do not exist", async () => {
            const repoUpdateSpy = spyOn(routeRepository, "update");
            spies.push(
                spyOn(routeRepository, "findById").mockResolvedValue(existingRoute as any),
                spyOn(stopRepository, "findManyByIds").mockResolvedValue([
                    { id: "stop-a", name: "Stop A" },
                ] as any),
                repoUpdateSpy
            );

            await expect(
                routeService.update("route-1", {
                    stops: [
                        { stopId: "stop-a", order: 1, distanceFromStart: 0 },
                        { stopId: "stop-missing", order: 2, distanceFromStart: 40 },
                    ],
                })
            ).rejects.toThrow("One or more stops do not exist");
            expect(repoUpdateSpy).not.toHaveBeenCalled();
        });

        it("should reject duplicate stopIds in update payload", async () => {
            const repoUpdateSpy = spyOn(routeRepository, "update");
            spies.push(
                spyOn(routeRepository, "findById").mockResolvedValue(existingRoute as any),
                repoUpdateSpy
            );

            await expect(
                routeService.update("route-1", {
                    stops: [
                        { stopId: "stop-a", order: 1, distanceFromStart: 0 },
                        { stopId: "stop-a", order: 2, distanceFromStart: 25 },
                    ],
                })
            ).rejects.toThrow("Duplicate stop IDs are not allowed");
            expect(repoUpdateSpy).not.toHaveBeenCalled();
        });

        it("RouteService.update should validate stops and delegate name + stops to RouteRepository.update", async () => {
            const newStopsInput = [
                { stopId: "stop-b", order: 1, distanceFromStart: 0 },
                { stopId: "stop-c", order: 2, distanceFromStart: 85 },
            ];
            const expectedUpdatedRoute = {
                id: "route-1",
                name: "Updated Corridor",
                stops: [
                    {
                        routeId: "route-1",
                        stopId: "stop-b",
                        order: 1,
                        distanceFromStart: 0,
                        stop: { id: "stop-b", name: "Stop B" },
                    },
                    {
                        routeId: "route-1",
                        stopId: "stop-c",
                        order: 2,
                        distanceFromStart: 85,
                        stop: { id: "stop-c", name: "Stop C" },
                    },
                ],
            };

            const repoUpdateSpy = spyOn(routeRepository, "update").mockResolvedValue(
                expectedUpdatedRoute as any
            );

            spies.push(
                spyOn(routeRepository, "findById").mockResolvedValue(existingRoute as any),
                spyOn(routeRepository, "findByName").mockResolvedValue(null),
                spyOn(stopRepository, "findManyByIds").mockResolvedValue([
                    { id: "stop-b", name: "Stop B" },
                    { id: "stop-c", name: "Stop C" },
                ] as any),
                repoUpdateSpy
            );

            const result = await routeService.update("route-1", {
                name: "Updated Corridor",
                stops: newStopsInput,
            });

            expect(repoUpdateSpy).toHaveBeenCalledWith("route-1", {
                name: "Updated Corridor",
                stops: newStopsInput,
            });
            expect(result).toEqual(expectedUpdatedRoute as any);
        });

        it("RouteRepository.update should atomically replace RouteStop entries inside $transaction", async () => {
            const newStopsInput = [
                { stopId: "stop-b", order: 1, distanceFromStart: 0 },
                { stopId: "stop-c", order: 2, distanceFromStart: 85 },
            ];

            let usedTransaction = false;
            let deletedWhere: any = null;
            let updateArgs: any = null;

            const repo = new RouteRepository({
                $transaction: async (cb: any) => {
                    usedTransaction = true;
                    return cb({
                        routeStop: {
                            deleteMany: async (args: any) => {
                                deletedWhere = args.where;
                                return { count: 2 };
                            },
                        },
                        route: {
                            update: async (args: any) => {
                                updateArgs = args;
                                return { id: "route-1", name: "Updated Corridor", stops: [] };
                            },
                        },
                    });
                },
            } as any);

            await repo.update("route-1", {
                name: "Updated Corridor",
                stops: newStopsInput,
            });

            expect(usedTransaction).toBe(true);
            expect(deletedWhere).toEqual({ routeId: "route-1" });
            expect(updateArgs.where).toEqual({ id: "route-1" });
            expect(updateArgs.data.name).toBe("Updated Corridor");
            expect(updateArgs.data.stops.create).toEqual([
                { order: 1, distanceFromStart: 0, stop: { connect: { id: "stop-b" } } },
                { order: 2, distanceFromStart: 85, stop: { connect: { id: "stop-c" } } },
            ]);
            expect(updateArgs.include).toEqual({
                stops: {
                    include: { stop: true },
                    orderBy: { order: "asc" },
                },
            });
        });

        it("RouteRepository.update should update only stops without name when name is omitted", async () => {
            const txCalls: string[] = [];
            let updateArgs: any = null;

            const repo = new RouteRepository({
                $transaction: async (cb: any) =>
                    cb({
                        routeStop: {
                            deleteMany: async () => {
                                txCalls.push("deleteMany");
                                return { count: 2 };
                            },
                        },
                        route: {
                            update: async (args: any) => {
                                txCalls.push("update");
                                updateArgs = args;
                                return { ...existingRoute, stops: [] };
                            },
                        },
                    }),
            } as any);

            await repo.update("route-1", {
                stops: [
                    { stopId: "stop-a", order: 1, distanceFromStart: 0 },
                    { stopId: "stop-b", order: 2, distanceFromStart: 30 },
                ],
            });

            expect(txCalls).toEqual(["deleteMany", "update"]);
            expect(updateArgs.data.name).toBeUndefined();
            expect(updateArgs.include).toEqual({
                stops: {
                    include: { stop: true },
                    orderBy: { order: "asc" },
                },
            });
        });

        it("RouteRepository.update should update name directly without transaction when stops are omitted", async () => {
            let usedTransaction = false;
            let directUpdateArgs: any = null;

            const repo = new RouteRepository({
                $transaction: async () => {
                    usedTransaction = true;
                },
                route: {
                    update: async (args: any) => {
                        directUpdateArgs = args;
                        return { ...existingRoute, name: "Name Only" };
                    },
                },
            } as any);

            const result = await repo.update("route-1", "Name Only");
            expect(usedTransaction).toBe(false);
            expect(directUpdateArgs.where).toEqual({ id: "route-1" });
            expect(directUpdateArgs.data).toEqual({ name: "Name Only" });
            expect(result.name).toBe("Name Only");
        });
    });

    describe("BookingRepository route stops inclusion", () => {
        it("should include nested route stops ordered ascending on findAll, findMyBookings, findById, createBooking, and create", async () => {
            const expectedTripInclude = {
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
            };

            const capturedIncludes: Record<string, any> = {};

            const repo = new BookingRepository({
                booking: {
                    findMany: async (args: any) => {
                        const key = args.where ? "findMyBookings" : "findAll";
                        capturedIncludes[key] = args.include;
                        return [];
                    },
                    findUnique: async (args: any) => {
                        capturedIncludes.findById = args.include;
                        return null;
                    },
                    create: async (args: any) => {
                        capturedIncludes.create = args.include;
                        return {};
                    },
                },
                $transaction: async (cb: any) =>
                    cb({
                        booking: {
                            findMany: async () => [],
                            create: async (args: any) => {
                                capturedIncludes.createBooking = args.include;
                                return {};
                            },
                        },
                        seat: {
                            updateMany: async () => ({ count: 1 }),
                        },
                    }),
            } as any);

            await repo.findAll();
            await repo.findMyBookings("p1");
            await repo.findById("b1");
            await repo.create({} as any);
            await repo.createBooking({} as any, ["seat-1"]);

            expect(capturedIncludes.findAll.trip).toEqual(expectedTripInclude);
            expect(capturedIncludes.findMyBookings.trip).toEqual(expectedTripInclude);
            expect(capturedIncludes.findById.trip).toEqual(expectedTripInclude);
            expect(capturedIncludes.create.trip).toEqual(expectedTripInclude);
            expect(capturedIncludes.createBooking.trip).toEqual(expectedTripInclude);
        });
    });

    describe("GET /api/buses/locations route precedence", () => {
        let server: Server;
        let baseUrl: string;

        beforeAll((done) => {
            server = createServer(app);
            server.listen(0, () => {
                const port = (server.address() as any).port;
                baseUrl = `http://127.0.0.1:${port}`;
                done();
            });
        });

        afterAll((done) => {
            server.close(done);
        });

        it("should route GET /api/buses/locations to busLocationController.getAll instead of GET /api/buses/:id", async () => {
            spies.push(
                spyOn(busLocationService, "getAllLocations").mockResolvedValue([
                    { busId: "bus-1", latitude: 12.97, longitude: 77.59, speed: 45 },
                ] as any)
            );

            const res = await fetch(`${baseUrl}/api/buses/locations`);
            expect(res.status).toBe(200);
            const data = (await res.json()) as any[];
            expect(Array.isArray(data)).toBe(true);
            expect(data[0]?.busId).toBe("bus-1");
        });
    });

    describe("Route Schema Stop Order & Monotonic Distance Validation", () => {
        const stop1 = "cmr256we00004lwuxdd4t3p87";
        const stop2 = "cmr256we00005lwuxdd4t3p88";
        const stop3 = "cmr256we00006lwuxdd4t3p89";

        it("should accept unique orders with monotonic non-decreasing distances even when unsorted", () => {
            const parsed = createRouteSchema.safeParse({
                name: "City Loop",
                stops: [
                    { stopId: stop3, order: 3, distanceFromStart: 40 },
                    { stopId: stop1, order: 1, distanceFromStart: 0 },
                    { stopId: stop2, order: 2, distanceFromStart: 40 },
                ],
            });

            expect(parsed.success).toBe(true);
        });

        it("should reject duplicate stop order values on create and update", () => {
            const payload = {
                name: "Duplicate Order Route",
                stops: [
                    { stopId: stop1, order: 1, distanceFromStart: 0 },
                    { stopId: stop2, order: 1, distanceFromStart: 20 },
                ],
            };

            const createResult = createRouteSchema.safeParse(payload);
            const updateResult = updateRouteSchema.safeParse({ stops: payload.stops });

            expect(createResult.success).toBe(false);
            expect(updateResult.success).toBe(false);
            if (!createResult.success) {
                expect(createResult.error.issues[0]?.message).toContain("Duplicate stop order 1");
            }
        });

        it("should reject decreasing distanceFromStart when sorted by order", () => {
            const result = updateRouteSchema.safeParse({
                stops: [
                    { stopId: stop2, order: 2, distanceFromStart: 15 },
                    { stopId: stop1, order: 1, distanceFromStart: 30 },
                    { stopId: stop3, order: 3, distanceFromStart: 45 },
                ],
            });

            expect(result.success).toBe(false);
            if (!result.success) {
                expect(result.error.issues[0]?.path).toEqual(["stops", 0, "distanceFromStart"]);
                expect(result.error.issues[0]?.message).toContain("must be >=");
            }
        });
    });

    describe("TripRepository.findTripsByBusId, TripService AppError(404), and BookingService.findMyBookings", () => {
        it("should fetch all active trips ascending and cap COMPLETED trips to 25 descending", async () => {
            const capturedCalls: any[] = [];
            const activeTrip = { id: "trip-active-1", status: "IN_PROGRESS" };
            const completedTrip = { id: "trip-completed-1", status: "COMPLETED" };

            const repo = new TripRepository({
                trip: {
                    findMany: async (args: any) => {
                        capturedCalls.push(args);
                        return args.where.status === "COMPLETED" ? [completedTrip] : [activeTrip];
                    },
                },
            } as any);

            const results = await repo.findTripsByBusId("bus-1");

            expect(results).toEqual([activeTrip, completedTrip] as any);
            expect(capturedCalls).toHaveLength(2);
            expect(capturedCalls[0]).toEqual({
                where: {
                    busId: "bus-1",
                    status: {
                        in: ["SCHEDULED", "BOARDING", "IN_PROGRESS"],
                    },
                },
                include: {
                    bus: true,
                    route: {
                        include: {
                            stops: {
                                include: { stop: true },
                                orderBy: { order: "asc" },
                            },
                        },
                    },
                },
                orderBy: { departureTime: "asc" },
            });
            expect(capturedCalls[1]).toEqual({
                where: {
                    busId: "bus-1",
                    status: "COMPLETED",
                },
                include: capturedCalls[0].include,
                orderBy: { departureTime: "desc" },
                take: 25,
            });
        });

        it("should throw AppError(404) in tripService.findById and tripService.getManifest", async () => {
            spies.push(
                spyOn(tripRepository, "findById").mockResolvedValue(null),
                spyOn(tripRepository, "findManifestById").mockResolvedValue(null)
            );

            await expect(tripService.findById("missing")).rejects.toMatchObject({
                name: "AppError",
                statusCode: 404,
                message: "Trip not found",
            });
            try {
                await tripService.getManifest("missing");
                throw new Error("Expected AppError");
            } catch (err) {
                expect(err).toBeInstanceOf(AppError);
                expect((err as AppError).statusCode).toBe(404);
                expect((err as AppError).message).toBe("Trip not found");
            }
        });

        it("should not invoke cleanupExpiredReservations during bookingService.findMyBookings", async () => {
            const cleanupSpy = spyOn(bookingService, "cleanupExpiredReservations").mockResolvedValue({
                releasedCount: 0,
                tripIds: [],
                seatIds: [],
            } as any);
            const releaseSpy = spyOn(
                bookingRepository,
                "releaseExpiredReservationsForPassenger"
            ).mockResolvedValue({
                releasedCount: 0,
                tripSeatMap: [],
            });
            const repoSpy = spyOn(bookingRepository, "findMyBookings").mockResolvedValue([]);

            try {
                const result = await bookingService.findMyBookings("passenger-1");
                expect(result).toEqual([]);
                expect(cleanupSpy).not.toHaveBeenCalled();
                expect(releaseSpy).toHaveBeenCalledWith("passenger-1");
                expect(repoSpy).toHaveBeenCalledWith("passenger-1");
            } finally {
                cleanupSpy.mockRestore();
                releaseSpy.mockRestore();
                repoSpy.mockRestore();
            }
        });
    });
});
