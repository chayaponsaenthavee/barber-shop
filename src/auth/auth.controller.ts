import {
  Body,
  Controller,
  Get,
  HttpCode,
  Patch,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import {
  CurrentUser,
  Public,
  RefreshTokenError,
  TokenService,
} from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { AuditService, AUDIT_ACTIONS } from '../audit/audit.service.js';
import { clientInfo } from '../audit/request-info.js';
import {
  changePasswordSchema,
  refreshTokenSchema,
  signInSchema,
  signUpSchema,
  type ChangePasswordBody,
  type RefreshTokenBody,
  type SignInBody,
  type SignUpBody,
} from './auth.schemas.js';
import { AuthService } from './auth.service.js';
import type { AuthUser } from './auth.types.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
  ) {}

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('sign-up')
  async signUp(
    @Body({ schema: signUpSchema }) body: SignUpBody,
    @Req() req: Request,
  ) {
    const result = await this.auth.signUp(body);
    await this.audit.record({
      actor: result.user,
      action: AUDIT_ACTIONS.signUp,
      entityType: 'user',
      entityId: result.user.id,
      summary: `สมัครสมาชิกใหม่ ${result.user.email}`,
      client: clientInfo(req),
    });
    return result;
  }

  /** Sign-in creates nothing, so 200 rather than Nest's default 201. */
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('sign-in')
  @HttpCode(200)
  async signIn(
    @Body({ schema: signInSchema }) body: SignInBody,
    @Req() req: Request,
  ) {
    try {
      const result = await this.auth.signIn(body.email, body.password);
      await this.audit.record({
        actor: result.user,
        action: AUDIT_ACTIONS.signIn,
        entityType: 'user',
        entityId: result.user.id,
        summary: `เข้าสู่ระบบ ${result.user.email}`,
        client: clientInfo(req),
      });
      return result;
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        await this.audit.record({
          actor: null,
          action: AUDIT_ACTIONS.signInFailed,
          entityType: 'user',
          summary: `เข้าสู่ระบบไม่สำเร็จ (อีเมลหรือรหัสผ่านไม่ถูกต้อง): ${body.email.toLowerCase()}`,
          metadata: { email: body.email.toLowerCase() },
          client: clientInfo(req),
        });
      }
      throw error;
    }
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('refresh')
  @HttpCode(200)
  async refresh(
    @Body({ schema: refreshTokenSchema }) body: RefreshTokenBody,
    @Req() req: Request,
  ) {
    try {
      return await this.tokens.refresh(body.refreshToken);
    } catch (error) {
      if (error instanceof RefreshTokenError) {
        await this.audit.record({
          actor: null,
          action: AUDIT_ACTIONS.refreshFailed,
          summary: `ต่ออายุเซสชันไม่สำเร็จ (${error.reason})`,
          metadata: { reason: error.reason },
          client: clientInfo(req),
        });
      }
      throw error;
    }
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('sign-out')
  @HttpCode(204)
  async signOut(
    @Body({ schema: refreshTokenSchema }) body: RefreshTokenBody,
    @Req() req: Request,
  ) {
    await this.tokens.revoke(body.refreshToken);
    await this.audit.record({
      actor: null,
      action: AUDIT_ACTIONS.signOut,
      summary: 'ออกจากระบบ (ปิด refresh token ของอุปกรณ์นี้)',
      client: clientInfo(req),
    });
  }

  /** Signs out every device of the account, including this one. */
  @Can.Anyone()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('sign-out-all')
  @HttpCode(204)
  async signOutAll(@CurrentUser() user: AuthUser, @Req() req: Request) {
    await this.auth.revokeAllSessions(user.id);
    await this.audit.record({
      actor: user,
      action: AUDIT_ACTIONS.sessionsRevoked,
      entityType: 'user',
      entityId: user.id,
      summary: `ออกจากระบบทุกอุปกรณ์: ${user.email}`,
      client: clientInfo(req),
    });
  }

  @Can.Anyone()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Patch('password')
  async changePassword(
    @CurrentUser() user: AuthUser,
    @Body({ schema: changePasswordSchema }) body: ChangePasswordBody,
    @Req() req: Request,
  ) {
    const tokens = await this.auth.changePassword(
      user,
      body.currentPassword,
      body.newPassword,
    );
    await this.audit.record({
      actor: user,
      action: AUDIT_ACTIONS.passwordChanged,
      entityType: 'user',
      entityId: user.id,
      summary: `เปลี่ยนรหัสผ่านและยกเลิกเซสชันอื่นทั้งหมด: ${user.email}`,
      client: clientInfo(req),
    });
    return tokens;
  }

  @Can.Anyone()
  @Get('me')
  me(@CurrentUser() user: AuthUser): AuthUser {
    return user;
  }
}
