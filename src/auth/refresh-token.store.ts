import { Injectable } from '@nestjs/common';
import {
  AuthenticationStorage,
  type RefreshTokenRecord,
  type RefreshTokenStore,
} from '@nestjs/authentication';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, isNull, lt } from 'drizzle-orm';
import type { Database } from '../db/database.module.js';
import { refreshTokens, revokedTokenFamilies } from '../db/schema.js';

/**
 * Refresh tokens survive restarts: only their SHA-256 is stored, never the
 * token itself. Revocations are recorded by family so a token saved by an
 * in-flight refresh after the logout is still refused.
 */
@Injectable()
export class DrizzleRefreshTokenStore implements RefreshTokenStore {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    storage: AuthenticationStorage,
  ) {
    storage.registerSource({ refreshTokens: this });
  }

  async getRefreshToken(id: string): Promise<RefreshTokenRecord | undefined> {
    const [row] = await this.db
      .select()
      .from(refreshTokens)
      .where(eq(refreshTokens.id, id))
      .limit(1);
    if (!row) return undefined;

    return {
      id: row.id,
      familyId: row.familyId,
      userId: row.userId,
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
      familyExpiresAt: row.familyExpiresAt,
      usedAt: row.usedAt ?? undefined,
      claims: row.claims
        ? (JSON.parse(row.claims) as Record<string, unknown>)
        : undefined,
    };
  }

  async saveRefreshToken(record: RefreshTokenRecord): Promise<void> {
    await this.db.transaction(async (tx) => {
      // Keep the table bounded: a family past its absolute lifetime can
      // never be refreshed again, so its rows and revocation are dead weight.
      await tx
        .delete(refreshTokens)
        .where(lt(refreshTokens.familyExpiresAt, new Date()));
      await tx.insert(refreshTokens).values({
        id: record.id,
        familyId: record.familyId,
        userId: record.userId,
        createdAt: record.createdAt,
        expiresAt: record.expiresAt,
        familyExpiresAt: record.familyExpiresAt,
        usedAt: record.usedAt ?? null,
        claims: record.claims ? JSON.stringify(record.claims) : null,
      });
    });
  }

  async markRefreshTokenUsed(id: string, at: Date): Promise<boolean> {
    // One conditional write: exactly one concurrent caller gets a row back.
    const rows = await this.db
      .update(refreshTokens)
      .set({ usedAt: at })
      .where(and(eq(refreshTokens.id, id), isNull(refreshTokens.usedAt)))
      .returning({ id: refreshTokens.id });
    return rows.length > 0;
  }

  async revokeRefreshTokenFamily(familyId: string): Promise<void> {
    const [token] = await this.db
      .select({ userId: refreshTokens.userId })
      .from(refreshTokens)
      .where(eq(refreshTokens.familyId, familyId))
      .limit(1);

    await this.db
      .insert(revokedTokenFamilies)
      .values({
        familyId,
        userId: token?.userId ?? 'unknown',
        revokedAt: new Date(),
      })
      .onConflictDoNothing();
  }

  async isRefreshTokenFamilyRevoked(familyId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ familyId: revokedTokenFamilies.familyId })
      .from(revokedTokenFamilies)
      .where(eq(revokedTokenFamilies.familyId, familyId))
      .limit(1);
    return Boolean(row);
  }

  async revokeUserRefreshTokens(userId: string): Promise<void> {
    const families = await this.db
      .selectDistinct({ familyId: refreshTokens.familyId })
      .from(refreshTokens)
      .where(eq(refreshTokens.userId, userId));

    if (families.length === 0) return;
    const now = new Date();
    await this.db
      .insert(revokedTokenFamilies)
      .values(
        families.map((family) => ({
          familyId: family.familyId,
          userId,
          revokedAt: now,
        })),
      )
      .onConflictDoNothing();
  }
}
