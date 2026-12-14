import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { PasswordHasher } from '@nestjs/authentication';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import * as schema from './schema.js';

const { resources, services, users } = schema;

const url = process.env.DATABASE_URL ?? 'file:./data/app.db';
// Vercel has no persistent disk: the build must talk to Turso.
if (process.env.VERCEL && !url.startsWith('libsql://')) {
  throw new Error(
    'Vercel builds must use a hosted database. Set DATABASE_URL to a Turso ' +
      'URL (libsql://…) and DATABASE_AUTH_TOKEN in the project settings.',
  );
}
if (url.startsWith('file:')) {
  mkdirSync(dirname(url.slice('file:'.length)), { recursive: true });
}

const db = drizzle({
  connection: { url, authToken: process.env.DATABASE_AUTH_TOKEN },
  schema,
});
await migrate(db, {
  migrationsFolder: resolve(import.meta.dirname, '../../drizzle'),
});

const adminEmail = 'admin@example.com';
const [existingAdmin] = await db
  .select({ id: users.id })
  .from(users)
  .where(eq(users.email, adminEmail))
  .limit(1);

if (!existingAdmin) {
  await db.insert(users).values({
    email: adminEmail,
    name: 'ผู้ดูแลระบบ',
    passwordHash: await new PasswordHasher().hash('admin12345'),
    role: 'admin',
  });
  console.log(`Created admin ${adminEmail} / admin12345`);
}

const seedServices = [
  { name: 'ตัดผมชาย', durationMinutes: 30, priceCents: 30_000 },
  { name: 'สระ + เป่า', durationMinutes: 45, priceCents: 45_000 },
  { name: 'ทำสีผม', durationMinutes: 120, priceCents: 150_000 },
];

for (const seed of seedServices) {
  const [existing] = await db
    .select({ id: services.id })
    .from(services)
    .where(eq(services.name, seed.name))
    .limit(1);
  if (!existing) {
    await db.insert(services).values(seed);
    console.log(`Created service ${seed.name}`);
  }
}

for (const name of ['ช่างหนึ่ง', 'ช่างสอง']) {
  const [existing] = await db
    .select({ id: resources.id })
    .from(resources)
    .where(eq(resources.name, name))
    .limit(1);
  if (!existing) {
    await db.insert(resources).values({ name });
    console.log(`Created resource ${name}`);
  }
}

console.log('Seed complete.');
db.$client.close();
