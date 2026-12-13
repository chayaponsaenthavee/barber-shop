import { z } from 'zod';

export const auditListSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(30),
  offset: z.coerce.number().int().min(0).default(0),
  action: z.string().trim().min(1).max(60).optional(),
  q: z.string().trim().min(1).max(120).optional(),
});
export type AuditListQuery = z.infer<typeof auditListSchema>;
