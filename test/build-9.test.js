import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { runInNewContext } from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createDatabase } from '../src/db/connection.js';
import { createApp } from '../src/http/app.js';
import { applySecurityHeaders } from '../src/http/securityHeaders.js';
import { createRateLimiter } from '../src/lib/rateLimit.js';
import { signToken } from '../src/lib/token.js';
import { signTicketToken, verifyTicketToken } from '../src/lib/ticketToken.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createServices } from '../src/services/index.js';

const JWT_SECRET = 'build-nine-login-secret-that-is-long-enough';
const TICKET_SECRET = 'build-nine-different-ticket-secret-key';
const START = Date.parse('2027-01-01T12:00:00.000Z');

function apiRequest(server, method, pathname, body, token, additionalHeaders = {}) {
  return new Promise((resolve, reject) => {
    const headers = { ...additionalHeaders };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (token) headers.authorization = `Bearer ${token}`;
    const clientRequest = request({
      port: server.address().port,
      method,
      path: pathname,
      headers
    }, (response) => {
      let data = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { data += chunk; });
      response.on('end', () => resolve({
        status: response.statusCode,
        headers: response.headers,
        body: data ? JSON.parse(data) : null
      }));
    });
    clientRequest.on('error', reject);
    clientRequest.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

async function createFixture({ eventOffsetMs = 10 * 24 * 60 * 60 * 1000, rateLimits } = {}) {
  const database = createDatabase(':memory:');
  const repository = createSqliteRepository(database);
  const services = createServices(repository, {
    clock: { now: () => START },
    ticketTokenSecret: TICKET_SECRET
  });
  const attendee = await repository.createUser({
    email: 'attendee@example.test', name: 'Attendee', passwordHash: 'unused', role: 'attendee'
  });
  const staff = await repository.createUser({
    email: 'staff@example.test', name: 'Staff', passwordHash: 'unused', role: 'staff'
  });
  const event = await services.events.create({
    title: 'Check-in event',
    city: 'Lagos',
    venue: 'Test Hall',
    date: new Date(START + eventOffsetMs).toISOString()
  });
  const tier = await services.events.addTier(event.id, {
    name: 'General',
    priceCents: 5000,
    capacity: 2
  });
  await services.events.publish(event.id);
  const booking = await services.bookings.book({
    eventId: event.id,
    tierId: tier.id,
    userId: attendee.id,
    quantity: 1
  });
  await services.bookings.pay(booking.reference, attendee.id);

  const server = createServer(createApp({
    repository,
    services,
    tokenSecret: JWT_SECRET,
    ticketTokenSecret: TICKET_SECRET,
    rateLimits
  }));
  await new Promise((resolve) => server.listen(0, resolve));
  const staffToken = signToken({ sub: staff.id, role: staff.role }, { secret: JWT_SECRET });
  const attendeeToken = signToken({ sub: attendee.id, role: attendee.role }, { secret: JWT_SECRET });
  const listed = await services.bookings.listForUser(attendee.id);

  return {
    attendee,
    attendeeToken,
    booking,
    database,
    event,
    repository,
    server,
    services,
    staffToken,
    ticketCode: listed[0].ticketCode,
    tier
  };
}

async function closeFixture(fixture) {
  await new Promise((resolve, reject) => fixture.server.close((error) => error ? reject(error) : resolve()));
  fixture.database.close();
}

test('ticket tokens contain only the booking reference and issued-at time', () => {
  const token = signTicketToken('BK-ABCD-EFGH', { secret: TICKET_SECRET, now: START });
  const payload = JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString('utf8'));
  assert.deepEqual(payload, { bookingReference: 'BK-ABCD-EFGH', issuedAt: Math.floor(START / 1000) });
  assert.deepEqual(verifyTicketToken(token, { secret: TICKET_SECRET, now: START }), payload);
  assert.throws(() => verifyTicketToken(token, { secret: JWT_SECRET, now: START }), { code: 'INVALID' });

  const [payloadPart, signaturePart] = token.split('.');
  const changedSignature = `${signaturePart[0] === 'A' ? 'B' : 'A'}${signaturePart.slice(1)}`;
  assert.throws(() => verifyTicketToken(`${payloadPart}.${changedSignature}`, {
    secret: TICKET_SECRET,
    now: START
  }), { code: 'INVALID' });
});

test('vendored QR encoder renders the signed ticket payload', () => {
  const qrContext = {};
  const encoder = readFileSync(new URL('../public/js/qr.js', import.meta.url), 'utf8');
  runInNewContext(encoder, qrContext, { timeout: 1000 });

  const code = signTicketToken('BK-ABCD-EFGH', { secret: TICKET_SECRET, now: START });
  const qr = qrContext.qrcode(0, 'M');
  qr.addData(code);
  qr.make();

  assert.ok(qr.getModuleCount() >= 21);
  assert.equal(typeof qr.isDark(0, 0), 'boolean');
});

test('staff check-in admits a paid ticket once and reports the first use time on duplicates', async () => {
  const fixture = await createFixture();
  try {
    const accepted = await apiRequest(fixture.server, 'POST', '/api/checkin', {
      eventId: fixture.event.id,
      code: fixture.ticketCode
    }, fixture.staffToken);
    assert.equal(accepted.status, 200);
    assert.equal(accepted.body.bookingReference, fixture.booking.reference);
    assert.equal(accepted.body.status, 'CHECKED_IN');
    assert.equal(accepted.body.checkedInAt, new Date(START).toISOString());

    const duplicate = await apiRequest(fixture.server, 'POST', '/api/checkin', {
      eventId: fixture.event.id,
      code: fixture.ticketCode
    }, fixture.staffToken);
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.body.error.code, 'DUPLICATE_CHECKIN');
    assert.match(duplicate.body.error.message, new RegExp(accepted.body.checkedInAt));
  } finally {
    await closeFixture(fixture);
  }
});

