import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AdminCustomersController } from './admin-customers.controller.js';
import { CustomersRepository } from './customers.repository.js';
import { CustomersService } from './customers.service.js';

@Module({
  imports: [AuditModule],
  controllers: [AdminCustomersController],
  providers: [CustomersRepository, CustomersService],
})
export class CustomersModule {}
