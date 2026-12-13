import { Injectable } from '@nestjs/common';
import {
  AuthenticationRegistry,
  JwtBearerProvider,
  type JwtClaims,
} from '@nestjs/authentication';
import type { AuthUser } from './auth.types.js';
import { UsersRepository } from './users.repository.js';

/**
 * Turns `Authorization: Bearer <jwt>` into the current user. The user is
 * loaded from the database on every request, so a role change or a deleted
 * account takes effect immediately, not when the token expires.
 */
@Injectable()
export class JwtAuthProvider extends JwtBearerProvider<AuthUser> {
  constructor(
    private readonly users: UsersRepository,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerProvider(this);
  }

  async validate(claims: JwtClaims): Promise<AuthUser | null> {
    const id = Number(claims.sub);
    return Number.isInteger(id) ? this.users.findById(id) : null;
  }
}
