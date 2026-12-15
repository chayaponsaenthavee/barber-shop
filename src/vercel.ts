import type { IncomingMessage, ServerResponse } from 'node:http';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { createApp } from './app.bootstrap.js';

let appPromise: Promise<NestExpressApplication> | undefined;

/**
 * Vercel serverless entrypoint. The Nest app is created once per warm function
 * instance and reused for later requests; Vercel serves `public/` from its CDN
 * before this runs.
 */
export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  appPromise ??= createApp({ staticAssets: false }).then(async (app) => {
    await app.init();
    return app;
  });

  const app = await appPromise;
  app.getHttpAdapter().getInstance()(req, res);
}
