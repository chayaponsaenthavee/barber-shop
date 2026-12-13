import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, desc, eq, gte, isNull, lt } from 'drizzle-orm';
import type { Database } from '../db/database.module.js';
import {
  bookings,
  bookingSlots,
  notifications,
  resources,
  services,
  users,
  type Booking,
  type BookingStatus,
  type ReminderType,
} from '../db/schema.js';

export interface CreateBookingInput {
  userId: number;
  serviceId: number;
  resourceId: number;
  startAt: Date;
  endAt: Date;
  slots: Date[];
  reminders: { type: ReminderType; dueAt: Date }[];
}

export interface BookingWithNames {
  id: number;
  userId: number;
  customerName: string;
  customerEmail: string;
  startAt: Date;
  endAt: Date;
  status: BookingStatus;
  serviceId: number;
  serviceName: string;
  resourceId: number;
  resourceName: string;
  createdAt: Date;
}

export interface ReminderWithBooking {
  id: number;
  type: ReminderType;
  dueAt: Date;
  bookingId: number;
  startAt: Date;
  customerName: string;
  customerEmail: string;
  serviceName: string;
  resourceName: string;
}

const withNames = {
  id: bookings.id,
  userId: bookings.userId,
  customerName: users.name,
  customerEmail: users.email,
  startAt: bookings.startAt,
  endAt: bookings.endAt,
  status: bookings.status,
  serviceId: bookings.serviceId,
  serviceName: services.name,
  resourceId: bookings.resourceId,
  resourceName: resources.name,
  createdAt: bookings.createdAt,
};

function withNameJoins(db: Database) {
  return db
    .select(withNames)
    .from(bookings)
    .innerJoin(users, eq(bookings.userId, users.id))
    .innerJoin(services, eq(bookings.serviceId, services.id))
    .innerJoin(resources, eq(bookings.resourceId, resources.id));
}

