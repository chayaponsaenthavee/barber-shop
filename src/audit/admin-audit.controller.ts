import { Controller, Get, Query } from '@nestjs/common';
import { Can } from '@nestjs/authorization';
import { AdminPolicy } from '../auth/admin.policy.js';
import { auditListSchema, type AuditListQuery } from './audit.schemas.js';
import { AuditService } from './audit.service.js';

/** The admin's history screen: who changed what, when, and from where. */
@Can(AdminPolicy, 'manage')
@Controller('admin/audit-logs')
export class AdminAuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  async list(@Query({ schema: auditListSchema }) query: AuditListQuery) {
    const { items, total } = await this.audit.list(query);
    return { items, total, limit: query.limit, offset: query.offset };
  }

  @Get('stats')
  stats() {
    return this.audit.stats();
  }
}