test('forged ticket codes and codes for another event are invalid', async () => {
  const fixture = await createFixture();
  try {
    for (const code of ['not-a-ticket', fixture.ticketCode]) {
      const response = await apiRequest(fixture.server, 'POST', '/api/checkin', {
        eventId: code === fixture.ticketCode ? 'different-event' : fixture.event.id,
        code
      }, fixture.staffToken);
      assert.equal(response.status, 400);
      assert.equal(response.body.error.code, 'INVALID');
    }
  } finally {
    await closeFixture(fixture);
  }
});

test('cancelled ticket codes are rejected and attendees cannot check in tickets', async () => {
  const fixture = await createFixture({ eventOffsetMs: 24 * 60 * 60 * 1000 });
  try {
    await fixture.services.bookings.cancel(fixture.booking.reference, fixture.attendee.id);
    const cancelled = await apiRequest(fixture.server, 'POST', '/api/checkin', {
      eventId: fixture.event.id,
      code: fixture.ticketCode
    }, fixture.staffToken);
    assert.equal(cancelled.status, 400);
    assert.equal(cancelled.body.error.code, 'INVALID');

    const wrongRole = await apiRequest(fixture.server, 'POST', '/api/checkin', {
      eventId: fixture.event.id,
      code: fixture.ticketCode
    }, fixture.attendeeToken);
    assert.equal(wrongRole.status, 403);
    assert.equal(wrongRole.body.error.code, 'FORBIDDEN');
  } finally {
    await closeFixture(fixture);
  }
});

test('simultaneous staff scans admit exactly one request', async () => {
  const fixture = await createFixture();
  try {
    const results = await Promise.all([1, 2].map(() => apiRequest(
      fixture.server,
      'POST',
      '/api/checkin',
      { eventId: fixture.event.id, code: fixture.ticketCode },
      fixture.staffToken
    )));
    assert.deepEqual(results.map(({ status }) => status).sort(), [200, 409]);
    assert.equal(results.filter(({ body }) => body.status === 'CHECKED_IN').length, 1);
    assert.equal(results.filter(({ body }) => body.error?.code === 'DUPLICATE_CHECKIN').length, 1);
  } finally {
    await closeFixture(fixture);
  }
});

test('rate limiters enforce per-key windows and reset after expiry', () => {
  let now = START;
  const limiter = createRateLimiter({ limit: 2, windowMs: 1000, now: () => now });
  assert.equal(limiter.consume('192.0.2.1'), true);
  assert.equal(limiter.consume('192.0.2.1'), true);
  assert.equal(limiter.consume('192.0.2.1'), false);
  assert.equal(limiter.consume('192.0.2.2'), true);
  now += 1000;
  assert.equal(limiter.consume('192.0.2.1'), true);
});

