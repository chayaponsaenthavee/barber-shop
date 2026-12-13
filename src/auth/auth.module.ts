import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AdminPolicy } from './admin.policy.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { JwtAuthProvider } from './jwt-auth.provider.js';
import { DrizzleRefreshTokenStore } from './refresh-token.store.js';
import { UsersRepository } from './users.repository.js';

@Module({
  imports: [AuditModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    UsersRepository,
    JwtAuthProvider,
    AdminPolicy,
    // Registers itself with AuthenticationStorage from its constructor, so
    // refresh tokens live in SQLite instead of process memory.
    DrizzleRefreshTokenStore,
  ],
  exports: [UsersRepository, AdminPolicy],
})
export class AuthModule {}
