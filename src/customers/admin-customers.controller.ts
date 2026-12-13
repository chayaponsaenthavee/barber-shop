import { Controller, Get, Param, Query } from '@nestjs/common';
import { Can } from '@nestjs/authorization';
import { AdminPolicy } from '../auth/admin.policy.js';
import {
  customerIdSchema,
  customerListSchema,
  type CustomerListQuery,
} from './customers.schemas.js';
import { CustomersService } from './customers.service.js';

/** Customer history: every booking and every audited action, per person. */
@Can(AdminPolicy, 'manage')
@Controller('admin/customers')
export class AdminCustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  list(@Query({ schema: customerListSchema }) query: CustomerListQuery) {
    return this.customers.list(query);
  }

  @Get(':id')
  detail(@Param('id', { schema: customerIdSchema }) id: number) {
    return this.customers.detail(id);
  }
}
