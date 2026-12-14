import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'sqlite',
  schema: './src/db/schema.ts',
  out: './drizzle',
  dbCredentials: {
    url: process.env.DATABASE_URL ?? 'file:./data/app.db',
    // Only used when the URL points at Turso/libSQL Cloud.
    authToken: process.env.DATABASE_AUTH_TOKEN,
  },
});
