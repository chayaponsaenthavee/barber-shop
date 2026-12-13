import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq } from 'drizzle-orm';
import type { Database } from '../db/database.module.js';
import { users, type Role } from '../db/schema.js';
import type { AuthUser } from './auth.types.js';

export interface CredentialsRecord {
  user: AuthUser;
  passwordHash: string;
}

const publicColumns = {
  id: users.id,
  email: users.email,
  name: users.name,
  role: users.role,
};

@Injectable()
export class UsersRepository {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async findById(id: number): Promise<AuthUser | null> {
    const [row] = await this.db
      .select(publicColumns)
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    return row ?? null;
  }

  /** Only sign-in uses this: the hash never leaves the repository any other way. */
  async findCredentials(email: string): Promise<CredentialsRecord | null> {
    const [row] = await this.db
      .select({ ...publicColumns, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.email, email.trim().toLowerCase()))
      .limit(1);
    if (!row) return null;

    const { passwordHash, ...user } = row;
    return { user, passwordHash };
  }

  async create(input: {
    email: string;
    name: string;
    passwordHash: string;
    role?: Role;
  }): Promise<AuthUser> {
    const [row] = await this.db
      .insert(users)
      .values({ ...input, email: input.email.trim().toLowerCase() })
      .returning(publicColumns);
    return row;
  }

  async updatePasswordHash(id: number, passwordHash: string): Promise<void> {
    await this.db.update(users).set({ passwordHash }).where(eq(users.id, id));
  }
}
