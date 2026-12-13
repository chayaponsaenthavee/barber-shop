import { Module } from '@nestjs/common';
import { BookingsModule } from '../bookings/bookings.module.js';
import { AdminRemindersController } from './admin-reminders.controller.js';
import {
  ConsoleNotificationSender,
  NOTIFICATION_SENDER,
} from './notification.sender.js';
import { NotificationsService } from './notifications.service.js';
import { ReminderScheduler } from './reminder.scheduler.js';

@Module({
  imports: [BookingsModule],
  controllers: [AdminRemindersController],
  providers: [
    NotificationsService,
    ReminderScheduler,
    { provide: NOTIFICATION_SENDER, useClass: ConsoleNotificationSender },
  ],
})
export class NotificationsModule {}
