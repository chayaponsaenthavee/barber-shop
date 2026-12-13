import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule, ObserveInstrument } from './app.module.js';
import { configureApp } from './app.setup.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    instrument: ObserveInstrument,
    // `configureApp` registers the parsers itself, with a small body limit.
    bodyParser: false,
  });
  configureApp(app, { staticAssets: true });
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3000);
  console.log(
    `Booking app running on http://localhost:${process.env.PORT ?? 3000}`,
  );
}
await bootstrap();
