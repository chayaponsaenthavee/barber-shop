import { Injectable, Logger } from '@nestjs/common';
import type { ReminderType } from '../db/schema.js';

export interface NotificationMessage {
  to: string;
  subject: string;
  text: string;
  bookingId: number;
  type: ReminderType;
}

/**
 * The one place that actually delivers a message. Swap the provider for
 * `@nestjs/mail`, an SMS gateway or a push service; nothing else changes.
 */
export interface NotificationSender {
  send(message: NotificationMessage): Promise<void>;
}

export const NOTIFICATION_SENDER = Symbol('NOTIFICATION_SENDER');

@Injectable()
export class ConsoleNotificationSender implements NotificationSender {
  private readonly logger = new Logger('Reminder');

  async send(message: NotificationMessage): Promise<void> {
    this.logger.log(`→ ${message.to} | ${message.subject}\n${message.text}`);
  }
}
