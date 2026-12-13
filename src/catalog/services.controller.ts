import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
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
  createServiceSchema,
  updateServiceSchema,
  type CreateServiceBody,
  type UpdateServiceBody,
} from './catalog.schemas.js';
import { CatalogService } from './catalog.service.js';

const idSchema = z.coerce.number().int().positive();

@Controller('services')
export class ServicesController {
  constructor(
    private readonly catalog: CatalogService,
    private readonly audit: AuditService,
  ) {}

  @Public()
  @Get()
  list() {
    return this.catalog.listServices();
  }

  @Can(AdminPolicy, 'manage')
  @Post()
  async create(
    @CurrentUser() user: AuthUser,
    @Body({ schema: createServiceSchema }) body: CreateServiceBody,
    @Req() req: Request,
  ) {
    const service = await this.catalog.createService(body);
    await this.audit.record({
      actor: user,
      action: AUDIT_ACTIONS.serviceCreated,
      entityType: 'service',
      entityId: service.id,
      summary: `เพิ่มบริการ "${service.name}" · ${service.durationMinutes} นาที · ${service.price} บาท`,
      metadata: {
        name: service.name,
        durationMinutes: service.durationMinutes,
        priceCents: service.priceCents,
      },
      client: clientInfo(req),
    });
    return service;
  }

  @Can(AdminPolicy, 'manage')
  @Patch(':id')
  async update(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: number,
    @Body({ schema: updateServiceSchema }) body: UpdateServiceBody,
    @Req() req: Request,
  ) {
    const before = await this.catalog.getService(id);
    const service = await this.catalog.updateService(id, body);

    const changes: Record<string, { from: unknown; to: unknown }> = {};
    for (const field of [
      'name',
      'durationMinutes',
      'priceCents',
      'active',
    ] as const) {
      if (before[field] !== service[field]) {
        changes[field] = { from: before[field], to: service[field] };
      }
    }

    await this.audit.record({
      actor: user,
      action: AUDIT_ACTIONS.serviceUpdated,
      entityType: 'service',
      entityId: id,
      summary:
        body.active !== undefined && Object.keys(changes).length === 1
          ? `${body.active ? 'เปิด' : 'ปิด'}บริการ "${service.name}"`
          : `แก้ไขบริการ "${service.name}"`,
      metadata: { changes },
      client: clientInfo(req),
    });
    return service;
  }
}
