import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import test from 'node:test';
import { createApp } from '../src/http/app.js';

const TOKEN_SECRET = 'build-seven-tests-use-a-32-character-secret';

async function startServer() {
  const server = createServer(createApp({ tokenSecret: TOKEN_SECRET }));
  await new Promise((resolve) => server.listen(0, resolve));
  return server;
}

async function stopServer(server) {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}

async function apiRequest(server, method, path, body, token) {
  const address = server.address();
  return new Promise((resolve, reject) => {
    const headers = {};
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
      response.on('end', () => resolve({ status: response.statusCode, body: data ? JSON.parse(data) : null }));
    });
    clientRequest.on('error', reject);
    clientRequest.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

async function signup(server, email, role) {
  const response = await apiRequest(server, 'POST', '/api/auth/signup', {
    email,
    password: 'passphrase-123',
    role
  });
  assert.equal(response.status, 200);
  return response.body;
}

test('Build 4 API supports create, publish, search, book, decline, pay and ownership', async () => {
  const server = await startServer();
  try {
    const organizer = await signup(server, 'organizer@example.test', 'organizer');
    const attendee = await signup(server, 'attendee@example.test', 'attendee');
    const otherAttendee = await signup(server, 'other@example.test', 'attendee');
    const created = await apiRequest(server, 'POST', '/api/events', {
      title: 'API Meetup', city: 'Lagos', venue: 'Hall', date: '2026-12-05T17:00:00Z'
    }, organizer.token);
    assert.equal(created.status, 200);
    const eventId = created.body.id;

    const tier = await apiRequest(server, 'POST', `/api/events/${eventId}/tiers`, {
      name: 'General', priceCents: 500, capacity: 3
    }, organizer.token);
    assert.equal(tier.status, 200);
    const published = await apiRequest(server, 'POST', `/api/events/${eventId}/publish`, undefined, organizer.token);
    assert.equal(published.body.status, 'PUBLISHED');

    const search = await apiRequest(server, 'GET', '/api/events?q=meetup&city=lagos&sortBy=price');
    assert.equal(search.status, 200);
    assert.equal(search.body.length, 1);

    const booking = await apiRequest(server, 'POST', '/api/bookings', {
      eventId, tierId: tier.body.id, quantity: 2
    }, attendee.token);
    assert.equal(booking.status, 200);
    assert.equal(booking.body.status, 'PENDING');

    const declined = await apiRequest(server, 'POST', `/api/bookings/${booking.body.reference}/pay`, {
      decline: true
    }, attendee.token);
    assert.equal(declined.status, 409);
    assert.equal(declined.body.error.code, 'PAYMENT_DECLINED');

    const forbidden = await apiRequest(server, 'POST', `/api/bookings/${booking.body.reference}/pay`, {
      decline: false
    }, otherAttendee.token);
    assert.equal(forbidden.status, 404);
    assert.equal(forbidden.body.error.code, 'NOT_FOUND');

    const paid = await apiRequest(server, 'POST', `/api/bookings/${booking.body.reference}/pay`, {
      decline: false
    }, attendee.token);
    assert.equal(paid.status, 200);
    assert.equal(paid.body.status, 'PAID');
  } finally {
    await stopServer(server);
  }
});

test('Build 4 API cancels an unpaid booking and preserves error shape', async () => {
  const server = await startServer();
  try {
    const organizer = await signup(server, 'cancel-organizer@example.test', 'organizer');
    const attendee = await signup(server, 'cancel-attendee@example.test', 'attendee');
    const event = await apiRequest(server, 'POST', '/api/events', {
      title: 'Cancel Meetup', city: 'Lagos', venue: 'Hall', date: '2026-12-05'
    }, organizer.token);
    const tier = await apiRequest(server, 'POST', `/api/events/${event.body.id}/tiers`, {
      name: 'General', priceCents: 100, capacity: 1
    }, organizer.token);
    await apiRequest(server, 'POST', `/api/events/${event.body.id}/publish`, undefined, organizer.token);
    const booking = await apiRequest(server, 'POST', '/api/bookings', {
      eventId: event.body.id, tierId: tier.body.id, quantity: 1
    }, attendee.token);
    const cancelled = await apiRequest(server, 'POST', `/api/bookings/${booking.body.reference}/cancel`, undefined, attendee.token);
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.status, 'CANCELLED');

    const payCancelled = await apiRequest(server, 'POST', `/api/bookings/${booking.body.reference}/pay`, {}, attendee.token);
    assert.equal(payCancelled.status, 409);
    assert.equal(payCancelled.body.error.code, 'INVALID_TRANSITION');
    assert.deepEqual(Object.keys(payCancelled.body), ['error']);
  } finally {
    await stopServer(server);
  }
});
