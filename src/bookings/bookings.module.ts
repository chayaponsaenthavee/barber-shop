import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { AdminBookingsController } from './admin-bookings.controller.js';
import { BookingsController } from './bookings.controller.js';
import { BookingsRepository } from './bookings.repository.js';
import { BookingsService } from './bookings.service.js';

@Module({
  imports: [CatalogModule, AuditModule],
  controllers: [BookingsController, AdminBookingsController],
  providers: [BookingsRepository, BookingsService],
  exports: [BookingsRepository],
})
export class BookingsModule {}
