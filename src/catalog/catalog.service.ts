import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  dayKeyInZone,
  formatTimeOfDay,
  isValidDayKey,
  parseTimeOfDay,
  type DayAvailabilityConfig,
  type WeeklyWindow,
} from '../bookings/availability.js';
import type { Resource, Service } from '../db/schema.js';
import {
  CatalogRepository,
  type NewService,
} from './catalog.repository.js';
import type {
  ClosureBody,
  DayOffBody,
  ScheduleBody,
  UpdateServiceBody,
} from './catalog.schemas.js';

export interface ServiceResponse {
  id: number;
  name: string;
  durationMinutes: number;
  priceCents: number;
  price: string;
  active: boolean;
}

export interface ResourceResponse {
  id: number;
  name: string;
  followBusinessHours: boolean;
  active: boolean;
}

export interface WeeklyWindowResponse {
  weekday: number;
  open: string;
  close: string;
}

export interface ScheduleResponse {
  resourceId: number;
  followBusinessHours: boolean;
  weekly: WeeklyWindowResponse[];
  daysOff: { day: string; reason: string | null }[];
}

export interface DayConfig extends DayAvailabilityConfig {
  storeClosureReason: string | null;
  resourceDayOffReason: string | null;
}

export interface ClosureResponse {
  day: string;
  reason: string | null;
}

function toServiceResponse(service: Service): ServiceResponse {
  return {
    id: service.id,
    name: service.name,
    durationMinutes: service.durationMinutes,
    priceCents: service.priceCents,
    price: (service.priceCents / 100).toFixed(2),
    active: service.active,
  };
}

function toResourceResponse(resource: Resource): ResourceResponse {
  return {
    id: resource.id,
    name: resource.name,
    followBusinessHours: resource.followBusinessHours,
    active: resource.active,
  };
}

@Injectable()
export class CatalogService {
  private readonly slotMinutes: number;
  private readonly timeZone: string;

  constructor(
    private readonly catalog: CatalogRepository,
    config: ConfigService,
  ) {
    this.slotMinutes = config.getOrThrow<number>('SLOT_MINUTES');
    this.timeZone = config.getOrThrow<string>('BUSINESS_TIMEZONE');
  }

  async listServices(): Promise<ServiceResponse[]> {
    return (await this.catalog.listServices(true)).map(toServiceResponse);
  }

  async listResources(): Promise<ResourceResponse[]> {
    return (await this.catalog.listResources(true)).map(toResourceResponse);
  }

  async createService(input: NewService): Promise<ServiceResponse> {
    this.assertDuration(input.durationMinutes);
    if (input.priceCents < 0) {
      throw new BadRequestException('priceCents cannot be negative');
    }
    return toServiceResponse(await this.catalog.createService(input));
  }

  async updateService(
    id: number,
    patch: UpdateServiceBody,
  ): Promise<ServiceResponse> {
    if (patch.durationMinutes !== undefined) {
      this.assertDuration(patch.durationMinutes);
    }
    if (patch.priceCents !== undefined && patch.priceCents < 0) {
      throw new BadRequestException('priceCents cannot be negative');
    }
    const updated = await this.catalog.updateService(id, patch);
    if (!updated) throw new NotFoundException(`Service ${id} not found`);
    return toServiceResponse(updated);
  }

  async createResource(name: string): Promise<ResourceResponse> {
    return toResourceResponse(await this.catalog.createResource(name));
  }

  async getSchedule(resourceId: number): Promise<ScheduleResponse> {
    const resource = await this.requireResource(resourceId);
    const [weekly, daysOff] = await Promise.all([
      this.catalog.listSchedule(resourceId),
      this.catalog.listDaysOff(
        resourceId,
        dayKeyInZone(new Date(), this.timeZone),
      ),
    ]);
    return {
      resourceId,
      followBusinessHours: resource.followBusinessHours,
      weekly: weekly.map((window) => ({
        weekday: window.weekday,
        open: formatTimeOfDay(window.startMinutes),
        close: formatTimeOfDay(window.endMinutes),
      })),
      daysOff,
    };
  }

  async setSchedule(
    resourceId: number,
    body: ScheduleBody,
  ): Promise<ScheduleResponse> {
    await this.requireResource(resourceId);
    const weekly = this.parseWeekly(body);
    await this.catalog.replaceSchedule(
      resourceId,
      body.followBusinessHours,
      weekly,
    );
    return this.getSchedule(resourceId);
  }

  async addDayOff(resourceId: number, body: DayOffBody): Promise<void> {
    await this.requireResource(resourceId);
    this.assertDay(body.day);
    await this.catalog.addDayOff(resourceId, body.day, body.reason ?? null);
  }

