import { Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { BookingStatus } from '../db/schema.js';
import {
  CustomersRepository,
  type CustomerAggregate,
} from './customers.repository.js';
import type { CustomerListQuery } from './customers.schemas.js';

export interface CustomerStatsResponse {
  total: number;
  completed: number;
  noShow: number;
  cancelled: number;
  upcoming: number;
  spendCents: number;
  lastVisitAt: string | null;
  nextVisitAt: string | null;
  lastBookingAt: string | null;
}

export interface CustomerSummaryResponse {
  id: number;
  name: string;
  email: string;
  createdAt: string;
  stats: CustomerStatsResponse;
}

export interface CustomerBookingResponse {
  id: number;
  startAt: string;
  endAt: string;
  status: BookingStatus;
  service: { name: string; priceCents: number; durationMinutes: number };
  resource: { name: string };
}

function toIso(value: number | Date | null): string | null {
  return value === null ? null : new Date(value).toISOString();
}

function toSummary(row: CustomerAggregate): CustomerSummaryResponse {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    createdAt: toIso(row.createdAt) as string,
    stats: {
      total: Number(row.total),
      completed: Number(row.completed),
      noShow: Number(row.noShow),
      cancelled: Number(row.cancelled),
      upcoming: Number(row.upcoming),
      spendCents: Number(row.spendCents),
      lastVisitAt: toIso(row.lastVisitAt),
      nextVisitAt: toIso(row.nextVisitAt),
      lastBookingAt: toIso(row.lastBookingAt),
    },
  };
}

/** The admin's customer book: who they are, what they booked, what they did. */
@Injectable()
export class CustomersService {
  constructor(
    private readonly customers: CustomersRepository,
    private readonly audit: AuditService,
  ) {}

  async list(query: CustomerListQuery) {
    const { items, total } = await this.customers.list(query);
    return {
      items: items.map(toSummary),
      total,
      limit: query.limit,
      offset: query.offset,
    };
  }

  async detail(id: number) {
    const customer = await this.customers.find(id);
    if (!customer) {
      throw new NotFoundException('ไม่พบลูกค้ารายนี้');
    }

    const [bookings, activity] = await Promise.all([
      this.customers.bookingsForUser(id),
      this.audit.listForActor(id, 50),
    ]);

    return {
      customer: toSummary(customer),
      bookings: bookings.map(
        (row): CustomerBookingResponse => ({
          id: row.id,
          startAt: toIso(row.startAt) as string,
          endAt: toIso(row.endAt) as string,
          status: row.status,
          service: {
            name: row.serviceName,
            priceCents: Number(row.priceCents),
            durationMinutes: Number(row.durationMinutes),
          },
          resource: { name: row.resourceName },
        }),
      ),
      activity,
    };
  }
}
