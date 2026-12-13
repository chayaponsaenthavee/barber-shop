import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import type { Database } from '../db/database.module.js';
import {
  bookings,
  resources,
  services,
  users,
  type BookingStatus,
} from '../db/schema.js';

export interface CustomerListFilter {
  limit: number;
  offset: number;
  q?: string;
}

/**
 * One row per customer with everything the profile card needs, aggregated in
 * SQLite (COUNT/SUM/CASE/MAX) so the Node process never loads the bookings.
 */
export interface CustomerAggregate {
  id: number;
  name: string;
  email: string;
  createdAt: Date;
  total: number;
  completed: number;
  noShow: number;
  cancelled: number;
  upcoming: number;
  spendCents: number;
  lastVisitAt: number | null;
  nextVisitAt: number | null;
  lastBookingAt: number | null;
}

export interface CustomerBookingRow {
  id: number;
  startAt: Date;
  endAt: Date;
  status: BookingStatus;
  serviceName: string;
  priceCents: number;
  durationMinutes: number;
  resourceName: string;
}

function aggregates(now: number) {
  return {
    id: users.id,
    name: users.name,
    email: users.email,
    createdAt: users.createdAt,
    total: sql<number>`count(${bookings.id})`,
    completed: sql<number>`coalesce(sum(case when ${bookings.status} = 'completed' then 1 else 0 end), 0)`,
    noShow: sql<number>`coalesce(sum(case when ${bookings.status} = 'no_show' then 1 else 0 end), 0)`,
    cancelled: sql<number>`coalesce(sum(case when ${bookings.status} = 'cancelled' then 1 else 0 end), 0)`,
    upcoming: sql<number>`coalesce(sum(case when ${bookings.status} = 'confirmed' and ${bookings.startAt} >= ${now} then 1 else 0 end), 0)`,
    // What the customer has paid (completed) plus what is already booked.
    spendCents: sql<number>`coalesce(sum(case when ${bookings.status} in ('completed', 'confirmed') then ${services.priceCents} else 0 end), 0)`,
    lastVisitAt: sql<number | null>`max(case when ${bookings.status} = 'completed' then ${bookings.startAt} end)`,
    nextVisitAt: sql<number | null>`min(case when ${bookings.status} = 'confirmed' and ${bookings.startAt} >= ${now} then ${bookings.startAt} end)`,
    lastBookingAt: sql<number | null>`max(${bookings.createdAt})`,
  };
}

@Injectable()
export class CustomersRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async list(
    filter: CustomerListFilter,
  ): Promise<{ items: CustomerAggregate[]; total: number }> {
    const now = Date.now();
    // `instr()` keeps the search literal: `%` and `_` are characters, not
    // wildcards, and the needle stays a bound parameter.
    const needle = filter.q?.toLowerCase();
    const where = and(
      eq(users.role, 'customer'),
      needle
        ? sql`instr(lower(${users.name} || ' ' || ${users.email}), ${needle}) > 0`
        : undefined,
    );

    const [items, totalRows] = await Promise.all([
      this.db
        .select(aggregates(now))
        .from(users)
        .leftJoin(bookings, eq(bookings.userId, users.id))
        .leftJoin(services, eq(bookings.serviceId, services.id))
        .where(where)
        .groupBy(users.id)
        // Most recently active first: new bookings, then sign-ups.
        .orderBy(
          desc(sql`coalesce(max(${bookings.createdAt}), ${users.createdAt})`),
          asc(users.name),
        )
        .limit(filter.limit)
        .offset(filter.offset),
      this.db
        .select({ count: sql<number>`count(*)` })
        .from(users)
        .where(where),
    ]);

    return { items, total: Number(totalRows[0]?.count ?? 0) };
  }

  async find(id: number): Promise<CustomerAggregate | null> {
    const [row] = await this.db
      .select(aggregates(Date.now()))
      .from(users)
      .leftJoin(bookings, eq(bookings.userId, users.id))
      .leftJoin(services, eq(bookings.serviceId, services.id))
      .where(and(eq(users.id, id), eq(users.role, 'customer')))
      .groupBy(users.id)
      .limit(1);
    return row ?? null;
  }

  async bookingsForUser(userId: number): Promise<CustomerBookingRow[]> {
    return this.db
      .select({
        id: bookings.id,
        startAt: bookings.startAt,
        endAt: bookings.endAt,
        status: bookings.status,
        serviceName: services.name,
        priceCents: services.priceCents,
        durationMinutes: services.durationMinutes,
        resourceName: resources.name,
      })
      .from(bookings)
      .innerJoin(services, eq(bookings.serviceId, services.id))
      .innerJoin(resources, eq(bookings.resourceId, resources.id))
      .where(eq(bookings.userId, userId))
      .orderBy(desc(bookings.startAt), desc(bookings.id));
  }
}
