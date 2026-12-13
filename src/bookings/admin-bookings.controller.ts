import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Query,
  Req,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import type { Request } from 'express';
import { z } from 'zod';
import { AuditService, AUDIT_ACTIONS } from '../audit/audit.service.js';
import { clientInfo } from '../audit/request-info.js';
import { AdminPolicy } from '../auth/admin.policy.js';
import type { AuthUser } from '../auth/auth.types.js';
import {
  bookingStatusSchema,
  dayQuerySchema,
  type BookingStatusBody,
  type DayQuery,
} from './bookings.schemas.js';
import { BookingsService } from './bookings.service.js';

const idSchema = z.coerce.number().int().positive();

const STATUS_LABEL = {
  completed: 'เสร็จสิ้น',
  no_show: 'ไม่มา',
} as const;

@Can(AdminPolicy, 'manage')
@Controller('admin/bookings')
export class AdminBookingsController {
  constructor(
    private readonly bookings: BookingsService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  list(@Query({ schema: dayQuerySchema }) query: DayQuery) {
    return this.bookings.listForDay(query.date);
  }

  /** Marks a booking completed or no-show and frees the staff member. */
  @Patch(':id')
  async updateStatus(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: number,
    @Body({ schema: bookingStatusSchema }) body: BookingStatusBody,
    @Req() req: Request,
  ) {
    const booking = await this.bookings.setStatus(id, body);
    await this.audit.record({
      actor: user,
      action: AUDIT_ACTIONS.bookingStatus,
      entityType: 'booking',
      entityId: id,
      summary: `ปิดงาน #${id} เป็น "${STATUS_LABEL[body.status]}": ${booking.service.name} · ${this.audit.describeTime(booking.startAt)}`,
      metadata: {
        status: body.status,
        customer: booking.customer.email,
        startAt: booking.startAt,
      },
      client: clientInfo(req),
    });
    return booking;
  }
}
