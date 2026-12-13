import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, desc, eq, gte, sql } from 'drizzle-orm';
import type { Database } from '../db/database.module.js';
import { auditLogs, type AuditLog, type Role } from '../db/schema.js';

export interface AuditLogInput {
  actorId: number | null;
  actorEmail: string | null;
  actorRole: Role | null;
  action: string;
  entityType?: string | null;
  entityId?: string | number | null;
  summary: string;
  metadata?: Record<string, unknown> | null;
  ip?: string | null;
  userAgent?: string | null;
}

export interface AuditListFilter {
  limit: number;
  offset: number;
  action?: string;
  q?: string;
  since?: Date;
}

export interface AuditStats {
  total: number;
  today: number;
  byAction: { action: string; count: number }[];
}

@Injectable()
export class AuditRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async insert(input: AuditLogInput): Promise<AuditLog> {
    const [row] = await this.db
      .insert(auditLogs)
      .values({
        actorId: input.actorId,
        actorEmail: input.actorEmail,
        actorRole: input.actorRole,
        action: input.action,
        entityType: input.entityType ?? null,
        entityId:
          input.entityId === undefined || input.entityId === null
            ? null
            : String(input.entityId),
        summary: input.summary,
        metadata: input.metadata ? JSON.stringify(input.metadata) : null,
        ip: input.ip ?? null,
        userAgent: input.userAgent ?? null,
      })
      .returning();
    return row;
  }

  async list(
    filter: AuditListFilter,
  ): Promise<{ items: AuditLog[]; total: number }> {
    const conditions = [];
    if (filter.action) conditions.push(eq(auditLogs.action, filter.action));
    if (filter.since) conditions.push(gte(auditLogs.createdAt, filter.since));
    if (filter.q) {
      // `instr()` keeps the search literal: no wildcard injection, and the
      // query stays parameterised, so no SQL injection either.
      const needle = filter.q.toLowerCase();
      conditions.push(
        sql`instr(
          lower(${auditLogs.summary} || ' ' || coalesce(${auditLogs.actorEmail}, '') || ' ' || ${auditLogs.action}),
          ${needle}
        ) > 0`,
      );
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [items, totalRows] = await Promise.all([
      this.db
        .select()
        .from(auditLogs)
        .where(where)
        .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
        .limit(filter.limit)
        .offset(filter.offset),
      this.db
        .select({ count: sql<number>`count(*)` })
        .from(auditLogs)
        .where(where),
    ]);

    return { items, total: Number(totalRows[0]?.count ?? 0) };
  }

  /** Everything one person did, newest first, for their profile screen. */
  async byActor(actorId: number, limit: number): Promise<AuditLog[]> {
    return this.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.actorId, actorId))
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(limit);
  }

  /**
   * Aggregate numbers for the admin dashboard. GROUP BY runs inside SQLite,
   * not in Node, so the payload stays small as the log grows.
   */
  async stats(todayStart: Date): Promise<AuditStats> {
    const [totalRows, todayRows, byAction] = await Promise.all([
      this.db.select({ count: sql<number>`count(*)` }).from(auditLogs),
      this.db
        .select({ count: sql<number>`count(*)` })
        .from(auditLogs)
        .where(gte(auditLogs.createdAt, todayStart)),
      this.db
        .select({
          action: auditLogs.action,
          count: sql<number>`count(*)`,
        })
        .from(auditLogs)
        .groupBy(auditLogs.action)
        .orderBy(desc(sql`count(*)`))
        .limit(12),
    ]);

    return {
      total: Number(totalRows[0]?.count ?? 0),
      today: Number(todayRows[0]?.count ?? 0),
      byAction: byAction.map((row) => ({
        action: row.action,
        count: Number(row.count),
      })),
    };
  }
}
