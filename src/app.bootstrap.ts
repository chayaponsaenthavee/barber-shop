import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule, ObserveInstrument } from './app.module.js';
import { configureApp } from './app.setup.js';

export interface BootstrapOptions {
  /** Serve `public/` from this process (off on Vercel; the CDN serves it). */
  staticAssets?: boolean;
}

/**
 * Builds the Nest application with the same wiring as production. Shared by the
 * local `listen()` entrypoint and the Vercel serverless handler so both run the
 * same security headers, validation and shutdown hooks.
 */
export async function createApp({
  staticAssets = !process.env.VERCEL,
}: BootstrapOptions = {}): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    instrument: ObserveInstrument,
    // `configureApp` registers the parsers itself, with a small body limit.
    bodyParser: false,
  });
  configureApp(app, { staticAssets });
  app.enableShutdownHooks();
  return app;
}
