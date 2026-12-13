import { resolve } from 'node:path';
import {
  StandardSchemaValidationPipe,
  type INestApplication,
} from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';

/**
 * Security headers for every response. The UI is a same-origin static app, so
 * the policy can stay strict: no third-party scripts, no inline scripts, and
 * no framing. API responses are marked `no-store` so shared caches never keep
 * a token or somebody's bookings.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const API_PREFIXES = [
  '/auth',
  '/bookings',
  '/services',
  '/resources',
  '/admin',
  '/health',
];

export function securityHeaders(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  res.setHeader('Content-Security-Policy', CONTENT_SECURITY_POLICY);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=()',
  );
  if (process.env.NODE_ENV === 'production') {
    res.setHeader(
      'Strict-Transport-Security',
      'max-age=31536000; includeSubDomains',
    );
  }
  if (API_PREFIXES.some((prefix) => req.path.startsWith(prefix))) {
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
}

export interface AppSetupOptions {
  /** Serve `public/` from the same origin (the real app does, tests don't). */
  staticAssets?: boolean;
}

/**
 * Everything that turns the Nest container into this app: security headers,
 * validation, body limits, proxy trust and the static UI. `main.ts` and the
 * e2e test both call it, so a test exercises the same middleware the server
 * runs.
 */
export function configureApp(
  app: INestApplication,
  { staticAssets = false }: AppSetupOptions = {},
): void {
  const express = app as NestExpressApplication;
  // Hide the framework banner and let the proxy's client address through.
  (express.getHttpAdapter().getInstance() as { disable(name: string): void })
    .disable('x-powered-by');

  app.use(securityHeaders);
  // The app sends and accepts JSON only; a small limit keeps a request from
  // buffering megabytes before validation rejects it.
  express.useBodyParser('json', { limit: '64kb' });
  express.useBodyParser('urlencoded', { limit: '16kb', extended: false });

  // Routes declare their own Zod schema with `@Body({ schema })` etc.
  app.useGlobalPipes(new StandardSchemaValidationPipe());

  // Rate limiting keys on the client IP; behind a load balancer it must read
  // X-Forwarded-For instead of the proxy's address.
  express.set('trust proxy', 1);

  if (staticAssets) {
    // The booking and admin screens are a small static app in public/.
    express.useStaticAssets(resolve(import.meta.dirname, '../public'), {
      etag: true,
      maxAge: process.env.NODE_ENV === 'production' ? '1h' : 0,
      index: 'index.html',
    });
  }
}
