import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  Controller,
  Get,
  Header,
  InternalServerErrorException,
} from '@nestjs/common';
import { Public } from '@nestjs/authentication';

const INDEX_CANDIDATES = [
  resolve(process.cwd(), 'public', 'index.html'),
  resolve(import.meta.dirname, '../public/index.html'),
];

@Controller('api')
export class AppController {
  @Public()
  @Get()
  getInfo() {
    return {
      name: 'cm-nest-demo',
      status: 'ok',
      docs: 'GET /services, GET /resources, GET /bookings/availability',
      ui: '/',
      health: '/health',
    };
  }
}

@Controller()
export class WebController {
  @Public()
  @Get()
  @Header('Content-Type', 'text/html; charset=utf-8')
  async getIndex(): Promise<string> {
    for (const indexPath of INDEX_CANDIDATES) {
      try {
        return await readFile(indexPath, 'utf8');
      } catch {
        // Try the next candidate (process.cwd() differs between local/Vercel).
      }
    }
    console.error('Failed to read public/index.html from:', INDEX_CANDIDATES);
    throw new InternalServerErrorException('Unable to load UI page');
  }
}
