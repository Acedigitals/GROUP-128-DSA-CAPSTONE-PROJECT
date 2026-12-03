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
      response.on('end', () => resolve({
        status: response.statusCode,
        body: data ? JSON.parse(data) : null
      }));
    });
    clientRequest.on('error', reject);
    clientRequest.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

async function organizerToken(server) {
  const result = await apiRequest(server, 'POST', '/api/auth/signup', {
    email: 'event-owner@example.test',
    password: 'password-for-owner',
    role: 'organizer'
  });
  assert.equal(result.status, 200);
  return result.body.token;
}

test('API can view and unpublish an event', async () => {
  const server = await startServer();
  try {
    const token = await organizerToken(server);
    const created = await apiRequest(server, 'POST', '/api/events', {
      title: 'API Event',
      city: 'Lagos',
      venue: 'Hall',
      date: '2026-12-05'
    }, token);
    const eventId = created.body.id;
    await apiRequest(server, 'POST', `/api/events/${eventId}/tiers`, {
      name: 'General',
      priceCents: 500,
      capacity: 10
    }, token);

    const viewed = await apiRequest(server, 'GET', `/api/events/${eventId}`);
    assert.equal(viewed.status, 200);
    assert.equal(viewed.body.status, 'DRAFT');

    const published = await apiRequest(server, 'POST', `/api/events/${eventId}/publish`, undefined, token);
    assert.equal(published.body.status, 'PUBLISHED');

    const unpublished = await apiRequest(server, 'POST', `/api/events/${eventId}/unpublish`, undefined, token);
    assert.equal(unpublished.status, 200);
    assert.equal(unpublished.body.status, 'DRAFT');

    const visibleEvents = await apiRequest(server, 'GET', '/api/events');
    assert.deepEqual(visibleEvents.body, []);
  } finally {
    await stopServer(server);
  }
});
