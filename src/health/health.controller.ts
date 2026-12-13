import { Controller, Get } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import {
  HealthCheck,
  HealthCheckService,
  HealthIndicatorService,
} from '@nestjs/terminus';
import { SkipThrottle } from '@nestjs/throttler';
import { sql } from 'drizzle-orm';
import type { Database } from '../db/database.module.js';

@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly indicators: HealthIndicatorService,
    @InjectDrizzle() private readonly db: Database,
  ) {}

  /** Load-balancer liveness/readiness probe. */
  @Public()
  @SkipThrottle()
  @HealthCheck()
  @Get()
  check() {
    return this.health.check([
      () =>
        this.indicators.check('database').attempt(async () => {
          await this.db.run(sql`select 1`);
        }),
    ]);
  }
}
