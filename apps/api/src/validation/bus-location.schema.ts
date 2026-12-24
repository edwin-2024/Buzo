import { z } from "zod";

export const updateBusLocationSchema = z.object({
    latitude: z.number().finite().min(-90).max(90),
    longitude: z.number().finite().min(-180).max(180),

    heading: z.number().finite(),

    speed: z.number().finite().min(0),

    forcePersist: z.boolean().optional(),
});

export type UpdateBusLocationInput =
    z.infer<typeof updateBusLocationSchema>;
