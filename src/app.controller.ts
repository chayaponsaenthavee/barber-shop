import { Controller, Get } from '@nestjs/common';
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
