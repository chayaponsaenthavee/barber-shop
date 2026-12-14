import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AppModule, ObserveInstrument } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';

let server:
  | ((req: IncomingMessage, res: ServerResponse) => void | Promise<void>)
  | null = null;

async function getServer() {
  if (!server) {
    const app = await NestFactory.create<NestExpressApplication>(AppModule, {
      instrument: ObserveInstrument,
      bodyParser: false,
    });
    configureApp(app, { staticAssets: false });
    await app.init();
    server = app.getHttpAdapter().getInstance();
  }
  return server;
}

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
) {
  const instance = await getServer();
  return instance(req, res);
}