  async removeDayOff(resourceId: number, day: string): Promise<void> {
    this.assertDay(day);
    const removed = await this.catalog.removeDayOff(resourceId, day);
    if (!removed) {
      throw new NotFoundException(
        `Resource ${resourceId} has no day off on ${day}`,
      );
    }
  }

  async listClosures(): Promise<ClosureResponse[]> {
    return this.catalog.listClosures(dayKeyInZone(new Date(), this.timeZone));
  }

  async addClosure(body: ClosureBody): Promise<void> {
    this.assertDay(body.day);
    await this.catalog.addClosure(body.day, body.reason ?? null);
  }

  async removeClosure(day: string): Promise<void> {
    this.assertDay(day);
    const removed = await this.catalog.removeClosure(day);
    if (!removed)
      throw new NotFoundException(`The store is not closed on ${day}`);
  }

  /** Everything the booking service needs to know about a resource on a day. */
  async dayConfig(resource: Resource, day: string): Promise<DayConfig> {
    const [closure, dayOff, weekly] = await Promise.all([
      this.catalog.findClosure(day),
      this.catalog.findDayOff(resource.id, day),
      resource.followBusinessHours
        ? Promise.resolve([])
        : this.catalog.listSchedule(resource.id),
    ]);
    return {
      storeClosed: closure !== null,
      resourceClosed: dayOff !== null,
      followBusinessHours: resource.followBusinessHours,
      weekly,
      storeClosureReason: closure?.reason ?? null,
      resourceDayOffReason: dayOff?.reason ?? null,
    };
  }

  async requireActiveService(id: number): Promise<Service> {
    const service = await this.catalog.findService(id);
    if (!service || !service.active) {
      throw new NotFoundException(`Service ${id} not found`);
    }
    return service;
  }

  /** One service by id, including inactive ones (admin edit screen). */
  async getService(id: number): Promise<ServiceResponse> {
    const service = await this.catalog.findService(id);
    if (!service) throw new NotFoundException(`Service ${id} not found`);
    return toServiceResponse(service);
  }

  /** One resource by id, including inactive ones (admin edit screen). */
  async getResource(id: number): Promise<ResourceResponse> {
    const resource = await this.catalog.findResource(id);
    if (!resource) throw new NotFoundException(`Resource ${id} not found`);
    return toResourceResponse(resource);
  }

  async requireActiveResource(id: number): Promise<Resource> {
    const resource = await this.catalog.findResource(id);
    if (!resource || !resource.active) {
      throw new NotFoundException(`Resource ${id} not found`);
    }
    return resource;
  }

  toServiceResponse(service: Service): ServiceResponse {
    return toServiceResponse(service);
  }

  toResourceResponse(resource: Resource): ResourceResponse {
    return toResourceResponse(resource);
  }

  get slotSize(): number {
    return this.slotMinutes;
  }

  private async requireResource(id: number): Promise<Resource> {
    const resource = await this.catalog.findResource(id);
    if (!resource) throw new NotFoundException(`Resource ${id} not found`);
    return resource;
  }

  private parseWeekly(body: ScheduleBody): WeeklyWindow[] {
    if (body.followBusinessHours) return [];
    if (body.weekly.length === 0) {
      throw new BadRequestException(
        'Provide at least one working window, or followBusinessHours: true',
      );
    }
    const weekdays = new Set<number>();
    return body.weekly.map((window) => {
      if (weekdays.has(window.weekday)) {
        throw new BadRequestException(
          `Weekday ${window.weekday} appears more than once`,
        );
      }
      weekdays.add(window.weekday);
      const openMinutes = parseTimeOfDay(window.open);
      const closeMinutes = parseTimeOfDay(window.close);
      if (openMinutes === null || closeMinutes === null) {
        throw new BadRequestException('Times must use HH:mm');
      }
      if (openMinutes >= closeMinutes) {
        throw new BadRequestException('close must be later than open');
      }
      return {
        weekday: window.weekday,
        startMinutes: openMinutes,
        endMinutes: closeMinutes,
      };
    });
  }

  private assertDuration(durationMinutes: number): void {
    if (durationMinutes % this.slotMinutes !== 0) {
      throw new BadRequestException(
        `durationMinutes must be a multiple of ${this.slotMinutes}`,
      );
    }
    if (durationMinutes <= 0 || durationMinutes > 8 * 60) {
      throw new BadRequestException(
        'durationMinutes must be between 15 minutes and 8 hours',
      );
    }
  }

  private assertDay(day: string): void {
    if (!isValidDayKey(day)) {
      throw new BadRequestException(
        `Invalid date: ${day} (expected YYYY-MM-DD)`,
      );
    }
  }
}
