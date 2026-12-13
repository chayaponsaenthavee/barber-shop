import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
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
import { closureSchema, type ClosureBody } from './catalog.schemas.js';
import { CatalogService } from './catalog.service.js';

const daySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');

@Can(AdminPolicy, 'manage')
@Controller('admin/closures')
export class AdminClosuresController {
  constructor(
    private readonly catalog: CatalogService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  list() {
    return this.catalog.listClosures();
  }

  @Post()
  @HttpCode(204)
  async create(
    @CurrentUser() user: AuthUser,
    @Body({ schema: closureSchema }) body: ClosureBody,
    @Req() req: Request,
  ) {
    await this.catalog.addClosure(body);
    await this.audit.record({
      actor: user,
      action: AUDIT_ACTIONS.closureAdded,
      entityType: 'closure',
      entityId: body.day,
      summary: `ปิดร้านวันที่ ${body.day}${body.reason ? ` (${body.reason})` : ''}`,
      metadata: { day: body.day, reason: body.reason ?? null },
      client: clientInfo(req),
    });
  }

  @Delete(':day')
  @HttpCode(204)
  async remove(
    @CurrentUser() user: AuthUser,
    @Param('day', { schema: daySchema }) day: string,
    @Req() req: Request,
  ) {
    await this.catalog.removeClosure(day);
    await this.audit.record({
      actor: user,
      action: AUDIT_ACTIONS.closureRemoved,
      entityType: 'closure',
      entityId: day,
      summary: `เปิดร้านอีกครั้งวันที่ ${day}`,
      metadata: { day },
      client: clientInfo(req),
    });
  }
}
