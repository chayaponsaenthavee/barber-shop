import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

export const USER_ROLES = ['customer', 'admin'] as const;
export type Role = (typeof USER_ROLES)[number];

export const BOOKING_STATUSES = [
  'confirmed',
  'cancelled',
  'completed',
  'no_show',
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const REMINDER_TYPES = ['reminder_24h', 'reminder_2h'] as const;
export type ReminderType = (typeof REMINDER_TYPES)[number];

export const users = sqliteTable('users', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  passwordHash: text('password_hash').notNull(),
  role: text('role', { enum: USER_ROLES }).notNull().default('customer'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' })
    .notNull()
    .$defaultFn(() => new Date()),
});

/**
 * What a customer books, e.g. "Haircut", 30 minutes, 300 THB.
 * Durations must be a multiple of the slot size.
 */
export const services = sqliteTable('services', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  durationMinutes: integer('duration_minutes').notNull(),
  priceCents: integer('price_cents').notNull(),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
});

/** Who or what delivers the service: a chair, a room, a staff member. */
export const resources = sqliteTable('resources', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  /** true: follow the store's opening hours; false: only the weekly rows below. */
  followBusinessHours: integer('follow_business_hours', { mode: 'boolean' })
    .notNull()
    .default(true),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
});

/** A resource's own opening hours, one row per working weekday (0 = Sunday). */
export const resourceSchedules = sqliteTable(
  'resource_schedules',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    resourceId: integer('resource_id')
      .notNull()
      .references(() => resources.id, { onDelete: 'cascade' }),
    weekday: integer('weekday').notNull(),
    openMinutes: integer('open_minutes').notNull(),
    closeMinutes: integer('close_minutes').notNull(),
  },
  (table) => [
    uniqueIndex('resource_schedules_resource_weekday_unique').on(
      table.resourceId,
      table.weekday,
    ),
  ],
);

/** Full days a single resource is unavailable (holidays, sick leave). */
export const resourceDaysOff = sqliteTable(
  'resource_days_off',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    resourceId: integer('resource_id')
      .notNull()
      .references(() => resources.id, { onDelete: 'cascade' }),
    day: text('day').notNull(),
    reason: text('reason'),
  },
  (table) => [
    uniqueIndex('resource_days_off_resource_day_unique').on(
      table.resourceId,
      table.day,
    ),
  ],
);

/** Full days the whole store is closed. */
export const storeClosures = sqliteTable('store_closures', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  day: text('day').notNull().unique(),
  reason: text('reason'),
});

export const bookings = sqliteTable(
  'bookings',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    serviceId: integer('service_id')
      .notNull()
      .references(() => services.id, { onDelete: 'restrict' }),
    resourceId: integer('resource_id')
      .notNull()
      .references(() => resources.id, { onDelete: 'restrict' }),
    startAt: integer('start_at', { mode: 'timestamp_ms' }).notNull(),
    endAt: integer('end_at', { mode: 'timestamp_ms' }).notNull(),
    status: text('status', { enum: BOOKING_STATUSES })
      .notNull()
      .default('confirmed'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    index('bookings_resource_start_idx').on(table.resourceId, table.startAt),
    index('bookings_user_start_idx').on(table.userId, table.startAt),
  ],
);

/**
 * One row per slot-size chunk of a booking. The composite primary key
 * (resource, slot start) is what makes double booking impossible: two
 * customers racing for the same slot both insert, and the database rejects
 * the second one.
 */
export const bookingSlots = sqliteTable(
  'booking_slots',
  {
    bookingId: integer('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    resourceId: integer('resource_id')
      .notNull()
      .references(() => resources.id, { onDelete: 'restrict' }),
    slotStart: integer('slot_start', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.resourceId, table.slotStart] })],
);

/** Pending reminders for a booking; a cron sends what is due. */
export const notifications = sqliteTable(
  'notifications',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    bookingId: integer('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    type: text('type', { enum: REMINDER_TYPES }).notNull(),
    dueAt: integer('due_at', { mode: 'timestamp_ms' }).notNull(),
    sentAt: integer('sent_at', { mode: 'timestamp_ms' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex('notifications_booking_type_unique').on(
      table.bookingId,
      table.type,
    ),
    index('notifications_due_idx').on(table.dueAt),
  ],
);

/**
 * The `@nestjs/authentication` refresh-token store. `id` is the SHA-256 of
 * the token, never the token itself.
 */
export const refreshTokens = sqliteTable(
  'refresh_tokens',
  {
    id: text('id').primaryKey(),
    familyId: text('family_id').notNull(),
    userId: text('user_id').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    familyExpiresAt: integer('family_expires_at', {
      mode: 'timestamp_ms',
    }).notNull(),
    usedAt: integer('used_at', { mode: 'timestamp_ms' }),
    claims: text('claims'),
  },
  (table) => [
    index('refresh_tokens_family_idx').on(table.familyId),
    index('refresh_tokens_user_idx').on(table.userId),
  ],
);

export const revokedTokenFamilies = sqliteTable('revoked_token_families', {
  familyId: text('family_id').primaryKey(),
  userId: text('user_id').notNull(),
  revokedAt: integer('revoked_at', { mode: 'timestamp_ms' }).notNull(),
});

/**
 * Append-only history of what people did: who, what, when, from where.
 * Rows are written through `AuditService` and never updated or deleted by the
 * application. `metadata` holds a JSON object with the before/after values.
 */
export const auditLogs = sqliteTable(
  'audit_logs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    actorId: integer('actor_id'),
    actorEmail: text('actor_email'),
    actorRole: text('actor_role', { enum: USER_ROLES }),
    action: text('action').notNull(),
    entityType: text('entity_type'),
    entityId: text('entity_id'),
    summary: text('summary').notNull(),
    metadata: text('metadata'),
    ip: text('ip'),
    userAgent: text('user_agent'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    index('audit_logs_created_idx').on(table.createdAt),
    index('audit_logs_action_idx').on(table.action),
    index('audit_logs_actor_idx').on(table.actorId),
  ],
);

export type User = typeof users.$inferSelect;
export type Service = typeof services.$inferSelect;
export type Resource = typeof resources.$inferSelect;
export type Booking = typeof bookings.$inferSelect;
export type Notification = typeof notifications.$inferSelect;
export type AuditLog = typeof auditLogs.$inferSelect;
