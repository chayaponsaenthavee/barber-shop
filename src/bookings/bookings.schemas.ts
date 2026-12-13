import { z } from 'zod';

const dayKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');

export const availabilityQuerySchema = z.object({
  serviceId: z.coerce.number().int().positive(),
  resourceId: z.coerce.number().int().positive(),
  date: dayKey.optional(),
});
export type AvailabilityQuery = z.infer<typeof availabilityQuerySchema>;

export const createBookingSchema = z.object({
  serviceId: z.number().int().positive(),
  resourceId: z.number().int().positive(),
  startAt: z.coerce.date(),
});
export type CreateBookingBody = z.infer<typeof createBookingSchema>;

export const dayQuerySchema = z.object({
  date: dayKey.optional(),
});
export type DayQuery = z.infer<typeof dayQuerySchema>;

export const bookingStatusSchema = z.object({
  status: z.enum(['completed', 'no_show']),
});
export type BookingStatusBody = z.infer<typeof bookingStatusSchema>;
