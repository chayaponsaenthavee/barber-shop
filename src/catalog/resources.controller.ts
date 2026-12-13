import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import { CurrentUser, Public } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import type { Request } from 'express';
import { z } from 'zod';
import { AuditService, AUDIT_ACTIONS } from '../audit/audit.service.js';
import { clientInfo } from '../audit/request-info.js';
import { AdminPolicy } from '../auth/admin.policy.js';
import type { AuthUser } from '../auth/auth.types.js';
import {
  createResourceSchema,
  dayOffSchema,
  scheduleSchema,
  type CreateResourceBody,
  type DayOffBody,
  type ScheduleBody,
} from './catalog.schemas.js';
import { CatalogService } from './catalog.service.js';

const idSchema = z.coerce.number().int().positive();
const daySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');

const WEEKDAY = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];

@Controller('resources')
export class ResourcesController {
  constructor(
    private readonly catalog: CatalogService,
    private readonly audit: AuditService,
  ) {}

  @Public()
  @Get()
  list() {
    return this.catalog.listResources();
  }

  @Can(AdminPolicy, 'manage')
  @Post()
  async create(
    @CurrentUser() user: AuthUser,
    @Body({ schema: createResourceSchema }) body: CreateResourceBody,
    @Req() req: Request,
  ) {
    const resource = await this.catalog.createResource(body.name);
    await this.audit.record({
      actor: user,
      action: AUDIT_ACTIONS.resourceCreated,
      entityType: 'resource',
      entityId: resource.id,
      summary: `เพิ่มช่าง/ห้อง "${resource.name}"`,
      metadata: { name: resource.name },
      client: clientInfo(req),
    });
    return resource;
  }

  @Can(AdminPolicy, 'manage')
  @Get(':id/schedule')
  schedule(@Param('id', { schema: idSchema }) id: number) {
    return this.catalog.getSchedule(id);
  }

  @Can(AdminPolicy, 'manage')
  @Put(':id/schedule')
  async setSchedule(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: number,
    @Body({ schema: scheduleSchema }) body: ScheduleBody,
    @Req() req: Request,
  ) {
    const resource = await this.catalog.getResource(id);
    const schedule = await this.catalog.setSchedule(id, body);
    const weekly = schedule.weekly
      .map(
        (window) =>
          `${WEEKDAY[window.weekday]} ${window.open}–${window.close}`,
      )
      .join(', ');

    await this.audit.record({
      actor: user,
      action: AUDIT_ACTIONS.scheduleUpdated,
      entityType: 'resource',
      entityId: id,
      summary: schedule.followBusinessHours
        ? `ตั้งตารางงาน "${resource.name}" ให้ใช้เวลาทำการร้าน`
        : `ตั้งตารางงาน "${resource.name}": ${weekly}`,
      metadata: {
        followBusinessHours: schedule.followBusinessHours,
        weekly: schedule.weekly,
      },
      client: clientInfo(req),
    });
    return schedule;
  }

  @Can(AdminPolicy, 'manage')
  @Post(':id/days-off')
  @HttpCode(204)
  async addDayOff(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: number,
    @Body({ schema: dayOffSchema }) body: DayOffBody,
    @Req() req: Request,
  ) {
    const resource = await this.catalog.getResource(id);
    await this.catalog.addDayOff(id, body);
    await this.audit.record({
      actor: user,
      action: AUDIT_ACTIONS.dayOffAdded,
      entityType: 'resource',
      entityId: id,
      summary: `เพิ่มวันลา "${resource.name}" วันที่ ${body.day}${body.reason ? ` (${body.reason})` : ''}`,
      metadata: { day: body.day, reason: body.reason ?? null },
      client: clientInfo(req),
    });
  }

  @Can(AdminPolicy, 'manage')
  @Delete(':id/days-off/:day')
  @HttpCode(204)
  async removeDayOff(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: number,
    @Param('day', { schema: daySchema }) day: string,
    @Req() req: Request,
  ) {
    const resource = await this.catalog.getResource(id);
    await this.catalog.removeDayOff(id, day);
    await this.audit.record({
      actor: user,
      action: AUDIT_ACTIONS.dayOffRemoved,
      entityType: 'resource',
      entityId: id,
      summary: `ลบวันลา "${resource.name}" วันที่ ${day}`,
      metadata: { day },
      client: clientInfo(req),
    });
  }
}
