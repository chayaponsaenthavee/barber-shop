import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthenticationModule } from '@nestjs/authentication';
import { AuthorizationModule } from '@nestjs/authorization';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { createObserveModule } from '@nestjs/observe';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AppController } from './app.controller.js';
import { AuditModule } from './audit/audit.module.js';
import { AuthModule } from './auth/auth.module.js';
import { BookingsModule } from './bookings/bookings.module.js';
import { CatalogModule } from './catalog/catalog.module.js';
import { validateEnv } from './config/env.validation.js';
import { CustomersModule } from './customers/customers.module.js';
import { DatabaseModule } from './db/database.module.js';
import { HealthModule } from './health/health.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

// Vercel runs the app as a serverless function: there is no long-lived
// process, so an in-process cron would fire irregularly or not at all. The
// reminder queue still works; schedule it externally on serverless.
const schedulerModules = process.env.VERCEL ? [] : [ScheduleModule.forRoot()];

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    DatabaseModule,
    AuditModule,
    // Authentication must come before authorization: both install a global
    // guard, and the second one needs the user the first one resolved.
    AuthenticationModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        accessToken: {
          key: config.getOrThrow<string>('JWT_SECRET'),
          ttl: '15m',
        },
        // Rotating, single-use refresh tokens, stored in the database by
        // `DrizzleRefreshTokenStore` in AuthModule.
        refreshToken: { ttl: '30d', absoluteTtl: '90d' },
        allowInMemoryStorage: config.get<string>('NODE_ENV') !== 'production',
      }),
    }),
    AuthorizationModule.forRoot(),
    // Cron jobs for the reminder queue (skipped on serverless).
    ...schedulerModules,
    // A blunt global limit; the auth routes add tighter ones.
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 240 }]),
    AuthModule,
    CatalogModule,
    BookingsModule,
    CustomersModule,
    NotificationsModule,
    HealthModule,
    // Distributed tracing, auto-correlated logs, request/job metrics, error
    // telemetry, alarms, and more — out of the box. Run
    // `npx @nestjs/observe link` to write the key pair into .env.
    ObserveModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        appKey: config.get<string>('OBSERVE_APP_KEY') ?? 'YOUR_APP_KEY',
        appSecret:
          config.get<string>('OBSERVE_APP_SECRET') ?? 'YOUR_APP_SECRET',
        serviceId: 'cm-nest-demo',
      }),
    }),
  ],
  controllers: [AppController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
