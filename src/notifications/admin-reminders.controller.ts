import { Controller, Get } from '@nestjs/common';
import { Can } from '@nestjs/authorization';
import { AdminPolicy } from '../auth/admin.policy.js';
import { NotificationsService } from './notifications.service.js';

@Can(AdminPolicy, 'manage')
@Controller('admin/reminders')
export class AdminRemindersController {
  constructor(private readonly notifications: NotificationsService) {}

  /** Reminders waiting to go out in the next 7 days. */
  @Get()
  list() {
    return this.notifications.pending();
  }
}
