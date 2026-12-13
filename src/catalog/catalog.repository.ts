import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, asc, eq, gte } from 'drizzle-orm';
import type { Database } from '../db/database.module.js';
import {
  resourceDaysOff,
  resources,
  resourceSchedules,
  services,
  storeClosures,
  type Resource,
  type Service,
} from '../db/schema.js';

export interface NewService {
  name: string;
  durationMinutes: number;
  priceCents: number;
}

export interface ServicePatch {
  name?: string;
  durationMinutes?: number;
  priceCents?: number;
  active?: boolean;
}

export interface WeeklyWindowRow {
  weekday: number;
  startMinutes: number;
  endMinutes: number;
}

export interface DayOffRow {
  day: string;
  reason: string | null;
}

export interface ClosureRow {
  day: string;
  reason: string | null;
}

@Injectable()
export class CatalogRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  listServices(activeOnly: boolean): Promise<Service[]> {
    return this.db
      .select()
      .from(services)
      .where(activeOnly ? eq(services.active, true) : undefined)
      .orderBy(asc(services.id));
  }

  async findService(id: number): Promise<Service | null> {
    const [row] = await this.db
      .select()
      .from(services)
      .where(eq(services.id, id))
      .limit(1);
    return row ?? null;
  }

  async createService(input: NewService): Promise<Service> {
    const [row] = await this.db.insert(services).values(input).returning();
    return row;
  }

  async updateService(
    id: number,
    patch: ServicePatch,
  ): Promise<Service | null> {
    const [row] = await this.db
      .update(services)
      .set(patch)
      .where(eq(services.id, id))
      .returning();
    return row ?? null;
  }

  listResources(activeOnly: boolean): Promise<Resource[]> {
    return this.db
      .select()
      .from(resources)
      .where(activeOnly ? eq(resources.active, true) : undefined)
      .orderBy(asc(resources.id));
  }

  async findResource(id: number): Promise<Resource | null> {
    const [row] = await this.db
      .select()
      .from(resources)
      .where(eq(resources.id, id))
      .limit(1);
    return row ?? null;
  }

  async createResource(name: string): Promise<Resource> {
    const [row] = await this.db.insert(resources).values({ name }).returning();
    return row;
  }

  /** Replaces a resource's whole weekly schedule in one transaction. */
  async replaceSchedule(
    resourceId: number,
    followBusinessHours: boolean,
    weekly: WeeklyWindowRow[],
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .update(resources)
        .set({ followBusinessHours })
        .where(eq(resources.id, resourceId));
      await tx
        .delete(resourceSchedules)
        .where(eq(resourceSchedules.resourceId, resourceId));
      if (weekly.length > 0) {
        await tx.insert(resourceSchedules).values(
          weekly.map((window) => ({
            resourceId,
            weekday: window.weekday,
            openMinutes: window.startMinutes,
            closeMinutes: window.endMinutes,
          })),
        );
      }
    });
  }

  listSchedule(resourceId: number): Promise<WeeklyWindowRow[]> {
    return this.db
      .select({
        weekday: resourceSchedules.weekday,
        startMinutes: resourceSchedules.openMinutes,
        endMinutes: resourceSchedules.closeMinutes,
      })
      .from(resourceSchedules)
      .where(eq(resourceSchedules.resourceId, resourceId))
      .orderBy(asc(resourceSchedules.weekday));
  }

  listDaysOff(resourceId: number, fromDay: string): Promise<DayOffRow[]> {
    return this.db
      .select({ day: resourceDaysOff.day, reason: resourceDaysOff.reason })
      .from(resourceDaysOff)
      .where(
        and(
          eq(resourceDaysOff.resourceId, resourceId),
          gte(resourceDaysOff.day, fromDay),
        ),
      )
      .orderBy(asc(resourceDaysOff.day));
  }

  async findDayOff(resourceId: number, day: string): Promise<DayOffRow | null> {
    const [row] = await this.db
      .select({ day: resourceDaysOff.day, reason: resourceDaysOff.reason })
      .from(resourceDaysOff)
      .where(
        and(
          eq(resourceDaysOff.resourceId, resourceId),
          eq(resourceDaysOff.day, day),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  async addDayOff(
    resourceId: number,
    day: string,
    reason: string | null,
  ): Promise<void> {
    await this.db
      .insert(resourceDaysOff)
      .values({ resourceId, day, reason })
      .onConflictDoNothing();
  }

  async removeDayOff(resourceId: number, day: string): Promise<boolean> {
    const rows = await this.db
      .delete(resourceDaysOff)
      .where(
        and(
          eq(resourceDaysOff.resourceId, resourceId),
          eq(resourceDaysOff.day, day),
        ),
      )
      .returning({ id: resourceDaysOff.id });
    return rows.length > 0;
  }

  listClosures(fromDay: string): Promise<ClosureRow[]> {
    return this.db
      .select({ day: storeClosures.day, reason: storeClosures.reason })
      .from(storeClosures)
      .where(gte(storeClosures.day, fromDay))
      .orderBy(asc(storeClosures.day));
  }

  async findClosure(day: string): Promise<ClosureRow | null> {
    const [row] = await this.db
      .select({ day: storeClosures.day, reason: storeClosures.reason })
      .from(storeClosures)
      .where(eq(storeClosures.day, day))
      .limit(1);
    return row ?? null;
  }

  async addClosure(day: string, reason: string | null): Promise<void> {
    await this.db
      .insert(storeClosures)
      .values({ day, reason })
      .onConflictDoNothing();
  }

  async removeClosure(day: string): Promise<boolean> {
    const rows = await this.db
      .delete(storeClosures)
      .where(eq(storeClosures.day, day))
      .returning({ id: storeClosures.id });
    return rows.length > 0;
  }
}
