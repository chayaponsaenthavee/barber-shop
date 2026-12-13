import { Controller, Get } from '@nestjs/common';
import { Can } from '@nestjs/authorization';
import { AdminPolicy } from '../auth/admin.policy.js';
import { CatalogRepository } from './catalog.repository.js';

/** Admin lists include inactive rows, which the public lists hide. */
@Can(AdminPolicy, 'manage')
@Controller('admin')
export class AdminCatalogController {
  constructor(private readonly catalog: CatalogRepository) {}

  @Get('services')
  async services() {
    return (await this.catalog.listServices(false)).map((service) => ({
      id: service.id,
      name: service.name,
      durationMinutes: service.durationMinutes,
      priceCents: service.priceCents,
      active: service.active,
    }));
  }

  @Get('resources')
  async resources() {
    return (await this.catalog.listResources(false)).map((resource) => ({
      id: resource.id,
      name: resource.name,
      followBusinessHours: resource.followBusinessHours,
      active: resource.active,
    }));
  }
}
