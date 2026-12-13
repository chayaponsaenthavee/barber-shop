import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { NotificationsService } from './notifications.service.js';

@Injectable()
export class ReminderScheduler {
  private readonly logger = new Logger(ReminderScheduler.name);

  constructor(private readonly notifications: NotificationsService) {}

  /**
   * Runs every minute. One instance should own this: with several replicas,
   * guard the job with `@nestjs/locks` so it runs once, or the conditional
   * "mark sent" still keeps each reminder single-send.
   */
  @Cron('* * * * *', { waitForCompletion: true })
  async sendDueReminders(): Promise<void> {
    try {
      const sent = await this.notifications.sendDue();
      if (sent > 0) this.logger.log(`Sent ${sent} reminder(s)`);
    } catch (error) {
      this.logger.error('Reminder run failed', error as Error);
    }
  }
}
