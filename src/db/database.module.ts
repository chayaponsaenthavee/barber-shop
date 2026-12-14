import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { DrizzleModule } from '@nestjs/drizzle';
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import * as schema from './schema.js';

export type Database = LibSQLDatabase<typeof schema>;

// Migrations live at the project root, next to `dist/` and `package.json`.
// `vercel-build` applies them during the Vercel build, because the SQL files
// are not part of the serverless function bundle.
const migrationsFolder = resolve(import.meta.dirname, '../../drizzle');

@Module({
  imports: [
    DrizzleModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      // One database (and one migration run) per application instance, so
      // e2e tests that build the app twice get their own connections.
      useFactory: async (config: ConfigService) => {
        const url = config.getOrThrow<string>('DATABASE_URL');
        // A hosted libSQL/Turso database needs its token; a local file does
        // not. `drizzle` tolerates `authToken: undefined` for file URLs.
        const authToken = config.get<string>('DATABASE_AUTH_TOKEN');
        if (url.startsWith('file:')) {
          mkdirSync(dirname(url.slice('file:'.length)), { recursive: true });
        }
        const db = drizzle({ connection: { url, authToken }, schema });
        // Single-instance deployments can migrate on boot. With several
        // replicas, run `drizzle-kit migrate` as a release step instead.
        // Vercel is serverless: `vercel-build` migrates and seeds before the
        // deployment exists, and the SQL files are not in the function bundle.
        if (!process.env.VERCEL) {
          await migrate(db, { migrationsFolder });
        }
        return { db };
      },
    }),
  ],
})
export class DatabaseModule {}
