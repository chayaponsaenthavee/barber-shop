import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { dayKeyInZone, zonedTimeToUtc } from '../bookings/availability.js';
import type { Role, AuditLog } from '../db/schema.js';
import type { AuthUser } from '../auth/auth.types.js';
import {
  AuditRepository,
  type AuditListFilter,
  type AuditStats,
} from './audit.repository.js';
import type { ClientInfo } from './request-info.js';

/** One spelling for every action, shared by the API and the UI. */
export const AUDIT_ACTIONS = {
  signUp: 'auth.sign_up',
  signIn: 'auth.sign_in',
  signInFailed: 'auth.sign_in_failed',
  signOut: 'auth.sign_out',
  refreshFailed: 'auth.refresh_failed',
  sessionsRevoked: 'auth.sessions_revoked',
  passwordChanged: 'auth.password_changed',
  bookingCreated: 'booking.create',
  bookingCancelled: 'booking.cancel',
  bookingStatus: 'booking.status',
  serviceCreated: 'service.create',
  serviceUpdated: 'service.update',
  resourceCreated: 'resource.create',
  scheduleUpdated: 'resource.schedule',
  dayOffAdded: 'resource.day_off.add',
  dayOffRemoved: 'resource.day_off.remove',
  closureAdded: 'closure.add',
  closureRemoved: 'closure.remove',
} as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS];

export interface AuditRecordInput {
  actor: AuthUser | null;
  action: AuditAction;
  summary: string;
  entityType?: string;
  entityId?: string | number;
  metadata?: Record<string, unknown>;
  client?: ClientInfo;
}

export interface AuditLogResponse {
  id: number;
  actor: { id: number | null; email: string | null; role: Role | null };
  action: string;
  entityType: string | null;
  entityId: string | null;
  summary: string;
  metadata: Record<string, unknown> | null;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);
  private readonly timeZone: string;

  constructor(
    private readonly audit: AuditRepository,
    config: ConfigService,
  ) {
    this.timeZone = config.getOrThrow<string>('BUSINESS_TIMEZONE');
  }

  /**
   * Writes one history row. Logging must never break the request it describes:
   * a failed insert is reported and swallowed.
   */
  async record(input: AuditRecordInput): Promise<void> {
    try {
      await this.audit.insert({
        actorId: input.actor?.id ?? null,
        actorEmail: input.actor?.email ?? null,
        actorRole: input.actor?.role ?? null,
        action: input.action,
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
        summary: input.summary,
        metadata: input.metadata ?? null,
        ip: input.client?.ip ?? null,
        userAgent: input.client?.userAgent ?? null,
      });
    } catch (error) {
      this.logger.error('Could not write the audit log', error as Error);
    }
  }

  async list(
    filter: AuditListFilter,
  ): Promise<{ items: AuditLogResponse[]; total: number }> {
    const { items, total } = await this.audit.list(filter);
    return { items: items.map((row) => this.toResponse(row)), total };
  }

  /** The history of one person, used by the admin's customer profile. */
  async listForActor(
    actorId: number,
    limit = 50,
  ): Promise<AuditLogResponse[]> {
    const rows = await this.audit.byActor(actorId, limit);
    return rows.map((row) => this.toResponse(row));
  }

  async stats(): Promise<AuditStats> {
    const today = dayKeyInZone(new Date(), this.timeZone);
    return this.audit.stats(zonedTimeToUtc(today, 0, this.timeZone));
  }

  describeTime(value: Date | string): string {
    const date = typeof value === 'string' ? new Date(value) : value;
    return new Intl.DateTimeFormat('th-TH', {
      timeZone: this.timeZone,
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date);
  }

  private toResponse(row: AuditLog): AuditLogResponse {
    return {
      id: row.id,
      actor: {
        id: row.actorId,
        email: row.actorEmail,
        role: row.actorRole,
      },
      action: row.action,
      entityType: row.entityType,
      entityId: row.entityId,
      summary: row.summary,
      metadata: this.parseMetadata(row.metadata),
      ip: row.ip,
      userAgent: row.userAgent,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private parseMetadata(raw: string | null): Record<string, unknown> | null {
    if (!raw) return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      return parsed && typeof parsed === 'object'
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }
}
