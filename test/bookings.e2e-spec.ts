import type { INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// These must be set before AppModule is imported: its module factories read
// them at import time. An in-memory database keeps each test run isolated.
process.env.DATABASE_URL = ':memory:';
process.env.JWT_SECRET = 'e2e-only-secret-that-is-longer-than-32-bytes!';
process.env.BUSINESS_TIMEZONE = 'Asia/Bangkok';
process.env.BUSINESS_OPEN = '09:00';
process.env.BUSINESS_CLOSE = '18:00';
process.env.SLOT_MINUTES = '15';

const { AppModule } = await import('../src/app.module.js');
const { configureApp } = await import('../src/app.setup.js');

function dayKeyInBangkok(offsetDays: number): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
  }).format(new Date(Date.now() + offsetDays * 86_400_000));
}

/** The first calendar day at least `minOffsetDays` ahead that falls on `weekday`. */
function nextWeekday(weekday: number, minOffsetDays: number): string {
  for (let offset = minOffsetDays; offset < minOffsetDays + 7; offset += 1) {
    const key = dayKeyInBangkok(offset);
    const [year, month, day] = key.split('-').map(Number);
    if (new Date(Date.UTC(year, month - 1, day)).getUTCDay() === weekday) {
      return key;
    }
  }
  throw new Error(`No weekday ${weekday} found`);
}

