import { z } from 'zod';

const timeOfDay = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:mm');

export const envSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    DATABASE_URL: z.string().min(1).default('file:./data/app.db'),
    /**
     * Only for a hosted libSQL/Turso database (`DATABASE_URL=libsql://…`).
     * Leave empty for a local `file:` database.
     */
    DATABASE_AUTH_TOKEN: z
      .string()
      .optional()
      .transform((value) => (value === '' ? undefined : value)),
    JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 bytes'),
    BUSINESS_TIMEZONE: z.string().min(1).default('Asia/Bangkok'),
    BUSINESS_OPEN: timeOfDay.default('09:00'),
    BUSINESS_CLOSE: timeOfDay.default('18:00'),
    SLOT_MINUTES: z.coerce.number().int().min(5).max(120).default(15),
    /** How far ahead customers may book, in days. */
    BOOKING_HORIZON_DAYS: z.coerce.number().int().min(1).max(365).default(60),
    /** A customer cannot cancel closer than this to the start time. */
    CANCEL_CUTOFF_HOURS: z.coerce.number().int().min(0).max(72).default(2),
    /**
     * Vercel sets this to `1` in its serverless runtime. The app uses it to
     * pick serverless-safe defaults: no in-process cron and a hosted database.
     */
    VERCEL: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    const hosted = env.DATABASE_URL.startsWith('libsql://');
    if (env.VERCEL && !hosted) {
      ctx.addIssue({
        code: 'custom',
        path: ['DATABASE_URL'],
        message:
          'Vercel has no persistent disk. Set DATABASE_URL to a Turso URL ' +
          '(libsql://…) and DATABASE_AUTH_TOKEN before deploying.',
      });
    }
    if (hosted && !env.DATABASE_AUTH_TOKEN) {
      ctx.addIssue({
        code: 'custom',
        path: ['DATABASE_AUTH_TOKEN'],
        message:
          'DATABASE_AUTH_TOKEN is required when DATABASE_URL is a libsql:// URL',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(
      `Invalid environment variables:\n${result.error.issues
        .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
        .join('\n')}`,
    );
  }
  return result.data;
}
