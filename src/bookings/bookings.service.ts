import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthUser } from '../auth/auth.types.js';
import { CatalogService, type DayConfig } from '../catalog/catalog.service.js';
import type { BookingStatus, ReminderType } from '../db/schema.js';
import { isUniqueViolation } from '../db/constraints.js';
import {
  dayKeyInZone,
  formatTimeOfDay,
  isSlotFree,
  isValidDayKey,
  isWithinWindows,
  nextDayKey,
  parseTimeOfDay,
  resolveWindows,
  shiftDayKey,
  slotsCovering,
  startSlotsInWindows,
  zonedTimeToUtc,
  type BusinessHours,
} from './availability.js';
import {
  BookingsRepository,
  type BookingWithNames,
} from './bookings.repository.js';
import type {
  AvailabilityQuery,
  BookingStatusBody,
  CreateBookingBody,
} from './bookings.schemas.js';

export interface BookingResponse {
  id: number;
  startAt: string;
  endAt: string;
  status: BookingStatus;
  customer: { id: number; name: string; email: string };
  service: { id: number; name: string };
  resource: { id: number; name: string };
}

export interface AvailabilityResponse {
  date: string;
  timeZone: string;
  slotMinutes: number;
  closed: boolean;
  reason: string | null;
  windows: { start: string; end: string }[];
  service: ReturnType<CatalogService['toServiceResponse']>;
  resource: ReturnType<CatalogService['toResourceResponse']>;
  slots: string[];
}

/** Reminders go out this many hours before the appointment. */
const REMINDERS: { type: ReminderType; hoursBefore: number }[] = [
  { type: 'reminder_24h', hoursBefore: 24 },
  { type: 'reminder_2h', hoursBefore: 2 },
];

@Injectable()
export class BookingsService {
  private readonly hours: BusinessHours;
  private readonly horizonDays: number;
  private readonly cancelCutoffHours: number;

  constructor(
    private readonly bookings: BookingsRepository,
    private readonly catalog: CatalogService,
    config: ConfigService,
  ) {
    const open = parseTimeOfDay(config.getOrThrow<string>('BUSINESS_OPEN'));
    const close = parseTimeOfDay(config.getOrThrow<string>('BUSINESS_CLOSE'));
    if (open === null || close === null || open >= close) {
      throw new Error('BUSINESS_OPEN and BUSINESS_CLOSE must be valid HH:mm');
    }
    this.hours = {
      timeZone: config.getOrThrow<string>('BUSINESS_TIMEZONE'),
      openMinutes: open,
      closeMinutes: close,
      slotMinutes: config.getOrThrow<number>('SLOT_MINUTES'),
    };
    this.horizonDays = config.getOrThrow<number>('BOOKING_HORIZON_DAYS');
    this.cancelCutoffHours = config.getOrThrow<number>('CANCEL_CUTOFF_HOURS');
  }

  async availability(query: AvailabilityQuery): Promise<AvailabilityResponse> {
    const service = await this.catalog.requireActiveService(query.serviceId);
    const resource = await this.catalog.requireActiveResource(query.resourceId);

    const date = query.date ?? dayKeyInZone(new Date(), this.hours.timeZone);
    this.assertBookableDay(date);

    const config = await this.catalog.dayConfig(resource, date);
    const windows = resolveWindows(date, this.hours, config);

    const dayStart = zonedTimeToUtc(date, 0, this.hours.timeZone);
    const dayEnd = zonedTimeToUtc(nextDayKey(date), 0, this.hours.timeZone);
    const taken = new Set(
      (await this.bookings.takenSlotStarts(resource.id, dayStart, dayEnd)).map(
        (slot) => slot.getTime(),
      ),
    );

    const now = Date.now();
    const slots = startSlotsInWindows(
      date,
      service.durationMinutes,
      windows,
      this.hours,
    ).filter(
      (startAt) =>
        startAt.getTime() > now &&
        isSlotFree(
          startAt,
          service.durationMinutes,
          this.hours.slotMinutes,
          taken,
        ),
    );

    return {
      date,
      timeZone: this.hours.timeZone,
      slotMinutes: this.hours.slotMinutes,
      closed: windows.length === 0,
      reason: this.closedReason(config),
      windows: windows.map((window) => ({
        start: formatTimeOfDay(window.startMinutes),
        end: formatTimeOfDay(window.endMinutes),
      })),
      service: this.catalog.toServiceResponse(service),
      resource: this.catalog.toResourceResponse(resource),
      slots: slots.map((startAt) => startAt.toISOString()),
    };
  }

  async listMine(userId: number): Promise<BookingResponse[]> {
    return (await this.bookings.listForUser(userId)).map((row) =>
      this.toResponse(row),
    );
  }

