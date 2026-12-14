import { describe, expect, it } from 'vitest';
import { validateEnv } from './env.validation.js';

const jwtSecret = 'serverless-test-secret-that-is-at-least-32-bytes';

describe('validateEnv', () => {
  it('accepts a local SQLite file outside Vercel', () => {
    const env = validateEnv({ JWT_SECRET: jwtSecret });
    expect(env.DATABASE_URL).toBe('file:./data/app.db');
  });

  it('rejects a file database on Vercel with a Turso hint', () => {
    expect(() => validateEnv({ JWT_SECRET: jwtSecret, VERCEL: '1' })).toThrow(
      /Vercel has no persistent disk[\s\S]*libsql:\/\//,
    );
  });

  it('requires a token for a hosted libSQL database', () => {
    expect(() =>
      validateEnv({
        JWT_SECRET: jwtSecret,
        DATABASE_URL: 'libsql://example.turso.io',
      }),
    ).toThrow(/DATABASE_AUTH_TOKEN/);
  });

  it('accepts a hosted libSQL database with its token', () => {
    const env = validateEnv({
      JWT_SECRET: jwtSecret,
      VERCEL: '1',
      DATABASE_URL: 'libsql://example.turso.io',
      DATABASE_AUTH_TOKEN: 'token',
    });
    expect(env.DATABASE_URL).toBe('libsql://example.turso.io');
  });
});