describe('booking flow (e2e)', () => {
  let app: INestApplication<App>;
  let server: App;

  let adminToken: string;
  let customerToken: string;
  let customerRefreshToken: string;
  let serviceId: number;
  let resourceId: number;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();
    server = app.getHttpServer();

    const adminSignUp = await request(server)
      .post('/auth/sign-up')
      .send({
        email: 'admin@example.com',
        password: 'admin12345',
        name: 'Admin',
      })
      .expect(201);
    adminToken = adminSignUp.body.accessToken;

    // The sign-up route always creates customers; promote the account the
    // way an operator would, in the database.
    const { getDrizzleToken } = await import('@nestjs/drizzle');
    const { eq } = await import('drizzle-orm');
    const { users } = await import('../src/db/schema.js');
    const db =
      app.get<import('../src/db/database.module.js').Database>(
        getDrizzleToken(),
      );
    await db
      .update(users)
      .set({ role: 'admin' })
      .where(eq(users.email, 'admin@example.com'));

    // Sign in again so the request reloads the role from the database.
    const adminSignIn = await request(server)
      .post('/auth/sign-in')
      .send({ email: 'admin@example.com', password: 'admin12345' })
      .expect(200);
    adminToken = adminSignIn.body.accessToken;

    const service = await request(server)
      .post('/services')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Haircut', durationMinutes: 30, priceCents: 30000 })
      .expect(201);
    serviceId = service.body.id;

    const resource = await request(server)
      .post('/resources')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Chair 1' })
      .expect(201);
    resourceId = resource.body.id;

    const customer = await request(server)
      .post('/auth/sign-up')
      .send({
        email: 'customer@example.com',
        password: 'customer12345',
        name: 'Customer',
      })
      .expect(201);
    customerToken = customer.body.accessToken;
    customerRefreshToken = customer.body.refreshToken;
  });

  afterAll(async () => {
    await app.close();
  });

  it('rejects a customer creating a service', async () => {
    await request(server)
      .post('/services')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ name: 'Nope', durationMinutes: 30, priceCents: 100 })
      .expect(403);
  });

  it('lists free slots, books one, and refuses a double booking', async () => {
    const date = dayKeyInBangkok(2);

    const availability = await request(server)
      .get('/bookings/availability')
      .query({ serviceId, resourceId, date })
      .expect(200);

    expect(availability.body.date).toBe(date);
    expect(availability.body.slots.length).toBeGreaterThan(0);
    const startAt: string = availability.body.slots[0];

    const created = await request(server)
      .post('/bookings')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ serviceId, resourceId, startAt })
      .expect(201);

    expect(created.body.status).toBe('confirmed');
    expect(created.body.service.name).toBe('Haircut');
    expect(created.body.resource.name).toBe('Chair 1');

    const afterBooking = await request(server)
      .get('/bookings/availability')
      .query({ serviceId, resourceId, date })
      .expect(200);
    expect(afterBooking.body.slots).not.toContain(startAt);

    // Someone else tries the same slot: the slot table's primary key wins
    // the race, and the request answers 409.
    await request(server)
      .post('/bookings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ serviceId, resourceId, startAt })
      .expect(409);

    const mine = await request(server)
      .get('/bookings')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);
    expect(mine.body).toHaveLength(1);

    const adminDay = await request(server)
      .get('/admin/bookings')
      .set('Authorization', `Bearer ${adminToken}`)
      .query({ date })
      .expect(200);
    expect(adminDay.body).toHaveLength(1);

    await request(server)
      .delete(`/bookings/${created.body.id}`)
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(204);

    const afterCancel = await request(server)
      .get('/bookings/availability')
      .query({ serviceId, resourceId, date })
      .expect(200);
    expect(afterCancel.body.slots).toContain(startAt);
  });

  it('rejects a start that is not aligned to a slot', async () => {
    const date = dayKeyInBangkok(3);
    const startAt = `${date}T03:07:00.000Z`;
    await request(server)
      .post('/bookings')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ serviceId, resourceId, startAt })
      .expect(400);
  });

  it('closes every resource when the store is closed', async () => {
    const date = dayKeyInBangkok(4);

    await request(server)
      .post('/admin/closures')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ day: date, reason: 'Public holiday' })
      .expect(204);

    const availability = await request(server)
      .get('/bookings/availability')
      .query({ serviceId, resourceId, date })
      .expect(200);
    expect(availability.body.closed).toBe(true);
    expect(availability.body.slots).toEqual([]);
    expect(availability.body.windows).toEqual([]);
    expect(availability.body.reason).toContain('Public holiday');

    await request(server)
      .post('/bookings')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ serviceId, resourceId, startAt: `${date}T03:00:00.000Z` })
      .expect(400);

    const listed = await request(server)
      .get('/admin/closures')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(
      listed.body.map((closure: { day: string }) => closure.day),
    ).toContain(date);

    await request(server)
      .delete(`/admin/closures/${date}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(204);

    const reopened = await request(server)
      .get('/bookings/availability')
      .query({ serviceId, resourceId, date })
      .expect(200);
    expect(reopened.body.closed).toBe(false);
    expect(reopened.body.slots.length).toBeGreaterThan(0);
  });

  it('honours a per-resource weekly schedule and days off', async () => {
    const thursday = nextWeekday(4, 2);
    const friday = nextWeekday(5, 2);

    const saved = await request(server)
      .put(`/resources/${resourceId}/schedule`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        followBusinessHours: false,
        weekly: [{ weekday: 4, open: '10:00', close: '12:00' }],
      })
      .expect(200);
    expect(saved.body.followBusinessHours).toBe(false);
    expect(saved.body.weekly).toEqual([
      { weekday: 4, open: '10:00', close: '12:00' },
    ]);

    const onThursday = await request(server)
      .get('/bookings/availability')
      .query({ serviceId, resourceId, date: thursday })
      .expect(200);
    expect(onThursday.body.closed).toBe(false);
    expect(onThursday.body.windows).toEqual([{ start: '10:00', end: '12:00' }]);
    // 30-minute service, 15-minute grid, 10:00–12:00: seven starts, last 11:30.
    expect(onThursday.body.slots).toHaveLength(7);
    expect(onThursday.body.slots.at(0)).toBe(`${thursday}T03:00:00.000Z`);
    expect(onThursday.body.slots.at(-1)).toBe(`${thursday}T04:30:00.000Z`);

    const onFriday = await request(server)
      .get('/bookings/availability')
      .query({ serviceId, resourceId, date: friday })
      .expect(200);
    expect(onFriday.body.closed).toBe(true);
    expect(onFriday.body.slots).toEqual([]);

    await request(server)
      .post(`/resources/${resourceId}/days-off`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ day: thursday, reason: 'Training' })
      .expect(204);

    const onLeave = await request(server)
      .get('/bookings/availability')
      .query({ serviceId, resourceId, date: thursday })
      .expect(200);
    expect(onLeave.body.closed).toBe(true);
    expect(onLeave.body.reason).toContain('Training');

    await request(server)
      .delete(`/resources/${resourceId}/days-off/${thursday}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(204);

    await request(server)
      .put(`/resources/${resourceId}/schedule`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ followBusinessHours: true, weekly: [] })
      .expect(200);

    const restored = await request(server)
      .get('/bookings/availability')
      .query({ serviceId, resourceId, date: thursday })
      .expect(200);
    expect(restored.body.closed).toBe(false);
    expect(restored.body.windows).toEqual([{ start: '09:00', end: '18:00' }]);
  });

  it('books no further than the horizon and never into the past', async () => {
    const tooFar = dayKeyInBangkok(61);
    await request(server)
      .get('/bookings/availability')
      .query({ serviceId, resourceId, date: tooFar })
      .expect(400);
    await request(server)
      .post('/bookings')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ serviceId, resourceId, startAt: `${tooFar}T03:00:00.000Z` })
      .expect(400);

    const yesterday = dayKeyInBangkok(-1);
    await request(server)
      .get('/bookings/availability')
      .query({ serviceId, resourceId, date: yesterday })
      .expect(400);
  });

  it('marks a booking completed and frees the slot', async () => {
    const date = dayKeyInBangkok(5);
    const availability = await request(server)
      .get('/bookings/availability')
      .query({ serviceId, resourceId, date })
      .expect(200);
    const startAt: string = availability.body.slots[0];

    const created = await request(server)
      .post('/bookings')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ serviceId, resourceId, startAt })
      .expect(201);

    // Reminders are queued with the booking and show up for the admin.
    const reminders = await request(server)
      .get('/admin/reminders')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const mine = reminders.body.filter(
      (reminder: { bookingId: number }) =>
        reminder.bookingId === created.body.id,
    );
    expect(
      mine.map((reminder: { type: string }) => reminder.type).sort(),
    ).toEqual(['reminder_24h', 'reminder_2h']);
    expect(mine[0].customer.email).toBe('customer@example.com');

    await request(server)
      .patch(`/admin/bookings/${created.body.id}`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ status: 'completed' })
      .expect(403);

    await request(server)
      .patch(`/admin/bookings/${created.body.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'cancelled' })
      .expect(400);

    const completed = await request(server)
      .patch(`/admin/bookings/${created.body.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'completed' })
      .expect(200);
    expect(completed.body.status).toBe('completed');

    await request(server)
      .patch(`/admin/bookings/${created.body.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'no_show' })
      .expect(409);

    const freed = await request(server)
      .get('/bookings/availability')
      .query({ serviceId, resourceId, date })
      .expect(200);
    expect(freed.body.slots).toContain(startAt);
  });

  it('refuses a late cancellation but lets an admin cancel', async () => {
    const date = dayKeyInBangkok(6);
    const availability = await request(server)
      .get('/bookings/availability')
      .query({ serviceId, resourceId, date })
      .expect(200);
    const created = await request(server)
      .post('/bookings')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        serviceId,
        resourceId,
        startAt: availability.body.slots[0],
      })
      .expect(201);

    // Move the appointment to one hour from now: inside the 2-hour cutoff.
    const { getDrizzleToken } = await import('@nestjs/drizzle');
    const { eq } = await import('drizzle-orm');
    const { bookings } = await import('../src/db/schema.js');
    const db =
      app.get<import('../src/db/database.module.js').Database>(
        getDrizzleToken(),
      );
    const soon = new Date(Date.now() + 3_600_000);
    await db
      .update(bookings)
      .set({ startAt: soon, endAt: new Date(soon.getTime() + 30 * 60_000) })
      .where(eq(bookings.id, created.body.id));

    await request(server)
      .delete(`/bookings/${created.body.id}`)
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(409);

    await request(server)
      .delete(`/bookings/${created.body.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(204);
  });

  it('rotates refresh tokens, refuses reuse, and revokes on sign-out', async () => {
    const first = await request(server)
      .post('/auth/refresh')
      .send({ refreshToken: customerRefreshToken })
      .expect(200);
    expect(first.body.refreshToken).toBeTruthy();
    expect(first.body.refreshToken).not.toBe(customerRefreshToken);
    expect(first.body.accessToken).toBeTruthy();

    // The rotated token works exactly once.
    const second = await request(server)
      .post('/auth/refresh')
      .send({ refreshToken: first.body.refreshToken })
      .expect(200);
    expect(second.body.refreshToken).not.toBe(first.body.refreshToken);

    // Presenting the spent token again revokes the whole family.
    await request(server)
      .post('/auth/refresh')
      .send({ refreshToken: customerRefreshToken })
      .expect(401);

    await request(server)
      .post('/auth/refresh')
      .send({ refreshToken: second.body.refreshToken })
      .expect(401);

    // A fresh sign-in starts a new family; signing out ends it.
    const signIn = await request(server)
      .post('/auth/sign-in')
      .send({ email: 'customer@example.com', password: 'customer12345' })
      .expect(200);
    await request(server)
      .post('/auth/sign-out')
      .send({ refreshToken: signIn.body.refreshToken })
      .expect(204);
    await request(server)
      .post('/auth/refresh')
      .send({ refreshToken: signIn.body.refreshToken })
      .expect(401);
  });

  it('requires credentials on private routes', async () => {
    await request(server).get('/bookings').expect(401);
    await request(server).get('/auth/me').expect(401);
  });

  it('sends security headers and rejects an oversized body', async () => {
    const response = await request(server).get('/auth/me').expect(401);

    expect(response.headers['content-security-policy']).toContain(
      "default-src 'self'",
    );
    expect(response.headers['x-frame-options']).toBe('DENY');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['referrer-policy']).toBe('no-referrer');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['x-powered-by']).toBeUndefined();

    await request(server)
      .post('/auth/sign-in')
      .set('Content-Type', 'application/json')
      .send(
        JSON.stringify({ email: 'a@b.co', password: 'x'.repeat(100_000) }),
      )
      .expect(413);
  });

  it('keeps an admin-only audit trail in SQL', async () => {
    await request(server).get('/admin/audit-logs').expect(401);
    await request(server)
      .get('/admin/audit-logs')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(403);

    const page = await request(server)
      .get('/admin/audit-logs')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(page.body.total).toBeGreaterThan(0);
    expect(page.body.items.length).toBeLessThanOrEqual(page.body.limit);

    const actions = new Set(
      page.body.items.map((item: { action: string }) => item.action),
    );
    expect(actions.has('service.create')).toBe(true);
    expect(actions.has('auth.sign_in')).toBe(true);
    expect(actions.has('booking.create')).toBe(true);

    const first = page.body.items[0];
    expect(
      page.body.items.some(
        (item: { actor: { email: string | null } }) => item.actor.email,
      ),
    ).toBe(true);
    expect(typeof first.summary).toBe('string');
    expect(new Date(first.createdAt).getTime()).not.toBeNaN();

    const filtered = await request(server)
      .get('/admin/audit-logs')
      .query({ action: 'service.create', limit: 5 })
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(filtered.body.items.length).toBeGreaterThan(0);
    expect(
      filtered.body.items.every(
        (item: { action: string }) => item.action === 'service.create',
      ),
    ).toBe(true);

    // The search runs through SQLite's instr() on lower-cased columns, so the
    // text is matched literally: no LIKE wildcards, no injection.
    const searched = await request(server)
      .get('/admin/audit-logs')
      .query({ q: 'haircut' })
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(searched.body.items.length).toBeGreaterThan(0);
    expect(
      searched.body.items.every((item: { summary: string }) =>
        item.summary.toLowerCase().includes('haircut'),
      ),
    ).toBe(true);

    const wildcard = await request(server)
      .get('/admin/audit-logs')
      .query({ q: '%' })
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(wildcard.body.items).toHaveLength(0);

    await request(server)
      .get('/admin/audit-logs')
      .query({ limit: 0 })
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(400);

    const stats = await request(server)
      .get('/admin/audit-logs/stats')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(stats.body.total).toBeGreaterThan(0);
    expect(stats.body.byAction.length).toBeGreaterThan(0);
  });

  it('builds each customer history from bookings and audit rows', async () => {
    await request(server).get('/admin/customers').expect(401);
    await request(server)
      .get('/admin/customers')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(403);

    const list = await request(server)
      .get('/admin/customers')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(list.body.total).toBeGreaterThanOrEqual(1);

    const customer = list.body.items.find(
      (item: { email: string }) => item.email === 'customer@example.com',
    );
    expect(customer).toBeTruthy();
    expect(customer.passwordHash).toBeUndefined();
    expect(customer.stats.total).toBeGreaterThan(0);
    expect(customer.stats.completed).toBeGreaterThan(0);
    expect(customer.stats.spendCents).toBeGreaterThan(0);

    const searched = await request(server)
      .get('/admin/customers')
      .query({ q: 'customer@example.com' })
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(searched.body.items).toHaveLength(1);

    // Search is literal, so LIKE wildcards match nothing.
    const wildcard = await request(server)
      .get('/admin/customers')
      .query({ q: '%' })
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(wildcard.body.items).toHaveLength(0);

    const detail = await request(server)
      .get(`/admin/customers/${customer.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(detail.body.customer.email).toBe('customer@example.com');
    expect(detail.body.bookings.length).toBeGreaterThan(0);
    expect(detail.body.bookings[0].service.name).toBeTruthy();
    expect(
      detail.body.bookings.some(
        (item: { status: string }) => item.status === 'completed',
      ),
    ).toBe(true);

    const actions = detail.body.activity.map(
      (item: { action: string }) => item.action,
    );
    expect(actions).toContain('booking.create');
    expect(actions).toContain('auth.sign_in');
    expect(
      detail.body.activity.every(
        (item: { actor: { id: number } }) => item.actor.id === customer.id,
      ),
    ).toBe(true);

    // Only customers have a profile: unknown ids and the admin return 404.
    await request(server)
      .get('/admin/customers/999999')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404);
    await request(server)
      .get('/admin/customers/1')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404);
    await request(server)
      .get('/admin/customers')
      .query({ limit: 0 })
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(400);
  });

  it('changes the password and revokes every other session', async () => {
    const otherDevice = await request(server)
      .post('/auth/sign-in')
      .send({ email: 'customer@example.com', password: 'customer12345' })
      .expect(200);

    await request(server)
      .patch('/auth/password')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ currentPassword: 'wrong-password', newPassword: 'customer67890' })
      .expect(401);

    await request(server)
      .patch('/auth/password')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ currentPassword: 'customer12345', newPassword: 'short' })
      .expect(400);

    const changed = await request(server)
      .patch('/auth/password')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ currentPassword: 'customer12345', newPassword: 'customer67890' })
      .expect(200);
    expect(changed.body.accessToken).toBeTruthy();
    expect(changed.body.refreshToken).toBeTruthy();

    // Every refresh token issued before the change is dead.
    await request(server)
      .post('/auth/refresh')
      .send({ refreshToken: otherDevice.body.refreshToken })
      .expect(401);

    await request(server)
      .post('/auth/sign-in')
      .send({ email: 'customer@example.com', password: 'customer12345' })
      .expect(401);

    const fresh = await request(server)
      .post('/auth/sign-in')
      .send({ email: 'customer@example.com', password: 'customer67890' })
      .expect(200);

    // Signing out of every device ends that new session too.
    await request(server)
      .post('/auth/sign-out-all')
      .set('Authorization', `Bearer ${fresh.body.accessToken}`)
      .expect(204);
    await request(server)
      .post('/auth/refresh')
      .send({ refreshToken: fresh.body.refreshToken })
      .expect(401);
  });
});
