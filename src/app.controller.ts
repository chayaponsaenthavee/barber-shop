import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Controller, Get, Header, InternalServerErrorException } from '@nestjs/common';
import { Public } from '@nestjs/authentication';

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
    try {
      const indexPath = resolve(process.cwd(), 'public', 'index.html');
      return await readFile(indexPath, 'utf8');
    } catch (error) {
      console.error('Failed to read public/index.html:', error);
      throw new InternalServerErrorException('Unable to load UI page');
    }
  }
}