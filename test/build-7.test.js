import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createDatabase } from '../src/db/connection.js';
import { DomainError } from '../src/domain/errors.js';
import { createApp } from '../src/http/app.js';
import { hashPassword, verifyPassword } from '../src/lib/password.js';
import { signToken, verifyToken } from '../src/lib/token.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';

const TOKEN_SECRET = 'build-seven-tests-use-a-32-character-secret';

async function startServer(options = {}) {
  const server = createServer(createApp({ tokenSecret: TOKEN_SECRET, ...options }));
  await new Promise((resolve) => server.listen(0, resolve));
  return server;
}

async function stopServer(server) {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}

async function apiRequest(server, method, path, body, token, additionalHeaders = {}) {
  const address = server.address();
  return new Promise((resolve, reject) => {
    const headers = { ...additionalHeaders };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (token) headers.authorization = `Bearer ${token}`;
    const clientRequest = request({
      port: address.port,
      method,
      path,
      headers
    }, (response) => {
      let data = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { data += chunk; });
      response.on('end', () => resolve({
        status: response.statusCode,
        body: data ? JSON.parse(data) : null
      }));
    });
    clientRequest.on('error', reject);
    clientRequest.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

async function signup(server, email, role = 'attendee') {
  const result = await apiRequest(server, 'POST', '/api/auth/signup', {
    email,
    password: 'passphrase-123',
    role
  });
  assert.equal(result.status, 200);
  return result.body;
}

test('password hashes use per-password salts and verify without storing plaintext', async () => {
  const firstHash = await hashPassword('correct horse battery');
  const secondHash = await hashPassword('correct horse battery');
  assert.notEqual(firstHash, secondHash);
  assert.equal(await verifyPassword('correct horse battery', firstHash), true);
  assert.equal(await verifyPassword('wrong password', firstHash), false);
  assert.equal(await verifyPassword('correct horse battery', 'not-a-scrypt-hash'), false);
  assert.equal(firstHash.includes('correct horse battery'), false);
});

test('HS256 tokens validate claims, reject other algorithms and expire', () => {
  const valid = signToken({ sub: 'user-1', role: 'attendee' }, {
    secret: TOKEN_SECRET,
    now: 1_000_000,
    expiresInSeconds: 30
  });
  assert.equal(verifyToken(valid, { secret: TOKEN_SECRET, now: 1_001_000 }).sub, 'user-1');
  assert.throws(() => verifyToken(valid, { secret: TOKEN_SECRET }), (error) => (
    error instanceof DomainError && error.code === 'UNAUTHENTICATED'
  ));

  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({
    sub: 'user-1',
    role: 'attendee',
    iat: 1000,
    exp: 1030
  })).toString('base64url');
  const input = `${header}.${payload}`;
  const signature = createHmac('sha256', TOKEN_SECRET).update(input).digest('base64url');
  assert.throws(() => verifyToken(`${input}.${signature}`, { secret: TOKEN_SECRET, now: 1_001_000 }), (error) => (
    error instanceof DomainError && error.code === 'UNAUTHENTICATED'
  ));
});

test('signup and login return signed sessions and use one credential error for failures', async () => {
  const server = await startServer();
  try {
    const created = await apiRequest(server, 'POST', '/api/auth/signup', {
      email: ' Person@Example.test ',
      password: 'private-pass-123'
    });
    assert.equal(created.status, 200);
    assert.equal(created.body.user.email, 'person@example.test');
    assert.equal(created.body.user.role, 'attendee');
    assert.equal(created.body.password, undefined);
    assert.equal(created.body.user.password, undefined);
    assert.equal(created.body.user.passwordHash, undefined);

    const shortPassword = await apiRequest(server, 'POST', '/api/auth/signup', {
      email: 'short@example.test',
      password: 'short'
    });
    assert.equal(shortPassword.status, 400);
    assert.equal(shortPassword.body.error.code, 'VALIDATION');
    const unsupportedRole = await apiRequest(server, 'POST', '/api/auth/signup', {
      email: 'role@example.test',
      password: 'private-pass-123',
      role: 'administrator'
    });
    assert.equal(unsupportedRole.status, 400);
    assert.equal(unsupportedRole.body.error.code, 'VALIDATION');

    const duplicate = await apiRequest(server, 'POST', '/api/auth/signup', {
      email: 'person@example.test',
      password: 'private-pass-123'
    });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.body.error.code, 'EMAIL_TAKEN');

    const loggedIn = await apiRequest(server, 'POST', '/api/auth/login', {
      email: 'PERSON@example.test',
      password: 'private-pass-123'
    });
    assert.equal(loggedIn.status, 200);
    assert.equal(loggedIn.body.user.id, created.body.user.id);

    const wrongPassword = await apiRequest(server, 'POST', '/api/auth/login', {
      email: 'person@example.test',
      password: 'incorrect-pass'
    });
    const unknownEmail = await apiRequest(server, 'POST', '/api/auth/login', {
      email: 'unknown@example.test',
      password: 'incorrect-pass'
    });
    assert.equal(wrongPassword.status, 401);
    assert.deepEqual(wrongPassword.body.error, unknownEmail.body.error);

    const me = await apiRequest(server, 'GET', '/api/auth/me', undefined, loggedIn.body.token);
    assert.deepEqual(me.body, created.body.user);
    const noToken = await apiRequest(server, 'GET', '/api/auth/me');
    assert.equal(noToken.status, 401);
    assert.equal(noToken.body.error.code, 'UNAUTHENTICATED');
  } finally {
    await stopServer(server);
  }
});