@Injectable()
export class BookingsRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /**
   * Booking, its slots and its reminders land in one transaction. When two
   * requests race, the composite primary key of `booking_slots` rejects the
   * loser's insert and the whole transaction (booking row included) rolls
   * back.
   */
  async create(input: CreateBookingInput): Promise<Booking> {
    return this.db.transaction(async (tx) => {
      const [booking] = await tx
        .insert(bookings)
        .values({
          userId: input.userId,
          serviceId: input.serviceId,
          resourceId: input.resourceId,
          startAt: input.startAt,
          endAt: input.endAt,
        })
        .returning();

      await tx.insert(bookingSlots).values(
        input.slots.map((slotStart) => ({
          bookingId: booking.id,
          resourceId: input.resourceId,
          slotStart,
        })),
      );

      if (input.reminders.length > 0) {
        await tx.insert(notifications).values(
          input.reminders.map((reminder) => ({
            bookingId: booking.id,
            type: reminder.type,
            dueAt: reminder.dueAt,
          })),
        );
      }

      return booking;
    });
  }

  async findById(id: number): Promise<Booking | null> {
    const [row] = await this.db
      .select()
      .from(bookings)
      .where(eq(bookings.id, id))
      .limit(1);
    return row ?? null;
  }

  async findWithNamesById(id: number): Promise<BookingWithNames | null> {
    const [row] = await withNameJoins(this.db)
      .where(eq(bookings.id, id))
      .limit(1);
    return row ?? null;
  }

  async listForUser(userId: number): Promise<BookingWithNames[]> {
    return withNameJoins(this.db)
      .where(eq(bookings.userId, userId))
      .orderBy(desc(bookings.startAt));
  }

  async listBetween(from: Date, to: Date): Promise<BookingWithNames[]> {
    return withNameJoins(this.db)
      .where(and(gte(bookings.startAt, from), lt(bookings.startAt, to)))
      .orderBy(asc(bookings.startAt));
  }

  async takenSlotStarts(
    resourceId: number,
    from: Date,
    to: Date,
  ): Promise<Date[]> {
    const rows = await this.db
      .select({ slotStart: bookingSlots.slotStart })
      .from(bookingSlots)
      .where(
        and(
          eq(bookingSlots.resourceId, resourceId),
          gte(bookingSlots.slotStart, from),
          lt(bookingSlots.slotStart, to),
        ),
      );
    return rows.map((row) => row.slotStart);
  }

  /** Reminders that are due and have not been sent yet, oldest first. */
  async dueReminders(now: Date, limit = 50): Promise<ReminderWithBooking[]> {
    return this.db
      .select({
        id: notifications.id,
        type: notifications.type,
        dueAt: notifications.dueAt,
        bookingId: notifications.bookingId,
        startAt: bookings.startAt,
        customerName: users.name,
        customerEmail: users.email,
        serviceName: services.name,
        resourceName: resources.name,
      })
      .from(notifications)
      .innerJoin(bookings, eq(notifications.bookingId, bookings.id))
      .innerJoin(users, eq(bookings.userId, users.id))
      .innerJoin(services, eq(bookings.serviceId, services.id))
      .innerJoin(resources, eq(bookings.resourceId, resources.id))
      .where(
        and(
          lt(notifications.dueAt, now),
          isNull(notifications.sentAt),
          eq(bookings.status, 'confirmed'),
        ),
      )
      .orderBy(asc(notifications.dueAt))
      .limit(limit);
  }

  /**
   * Marks a reminder sent exactly once, even if two cron runs overlap: the
   * conditional update returns a row for one of them only.
   */
  async markReminderSent(id: number, sentAt: Date): Promise<boolean> {
    const rows = await this.db
      .update(notifications)
      .set({ sentAt })
      .where(and(eq(notifications.id, id), isNull(notifications.sentAt)))
      .returning({ id: notifications.id });
    return rows.length > 0;
  }

  /** Pending reminders for a day, for the admin dashboard. */
  async pendingReminders(from: Date, to: Date): Promise<ReminderWithBooking[]> {
    return this.db
      .select({
        id: notifications.id,
        type: notifications.type,
        dueAt: notifications.dueAt,
        bookingId: notifications.bookingId,
        startAt: bookings.startAt,
        customerName: users.name,
        customerEmail: users.email,
        serviceName: services.name,
        resourceName: resources.name,
      })
      .from(notifications)
      .innerJoin(bookings, eq(notifications.bookingId, bookings.id))
      .innerJoin(users, eq(bookings.userId, users.id))
      .innerJoin(services, eq(bookings.serviceId, services.id))
      .innerJoin(resources, eq(bookings.resourceId, resources.id))
      .where(
        and(
          isNull(notifications.sentAt),
          gte(bookings.startAt, from),
          lt(bookings.startAt, to),
        ),
      )
      .orderBy(asc(notifications.dueAt));
  }

  /**
   * Cancels one booking and frees its slots. `userId` scopes the write, so a
   * customer cannot cancel someone else's booking even in a race.
   */
  async cancel(id: number, userId?: number): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [updated] = await tx
        .update(bookings)
        .set({ status: 'cancelled' })
        .where(
          and(
            eq(bookings.id, id),
            eq(bookings.status, 'confirmed'),
            userId === undefined ? undefined : eq(bookings.userId, userId),
          ),
        )
        .returning({ id: bookings.id });

      if (!updated) return false;

      await tx.delete(bookingSlots).where(eq(bookingSlots.bookingId, id));
      await tx
        .delete(notifications)
        .where(
          and(eq(notifications.bookingId, id), isNull(notifications.sentAt)),
        );
      return true;
    });
  }

  /** completed / no_show from an admin: closes the booking and frees the staff. */
  async setStatus(
    id: number,
    status: Extract<BookingStatus, 'completed' | 'no_show'>,
  ): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [updated] = await tx
        .update(bookings)
        .set({ status })
        .where(and(eq(bookings.id, id), eq(bookings.status, 'confirmed')))
        .returning({ id: bookings.id });

      if (!updated) return false;

      await tx.delete(bookingSlots).where(eq(bookingSlots.bookingId, id));
      await tx
        .delete(notifications)
        .where(
          and(eq(notifications.bookingId, id), isNull(notifications.sentAt)),
        );
      return true;
    });
  }
}
