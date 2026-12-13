import { z } from 'zod';

export const customerListSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
  q: z.string().trim().min(1).max(120).optional(),
});
export type CustomerListQuery = z.infer<typeof customerListSchema>;

export const customerIdSchema = z.coerce.number().int().positive();