test('protected routes reject edited and expired bearer tokens', async () => {
  const server = await startServer();
  try {
    const modified = await apiRequest(server, 'GET', '/api/bookings', undefined, 'not.a.valid-token');
    assert.equal(modified.status, 401);
    assert.equal(modified.body.error.code, 'UNAUTHENTICATED');

    const expired = signToken({ sub: 'old-user', role: 'attendee' }, {
      secret: TOKEN_SECRET,
      now: Date.now() - 120_000,
      expiresInSeconds: 60
    });
    const response = await apiRequest(server, 'GET', '/api/bookings', undefined, expired);
    assert.equal(response.status, 401);
    assert.equal(response.body.error.code, 'UNAUTHENTICATED');
  } finally {
    await stopServer(server);
  }
});

test('roles and ownership are enforced for event management and attendee bookings', async () => {
  const server = await startServer();
  try {
    const organizerA = await signup(server, 'organizer-a@example.test', 'organizer');
    const organizerB = await signup(server, 'organizer-b@example.test', 'organizer');
    const attendeeA = await signup(server, 'attendee-a@example.test');
    const attendeeB = await signup(server, 'attendee-b@example.test');

    const roleDenied = await apiRequest(server, 'POST', '/api/events', {
      title: 'Forbidden event', city: 'Lagos', venue: 'Hall', date: '2027-01-10'
    }, attendeeA.token);
    assert.equal(roleDenied.status, 403);
    assert.equal(roleDenied.body.error.code, 'FORBIDDEN');

    const event = await apiRequest(server, 'POST', '/api/events', {
      title: 'Owner event', city: 'Lagos', venue: 'Hall', date: '2027-01-10'
    }, organizerA.token);
    assert.equal(event.status, 200);

    const otherOrganizerEdit = await apiRequest(server, 'POST', `/api/events/${event.body.id}/tiers`, {
      name: 'General', priceCents: 50000, capacity: 20
    }, organizerB.token);
    assert.equal(otherOrganizerEdit.status, 403);

    const tier = await apiRequest(server, 'POST', `/api/events/${event.body.id}/tiers`, {
      name: 'General', priceCents: 50000, capacity: 20
    }, organizerA.token);
    assert.equal(tier.status, 200);
    await apiRequest(server, 'POST', `/api/events/${event.body.id}/publish`, undefined, organizerA.token);

    const booking = await apiRequest(server, 'POST', '/api/bookings', {
      eventId: event.body.id, tierId: tier.body.id, quantity: 1
    }, attendeeA.token);
    assert.equal(booking.status, 200);

    const ownBookings = await apiRequest(server, 'GET', '/api/bookings', undefined, attendeeA.token);
    assert.equal(ownBookings.body.length, 1);
    const otherBookings = await apiRequest(server, 'GET', '/api/bookings', undefined, attendeeB.token);
    assert.deepEqual(otherBookings.body, []);

    const privateBooking = await apiRequest(
      server, 'GET', `/api/bookings/${booking.body.reference}`, undefined, attendeeB.token
    );
    assert.equal(privateBooking.status, 404);
    assert.equal(privateBooking.body.error.code, 'NOT_FOUND');
    const otherCancel = await apiRequest(
      server, 'POST', `/api/bookings/${booking.body.reference}/cancel`, undefined, attendeeB.token
    );
    assert.equal(otherCancel.status, 404);
    assert.equal(otherCancel.body.error.code, 'NOT_FOUND');

    const spoofedIdentity = await apiRequest(
      server, 'GET', '/api/bookings', undefined, undefined, { 'x-user-id': attendeeA.user.id }
    );
    assert.equal(spoofedIdentity.status, 401);
  } finally {
    await stopServer(server);
  }
});