test('login and check-in attempts are rate-limited per remote IP', async () => {
  const server = createServer(createApp({
    tokenSecret: JWT_SECRET,
    ticketTokenSecret: TICKET_SECRET,
    rateLimits: {
      login: { limit: 1, windowMs: 60_000 },
      checkin: { limit: 1, windowMs: 60_000 }
    }
  }));
  await new Promise((resolve) => server.listen(0, resolve));
  try {
    const login = (forwardedFor) => apiRequest(server, 'POST', '/api/auth/login', {
      email: 'unknown@example.test', password: 'incorrect-password'
    }, undefined, { 'x-forwarded-for': forwardedFor });
    assert.equal((await login('192.0.2.1')).status, 401);
    assert.equal((await login('192.0.2.2')).status, 429);

    const checkin = (forwardedFor) => apiRequest(server, 'POST', '/api/checkin', {
      eventId: 'event-1', code: 'invalid'
    }, undefined, { 'x-forwarded-for': forwardedFor });
    assert.equal((await checkin('192.0.2.1')).status, 401);
    assert.equal((await checkin('192.0.2.2')).status, 429);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test('responses include security headers and the CSP blocks inline scripts', async () => {
  const fixture = await createFixture();
  try {
    const response = await apiRequest(fixture.server, 'GET', '/health');
    assert.equal(response.headers['x-content-type-options'], 'nosniff');
    assert.equal(response.headers['referrer-policy'], 'strict-origin-when-cross-origin');
    assert.match(response.headers['content-security-policy'], /script-src 'self'/);
    assert.doesNotMatch(response.headers['content-security-policy'], /script-src[^;]*unsafe-inline/);
    assert.equal(typeof applySecurityHeaders, 'function');
  } finally {
    await closeFixture(fixture);
  }
});

test('Build 9 booking database migration adds the checked-in status and timestamp', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'ticketing-build-9-'));
  const filename = path.join(directory, 'legacy.sqlite');
  const legacy = new DatabaseSync(filename);
  legacy.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE events (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, city TEXT NOT NULL, venue TEXT NOT NULL,
      date TEXT NOT NULL, status TEXT NOT NULL
    );
    CREATE TABLE ticket_tiers (
      id TEXT PRIMARY KEY, event_id TEXT NOT NULL REFERENCES events(id), name TEXT NOT NULL,
      price_cents INTEGER NOT NULL, capacity INTEGER NOT NULL, sold INTEGER NOT NULL
    );
    CREATE TABLE bookings (
      id TEXT PRIMARY KEY, reference TEXT NOT NULL UNIQUE,
      event_id TEXT NOT NULL REFERENCES events(id), tier_id TEXT NOT NULL REFERENCES ticket_tiers(id),
      user_id TEXT NOT NULL REFERENCES users(id), quantity INTEGER NOT NULL, total_cents INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('PENDING', 'PAID', 'CANCELLED', 'REFUNDED')),
      created_at TEXT NOT NULL, expires_at TEXT, paid_at TEXT, cancelled_at TEXT, expired_at TEXT,
      refund_cents INTEGER NOT NULL DEFAULT 0, refunded_at TEXT
    );
    INSERT INTO users (id, name) VALUES ('user-1', 'Attendee');
    INSERT INTO events (id, title, city, venue, date, status)
      VALUES ('event-1', 'Event', 'Lagos', 'Hall', '2027-01-10', 'PUBLISHED');
    INSERT INTO ticket_tiers (id, event_id, name, price_cents, capacity, sold)
      VALUES ('tier-1', 'event-1', 'General', 100, 1, 1);
    INSERT INTO bookings (
      id, reference, event_id, tier_id, user_id, quantity, total_cents, status, created_at, paid_at
    ) VALUES (
      'booking-1', 'BK-ABCD-EFGH', 'event-1', 'tier-1', 'user-1', 1, 100, 'PAID',
      '2027-01-01T12:00:00.000Z', '2027-01-01T12:00:00.000Z'
    );
  `);
  legacy.close();

  const database = createDatabase(filename);
  try {
    const migrated = database.prepare('SELECT status, checked_in_at FROM bookings WHERE reference = ?')
      .get('BK-ABCD-EFGH');
    assert.equal(migrated.status, 'PAID');
    assert.equal(migrated.checked_in_at, null);
    assert.doesNotThrow(() => database.prepare(
      "UPDATE bookings SET status = 'CHECKED_IN', checked_in_at = ? WHERE reference = ?"
    ).run(new Date(START).toISOString(), 'BK-ABCD-EFGH'));
  } finally {
    database.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