  async create(
    user: AuthUser,
    input: CreateBookingBody,
  ): Promise<BookingResponse> {
    const service = await this.catalog.requireActiveService(input.serviceId);
    const resource = await this.catalog.requireActiveResource(input.resourceId);
    const { startAt } = input;

    if (Number.isNaN(startAt.getTime())) {
      throw new BadRequestException('startAt is not a valid date');
    }

    const date = dayKeyInZone(startAt, this.hours.timeZone);
    this.assertBookableDay(date);

    const config = await this.catalog.dayConfig(resource, date);
    const windows = resolveWindows(date, this.hours, config);

    if (
      !isWithinWindows(startAt, service.durationMinutes, windows, this.hours)
    ) {
      throw new BadRequestException(
        this.closedReason(config) ??
          `startAt must be a ${this.hours.slotMinutes}-minute slot inside the opening hours (${formatTimeOfDay(this.hours.openMinutes)}–${formatTimeOfDay(this.hours.closeMinutes)} ${this.hours.timeZone})`,
      );
    }
    if (startAt.getTime() <= Date.now()) {
      throw new BadRequestException('startAt must be in the future');
    }

    const endAt = new Date(
      startAt.getTime() + service.durationMinutes * 60_000,
    );

    try {
      const booking = await this.bookings.create({
        userId: user.id,
        serviceId: service.id,
        resourceId: resource.id,
        startAt,
        endAt,
        slots: slotsCovering(
          startAt,
          service.durationMinutes,
          this.hours.slotMinutes,
        ),
        reminders: this.remindersFor(startAt),
      });

      return {
        id: booking.id,
        startAt: booking.startAt.toISOString(),
        endAt: booking.endAt.toISOString(),
        status: booking.status,
        customer: { id: user.id, name: user.name, email: user.email },
        service: { id: service.id, name: service.name },
        resource: { id: resource.id, name: resource.name },
      };
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('That time slot is already booked');
      }
      throw error;
    }
  }

  async cancel(user: AuthUser, bookingId: number): Promise<BookingResponse> {
    const booking = await this.bookings.findById(bookingId);
    // Someone else's booking answers 404, not 403: don't reveal that it exists.
    if (!booking || (booking.userId !== user.id && user.role !== 'admin')) {
      throw new NotFoundException(`Booking ${bookingId} not found`);
    }
    if (booking.status !== 'confirmed') {
      throw new ConflictException(
        `Booking is already ${booking.status.replace('_', ' ')}`,
      );
    }

    if (
      user.role !== 'admin' &&
      booking.startAt.getTime() - Date.now() <
        this.cancelCutoffHours * 3_600_000
    ) {
      throw new ConflictException(
        `Bookings can only be cancelled at least ${this.cancelCutoffHours} hours in advance`,
      );
    }

    const cancelled = await this.bookings.cancel(
      bookingId,
      user.role === 'admin' ? undefined : user.id,
    );
    if (!cancelled) {
      throw new ConflictException('Booking is already cancelled');
    }

    const row = await this.bookings.findWithNamesById(bookingId);
    if (!row) throw new NotFoundException(`Booking ${bookingId} not found`);
    return this.toResponse(row);
  }

  async setStatus(
    bookingId: number,
    body: BookingStatusBody,
  ): Promise<BookingResponse> {
    const booking = await this.bookings.findById(bookingId);
    if (!booking) throw new NotFoundException(`Booking ${bookingId} not found`);
    if (booking.status !== 'confirmed') {
      throw new ConflictException(
        `Booking is already ${booking.status.replace('_', ' ')}`,
      );
    }

    const updated = await this.bookings.setStatus(bookingId, body.status);
    if (!updated)
      throw new ConflictException('Booking just changed; try again');

    const row = await this.bookings.findWithNamesById(bookingId);
    if (!row) throw new NotFoundException(`Booking ${bookingId} not found`);
    return this.toResponse(row);
  }

  async listForDay(date?: string): Promise<BookingResponse[]> {
    const day = date ?? dayKeyInZone(new Date(), this.hours.timeZone);
    if (!isValidDayKey(day)) {
      throw new BadRequestException(
        `Invalid date: ${day} (expected YYYY-MM-DD)`,
      );
    }

    const from = zonedTimeToUtc(day, 0, this.hours.timeZone);
    const to = zonedTimeToUtc(nextDayKey(day), 0, this.hours.timeZone);
    const rows = await this.bookings.listBetween(from, to);
    return rows.map((row) => this.toResponse(row));
  }

  private remindersFor(startAt: Date): { type: ReminderType; dueAt: Date }[] {
    const now = Date.now();
    return REMINDERS.map(({ type, hoursBefore }) => ({
      type,
      dueAt: new Date(startAt.getTime() - hoursBefore * 3_600_000),
    })).filter((reminder) => reminder.dueAt.getTime() > now);
  }

  private closedReason(config: DayConfig): string | null {
    if (config.storeClosed) {
      return config.storeClosureReason
        ? `The store is closed: ${config.storeClosureReason}`
        : 'The store is closed on that day';
    }
    if (config.resourceClosed) {
      return config.resourceDayOffReason
        ? `Unavailable that day: ${config.resourceDayOffReason}`
        : 'That staff member is off on that day';
    }
    return null;
  }

  private assertBookableDay(date: string): void {
    if (!isValidDayKey(date)) {
      throw new BadRequestException(
        `Invalid date: ${date} (expected YYYY-MM-DD)`,
      );
    }
    const today = dayKeyInZone(new Date(), this.hours.timeZone);
    const lastDay = shiftDayKey(today, this.horizonDays);
    if (date < today) {
      throw new BadRequestException('The date is in the past');
    }
    if (date > lastDay) {
      throw new BadRequestException(
        `Bookings open ${this.horizonDays} days ahead (up to ${lastDay})`,
      );
    }
  }

  private toResponse(row: BookingWithNames): BookingResponse {
    return {
      id: row.id,
      startAt: row.startAt.toISOString(),
      endAt: row.endAt.toISOString(),
      status: row.status,
      customer: {
        id: row.userId,
        name: row.customerName,
        email: row.customerEmail,
      },
      service: { id: row.serviceId, name: row.serviceName },
      resource: { id: row.resourceId, name: row.resourceName },
    };
  }
}
