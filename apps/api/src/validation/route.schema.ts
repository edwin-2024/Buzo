import { z } from "zod";

export const routeStopSchema = z.object({
    stopId: z.string().cuid(),

    order: z
        .number()
        .int()
        .positive(),

    distanceFromStart: z
        .number()
        .min(0),
});

export const routeStopsSchema = z
    .array(routeStopSchema)
    .min(2, "A route must contain at least two stops")
    .superRefine((stops, ctx) => {
        const seenOrders = new Set<number>();
        for (let i = 0; i < stops.length; i++) {
            const stop = stops[i];
            if (!stop) continue;

            if (seenOrders.has(stop.order)) {
                ctx.addIssue({
                    code: "custom",
                    path: [i, "order"],
                    message: `Duplicate stop order ${stop.order} is not allowed`,
                });
            } else {
                seenOrders.add(stop.order);
            }
        }

        const sorted = stops
            .map((stop, index) => ({ stop, index }))
            .sort((a, b) => a.stop.order - b.stop.order);

        for (let i = 1; i < sorted.length; i++) {
            const prev = sorted[i - 1];
            const curr = sorted[i];
            if (!prev || !curr) continue;

            if (
                curr.stop.order > prev.stop.order &&
                curr.stop.distanceFromStart < prev.stop.distanceFromStart
            ) {
                ctx.addIssue({
                    code: "custom",
                    path: [curr.index, "distanceFromStart"],
                    message: `distanceFromStart for stop order ${curr.stop.order} (${curr.stop.distanceFromStart}) must be >= stop order ${prev.stop.order} (${prev.stop.distanceFromStart})`,
                });
            }
        }
    });

export const createRouteSchema = z.object({
    name: z
        .string()
        .trim()
        .min(2)
        .max(100),

    stops: routeStopsSchema,
});

export const updateRouteSchema =
    createRouteSchema.partial();

export type CreateRouteInput =
    z.infer<typeof createRouteSchema>;

export type UpdateRouteInput =
    z.infer<typeof updateRouteSchema>;