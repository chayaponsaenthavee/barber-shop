import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { CurrentUser, Public } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import type { Request } from 'express';
import { z } from 'zod';
import { AuditService, AUDIT_ACTIONS } from '../audit/audit.service.js';
import { clientInfo } from '../audit/request-info.js';
import type { AuthUser } from '../auth/auth.types.js';
import {
  availabilityQuerySchema,
  createBookingSchema,
  type AvailabilityQuery,
  type CreateBookingBody,
} from './bookings.schemas.js';
import { BookingsService } from './bookings.service.js';

const idSchema = z.coerce.number().int().positive();

@Controller('bookings')
export class BookingsController {
  constructor(
    private readonly bookings: BookingsService,
    private readonly audit: AuditService,
  ) {}

  /** Free start times for one service, on one resource, on one day. */
  @Public()
  @Get('availability')
  availability(
    @Query({ schema: availabilityQuerySchema }) query: AvailabilityQuery,
  ) {
    return this.bookings.availability(query);
  }

  @Can.Anyone()
  @Get()
  mine(@CurrentUser('id') userId: number) {
    return this.bookings.listMine(userId);
  }

  @Can.Anyone()
  @Post()
  async create(
    @CurrentUser() user: AuthUser,
    @Body({ schema: createBookingSchema }) body: CreateBookingBody,
    @Req() req: Request,
  ) {
    const booking = await this.bookings.create(user, body);
    await this.audit.record({
      actor: user,
      action: AUDIT_ACTIONS.bookingCreated,
      entityType: 'booking',
      entityId: booking.id,
      summary: `จองคิว #${booking.id}: ${booking.service.name} กับ ${booking.resource.name} · ${this.audit.describeTime(booking.startAt)}`,
      metadata: {
        serviceId: booking.service.id,
        resourceId: booking.resource.id,
        startAt: booking.startAt,
      },
      client: clientInfo(req),
    });
    return booking;
  }

  @Can.Anyone()
  @Delete(':id')
  @HttpCode(204)
  async cancel(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) bookingId: number,
    @Req() req: Request,
  ) {
    const booking = await this.bookings.cancel(user, bookingId);
    await this.audit.record({
      actor: user,
      action: AUDIT_ACTIONS.bookingCancelled,
      entityType: 'booking',
      entityId: bookingId,
      summary: `${user.role === 'admin' ? 'ผู้ดูแลยกเลิก' : 'ยกเลิก'}การจอง #${bookingId}: ${booking.service.name} · ${this.audit.describeTime(booking.startAt)}`,
      metadata: { startAt: booking.startAt },
      client: clientInfo(req),
    });
  }
}
