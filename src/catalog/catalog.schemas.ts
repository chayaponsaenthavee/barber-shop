import { z } from 'zod';

export const createServiceSchema = z.object({
  name: z.string().trim().min(1).max(120),
  durationMinutes: z
    .number()
    .int()
    .positive()
    .max(8 * 60),
  priceCents: z.number().int().min(0).max(10_000_000),
});
export type CreateServiceBody = z.infer<typeof createServiceSchema>;

export const updateServiceSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    durationMinutes: z
      .number()
      .int()
      .positive()
      .max(8 * 60)
      .optional(),
    priceCents: z.number().int().min(0).max(10_000_000).optional(),
    active: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Provide at least one field to update',
  });
export type UpdateServiceBody = z.infer<typeof updateServiceSchema>;

export const createResourceSchema = z.object({
  name: z.string().trim().min(1).max(120),
});
export type CreateResourceBody = z.infer<typeof createResourceSchema>;

const timeOfDay = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:mm');

const weeklyWindowSchema = z
  .object({
    weekday: z.number().int().min(0).max(6),
    open: timeOfDay,
    close: timeOfDay,
  })
  .refine((window) => window.open < window.close, {
    message: 'close must be later than open',
    path: ['close'],
  });

export const scheduleSchema = z.object({
  followBusinessHours: z.boolean().default(true),
  weekly: z.array(weeklyWindowSchema).max(7).default([]),
});
export type ScheduleBody = z.infer<typeof scheduleSchema>;

export const dayOffSchema = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD'),
  reason: z.string().trim().max(200).optional(),
});
export type DayOffBody = z.infer<typeof dayOffSchema>;

export const closureSchema = dayOffSchema;
export type ClosureBody = z.infer<typeof closureSchema>;

export const dayParamSchema = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD'),
});
export type DayParam = z.infer<typeof dayParamSchema>;
