import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { formatDateTimeInZone } from '../bookings/availability.js';
import { BookingsRepository } from '../bookings/bookings.repository.js';
import type { ReminderType } from '../db/schema.js';
import {
  NOTIFICATION_SENDER,
  type NotificationSender,
  type NotificationMessage,
} from './notification.sender.js';

export interface PendingReminderResponse {
  id: number;
  type: ReminderType;
  dueAt: string;
  bookingId: number;
  startAt: string;
  customer: { name: string; email: string };
  service: string;
  resource: string;
}

const SUBJECTS: Record<ReminderType, string> = {
  reminder_24h: 'นัดหมายของคุณคือพรุ่งนี้',
  reminder_2h: 'อีก 2 ชั่วโมงถึงเวลานัดหมาย',
};

@Injectable()
export class NotificationsService {
  private readonly timeZone: string;

  constructor(
    private readonly bookings: BookingsRepository,
    @Inject(NOTIFICATION_SENDER)
    private readonly sender: NotificationSender,
    config: ConfigService,
  ) {
    this.timeZone = config.getOrThrow<string>('BUSINESS_TIMEZONE');
  }

  /**
   * Sends every reminder that is due. Safe to call twice at once: the
   * conditional "mark sent" in the repository hands each reminder to one
   * caller only.
   */
  async sendDue(now = new Date()): Promise<number> {
    const due = await this.bookings.dueReminders(now, 50);
    let sent = 0;

    for (const reminder of due) {
      const message: NotificationMessage = {
        to: reminder.customerEmail,
        subject: SUBJECTS[reminder.type],
        text: [
          `สวัสดี ${reminder.customerName}`,
          `${reminder.serviceName} กับ ${reminder.resourceName}`,
          `เวลา ${formatDateTimeInZone(reminder.startAt, this.timeZone)}`,
          `รหัสการจอง #${reminder.bookingId}`,
        ].join('\n'),
        bookingId: reminder.bookingId,
        type: reminder.type,
      };

      await this.sender.send(message);
      if (await this.bookings.markReminderSent(reminder.id, now)) sent++;
    }

    return sent;
  }

  async pending(): Promise<PendingReminderResponse[]> {
    const now = new Date();
    const weekAhead = new Date(now.getTime() + 7 * 86_400_000);
    const rows = await this.bookings.pendingReminders(now, weekAhead);
    return rows.map((row) => ({
      id: row.id,
      type: row.type,
      dueAt: row.dueAt.toISOString(),
      bookingId: row.bookingId,
      startAt: row.startAt.toISOString(),
      customer: { name: row.customerName, email: row.customerEmail },
      service: row.serviceName,
      resource: row.resourceName,
    }));
  }
}
