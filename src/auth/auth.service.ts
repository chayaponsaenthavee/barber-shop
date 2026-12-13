import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import {
  PasswordHasher,
  TokenService,
  type TokenPair,
} from '@nestjs/authentication';
import { isUniqueViolation } from '../db/constraints.js';
import type { AuthUser } from './auth.types.js';
import { UsersRepository } from './users.repository.js';

export interface SignUpInput {
  email: string;
  password: string;
  name: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersRepository,
    private readonly passwordHasher: PasswordHasher,
    private readonly tokens: TokenService,
  ) {}

  async signUp(input: SignUpInput): Promise<{ user: AuthUser } & TokenPair> {
    const passwordHash = await this.passwordHasher.hash(input.password);

    let user: AuthUser;
    try {
      // Insert and let the unique index decide: checking first would let two
      // simultaneous sign-ups both pass the check.
      user = await this.users.create({ ...input, passwordHash });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('Email already registered');
      }
      throw error;
    }

    const tokens = await this.tokens.issue(String(user.id), {
      method: 'password',
    });
    return { user, ...tokens };
  }

  async signIn(
    email: string,
    password: string,
  ): Promise<{ user: AuthUser } & TokenPair> {
    const found = await this.users.findCredentials(email);
    // verify() hashes a dummy value when the user does not exist, so an
    // unknown email takes as long as a wrong password.
    const valid = await this.passwordHasher.verify(
      password,
      found?.passwordHash,
    );
    if (!valid || !found) {
      throw new UnauthorizedException('Invalid email or password');
    }

    if (this.passwordHasher.needsRehash(found.passwordHash)) {
      await this.users.updatePasswordHash(
        found.user.id,
        await this.passwordHasher.hash(password),
      );
    }

    const tokens = await this.tokens.issue(String(found.user.id), {
      method: 'password',
    });
    return { user: found.user, ...tokens };
  }

  /**
   * Changes the password of the signed-in user. Every refresh token of the
   * account is revoked first (other devices lose their session), then this
   * device receives a fresh pair so the change does not sign the user out.
   */
  async changePassword(
    user: AuthUser,
    currentPassword: string,
    newPassword: string,
  ): Promise<TokenPair> {
    const found = await this.users.findCredentials(user.email);
    const valid = await this.passwordHasher.verify(
      currentPassword,
      found?.passwordHash,
    );
    if (!valid || !found) {
      throw new UnauthorizedException('Current password is incorrect');
    }
    if (currentPassword === newPassword) {
      throw new BadRequestException(
        'The new password must be different from the current one',
      );
    }

    await this.users.updatePasswordHash(
      user.id,
      await this.passwordHasher.hash(newPassword),
    );
    await this.tokens.revokeAll(String(user.id));
    return this.tokens.issue(String(user.id), { method: 'password' });
  }

  /** Signs the account out of every device. */
  async revokeAllSessions(userId: number): Promise<void> {
    await this.tokens.revokeAll(String(userId));
  }
}
