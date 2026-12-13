import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AdminCatalogController } from './admin-catalog.controller.js';
import { AdminClosuresController } from './admin-closures.controller.js';
import { CatalogRepository } from './catalog.repository.js';
import { CatalogService } from './catalog.service.js';
import { ResourcesController } from './resources.controller.js';
import { ServicesController } from './services.controller.js';

@Module({
  imports: [AuditModule],
  controllers: [
    ServicesController,
    ResourcesController,
    AdminClosuresController,
    AdminCatalogController,
  ],
  providers: [CatalogRepository, CatalogService],
  exports: [CatalogService],
})
export class CatalogModule {}