test('SQLite stores password hashes and event ownership, not plaintext passwords', async () => {
  const database = createDatabase(':memory:');
  const server = await startServer({ repository: createSqliteRepository(database) });
  try {
    const organizer = await signup(server, 'persistent@example.test', 'organizer');
    const row = database.prepare('SELECT email, password_hash, role FROM users WHERE id = ?')
      .get(organizer.user.id);
    assert.equal(row.email, 'persistent@example.test');
    assert.match(row.password_hash, /^scrypt\$/);
    assert.equal(row.password_hash.includes('passphrase-123'), false);
    assert.equal(row.role, 'organizer');

    const duplicateSignups = await Promise.all([
      apiRequest(server, 'POST', '/api/auth/signup', {
        email: 'racing@example.test',
        password: 'passphrase-123'
      }),
      apiRequest(server, 'POST', '/api/auth/signup', {
        email: 'racing@example.test',
        password: 'passphrase-123'
      })
    ]);
    assert.deepEqual(duplicateSignups.map((result) => result.status).sort(), [200, 409]);

    const event = await apiRequest(server, 'POST', '/api/events', {
      title: 'Persistent event', city: 'Abuja', venue: 'Room', date: '2027-02-01'
    }, organizer.token);
    const savedOwner = database.prepare('SELECT organizer_id FROM events WHERE id = ?').get(event.body.id);
    assert.equal(savedOwner.organizer_id, organizer.user.id);
  } finally {
    await stopServer(server);
    database.close();
  }
});

test('database startup migrates the existing Build 5 account and event tables', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'ticketing-build-7-'));
  const filename = path.join(directory, 'legacy.sqlite');
  const legacy = new DatabaseSync(filename);
  legacy.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE events (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      city TEXT NOT NULL,
      venue TEXT NOT NULL,
      date TEXT NOT NULL,
      status TEXT NOT NULL
    );
    INSERT INTO users (id, name) VALUES ('old-user', 'Legacy User');
    INSERT INTO events (id, title, city, venue, date, status)
      VALUES ('old-event', 'Legacy Event', 'Lagos', 'Hall', '2027-01-01', 'DRAFT');
  `);
  legacy.close();

  const migrated = createDatabase(filename);
  try {
    const user = migrated.prepare('SELECT email, password_hash, role FROM users WHERE id = ?').get('old-user');
    const event = migrated.prepare('SELECT organizer_id FROM events WHERE id = ?').get('old-event');
    assert.equal(user.email, null);
    assert.equal(user.password_hash, null);
    assert.equal(user.role, 'attendee');
    assert.equal(event.organizer_id, null);
  } finally {
    migrated.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
