import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import test from 'node:test';
import { createDatabase } from '../src/db/connection.js';
import { DomainError } from '../src/domain/errors.js';
import { calculateRefund } from '../src/domain/refundPolicy.js';
import { signToken } from '../src/lib/token.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createServices } from '../src/services/index.js';

const START = Date.parse('2027-01-01T12:00:00.000Z');
const TOKEN_SECRET = 'build-eight-tests-use-a-32-character-secret';

function expectCode(action, code) {
  return assert.rejects(action, (error) => error instanceof DomainError && error.code === code);
}

for (const [label, createRepository] of [
  ['memory', () => ({ repository: createMemoryRepository(), close() {} })],
  ['SQLite', () => {
    const database = createDatabase(':memory:');
    return { repository: createSqliteRepository(database), close: () => database.close() };
  }]
]) {
  test(`Build 8 refund policy honors all boundaries (${label})`, () => {
    const amountCents = 101;
    const day = 24 * 60 * 60 * 1000;
    const refundAt = (offset) => calculateRefund({
      amountCents,
      startsAt: START + offset,
      now: START
    }).refundCents;
    assert.equal(refundAt(7 * day), 101);
    assert.equal(refundAt(6 * day + 23 * 60 * 60 * 1000), 50);
    assert.equal(refundAt(2 * day), 50);
    assert.equal(refundAt(1 * day + 23 * 60 * 60 * 1000), 0);
    assert.throws(() => calculateRefund({ amountCents, startsAt: START, now: START }), (error) => (
      error instanceof DomainError && error.code === 'EVENT_STARTED'
    ));
  });

  test(`Build 8 cancellation refunds and releases seats exactly once (${label})`, async () => {
    const context = createRepository();
    const now = { value: START };
    const refundCalls = [];
    const baseGateway = createMockPaymentGateway();
    const gateway = {
      charge: (...args) => baseGateway.charge(...args),
      refund: async (details) => {
        refundCalls.push(details);
        return baseGateway.refund(details);
      }
    };
    const services = createServices(context.repository, {
      clock: { now: () => now.value },
      paymentGateway: gateway
    });
    try {
      const attendee = await context.repository.createUser({
        email: `${label}-cancel@example.test`,
        name: 'Attendee',
        passwordHash: 'not-used-by-this-test',
        role: 'attendee'
      });
      const event = await services.events.create({
        title: 'Refund event', city: 'Lagos', venue: 'Hall',
        date: new Date(START + 10 * 24 * 60 * 60 * 1000).toISOString()
      });
      const tier = await services.events.addTier(event.id, {
        name: 'General', priceCents: 101, capacity: 2
      });
      await services.events.publish(event.id);
      const booking = await services.bookings.book({
        eventId: event.id, tierId: tier.id, userId: attendee.id, quantity: 1
      });
      await services.bookings.pay(booking.reference, attendee.id);

      const cancelled = await services.bookings.cancel(booking.reference, attendee.id);
      assert.equal(cancelled.status, 'REFUNDED');
      assert.equal(cancelled.refundCents, 101);
      assert.equal((await context.repository.getTier(event.id, tier.id)).sold, 0);
      await expectCode(services.bookings.cancel(booking.reference, attendee.id), 'INVALID_TRANSITION');
      assert.equal((await context.repository.getTier(event.id, tier.id)).sold, 0);
      assert.equal(refundCalls.length, 1);
    } finally {
      context.close();
    }
  });

  test(`Build 8 waitlist offers hold seats and keep FIFO order (${label})`, async () => {
    const context = createRepository();
    const now = { value: START };
    const services = createServices(context.repository, {
      clock: { now: () => now.value },
      offerDurationMs: 10_000
    });
    try {
      const attendees = [];
      for (let index = 0; index < 3; index += 1) {
        attendees.push(await context.repository.createUser({
          email: `${label}-wait-${index}@example.test`,
          name: `Attendee ${index}`,
          passwordHash: 'not-used-by-this-test',
          role: 'attendee'
        }));
      }
      const event = await services.events.create({
        title: 'Waitlist event', city: 'Lagos', venue: 'Hall',
        date: new Date(START + 10 * 24 * 60 * 60 * 1000).toISOString()
      });
      const tier = await services.events.addTier(event.id, {
        name: 'General', priceCents: 900, capacity: 1
      });
      await services.events.publish(event.id);

      await assert.rejects(
        services.waitlist.join({ eventId: event.id, tierId: tier.id, userId: attendees[0].id }),
        (error) => error.code === 'NOT_SOLD_OUT'
      );
      const original = await services.bookings.book({
        eventId: event.id, tierId: tier.id, userId: attendees[0].id, quantity: 1
      });
      for (const attendee of attendees) {
        await services.waitlist.join({ eventId: event.id, tierId: tier.id, userId: attendee.id });
      }
      await assert.rejects(
        services.waitlist.join({ eventId: event.id, tierId: tier.id, userId: attendees[0].id }),
        (error) => error.code === 'ALREADY_ON_WAITLIST'
      );
      await services.bookings.cancel(original.reference, attendees[0].id);

      const [firstOffers, secondOffers] = await Promise.all([
        services.waitlist.listForUser(attendees[0].id),
        services.waitlist.listForUser(attendees[1].id)
      ]);
      assert.equal(firstOffers[0].status, 'OFFERED');
      assert.equal(secondOffers.length, 0);
      assert.equal((await context.repository.getTier(event.id, tier.id)).available, 0);

      const accepted = await services.waitlist.accept(firstOffers[0].id, attendees[0].id);
      assert.equal(accepted.status, 'PENDING');
      assert.equal(accepted.quantity, 1);
      assert.equal((await context.repository.getTier(event.id, tier.id)).sold, 1);
    } finally {
      context.close();
    }
  });

  test(`Build 8 expired offers pass held seats to the next attendee (${label})`, async () => {
    const context = createRepository();
    const now = { value: START };
    const services = createServices(context.repository, {
      clock: { now: () => now.value },
      offerDurationMs: 10_000
    });
    try {
      const attendees = [];
      for (let index = 0; index < 3; index += 1) {
        attendees.push(await context.repository.createUser({
          email: `${label}-offer-${index}@example.test`,
          name: `Attendee ${index}`,
          passwordHash: 'not-used-by-this-test',
          role: 'attendee'
        }));
      }
      const event = await services.events.create({
        title: 'Offer expiry event', city: 'Lagos', venue: 'Hall',
        date: new Date(START + 10 * 24 * 60 * 60 * 1000).toISOString()
      });
      const tier = await services.events.addTier(event.id, {
        name: 'General', priceCents: 900, capacity: 1
      });
      await services.events.publish(event.id);
      const booking = await services.bookings.book({
        eventId: event.id, tierId: tier.id, userId: attendees[0].id, quantity: 1
      });
      for (const attendee of attendees) {
        await services.waitlist.join({ eventId: event.id, tierId: tier.id, userId: attendee.id });
      }
      await services.bookings.cancel(booking.reference, attendees[0].id);
      const firstOffer = (await services.waitlist.listForUser(attendees[0].id))[0];
      now.value += 10_000;

      const result = await services.maintenance.run();
      assert.equal(result.expiredOffers.length, 1);
      await expectCode(services.waitlist.accept(firstOffer.id, attendees[0].id), 'OFFER_EXPIRED');
      const secondOffers = await services.waitlist.listForUser(attendees[1].id);
      assert.equal(secondOffers[0].status, 'OFFERED');
      assert.equal((await context.repository.getTier(event.id, tier.id)).available, 0);
    } finally {
      context.close();
    }
  });

  test(`Build 8 maintenance expires unpaid holds without cancelling paid bookings (${label})`, async () => {
    const context = createRepository();
    const now = { value: START };
    const services = createServices(context.repository, {
      clock: { now: () => now.value },
      bookingHoldMs: 5_000
    });
    try {
      const attendee = await context.repository.createUser({
        email: `${label}-expiry@example.test`,
        name: 'Attendee',
        passwordHash: 'not-used-by-this-test',
        role: 'attendee'
      });
      const event = await services.events.create({
        title: 'Expiry event', city: 'Lagos', venue: 'Hall',
        date: new Date(START + 10 * 24 * 60 * 60 * 1000).toISOString()
      });
      const tier = await services.events.addTier(event.id, {
        name: 'General', priceCents: 500, capacity: 2
      });
      await services.events.publish(event.id);
      const pending = await services.bookings.book({
        eventId: event.id, tierId: tier.id, userId: attendee.id, quantity: 1
      });
      const paid = await services.bookings.book({
        eventId: event.id, tierId: tier.id, userId: attendee.id, quantity: 1
      });
      await services.bookings.pay(paid.reference, attendee.id);
      now.value += 5_000;

      const result = await services.maintenance.run();
      assert.equal(result.expiredBookings.length, 1);
      assert.equal((await context.repository.getBooking(pending.reference)).expiredAt, new Date(now.value).toISOString());
      assert.equal((await context.repository.getBooking(paid.reference)).status, 'PAID');
      assert.equal((await context.repository.getTier(event.id, tier.id)).sold, 1);
      await expectCode(services.bookings.pay(pending.reference, attendee.id), 'BOOKING_EXPIRED');
      assert.equal((await services.maintenance.run()).expiredBookings.length, 0);
      assert.equal((await context.repository.getTier(event.id, tier.id)).sold, 1);
    } finally {
      context.close();
    }
  });
}

test('Build 8 waitlist API requires an attendee and prevents duplicate entries', async () => {
  const repository = createMemoryRepository();
  const attendee = await repository.createUser({
    email: 'api-attendee@example.test', name: 'Attendee', passwordHash: 'unused', role: 'attendee'
  });
  const organizer = await repository.createUser({
    email: 'api-organizer@example.test', name: 'Organizer', passwordHash: 'unused', role: 'organizer'
  });
  const event = await repository.createEvent({
    title: 'API waitlist', city: 'Lagos', venue: 'Hall', date: new Date(START + 10 * 86400000).toISOString()
  });
  const tier = await repository.createTier(event.id, { name: 'General', priceCents: 100, capacity: 1 });
  await repository.updateEvent(event.id, { status: 'PUBLISHED' });
  await repository.reserveSeats(event.id, tier.id, 1);
  const server = createServer((await import('../src/http/app.js')).createApp({
    repository,
    tokenSecret: TOKEN_SECRET,
    clock: { now: () => START }
  }));
  await new Promise((resolve) => server.listen(0, resolve));
  const call = (token, body) => new Promise((resolve, reject) => {
    const clientRequest = request({
      port: server.address().port,
      path: '/api/waitlist',
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }
    }, (response) => {
      let data = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { data += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, body: JSON.parse(data) }));
    });
    clientRequest.on('error', reject);
    clientRequest.end(JSON.stringify(body));
  });
  const attendeeToken = signToken({ sub: attendee.id, role: attendee.role }, { secret: TOKEN_SECRET });
  const organizerToken = signToken({ sub: organizer.id, role: organizer.role }, { secret: TOKEN_SECRET });
  try {
    const denied = await call(organizerToken, { eventId: event.id, tierId: tier.id });
    assert.equal(denied.status, 403);
    const joined = await call(attendeeToken, { eventId: event.id, tierId: tier.id });
    assert.equal(joined.status, 200);
    assert.equal(joined.body.status, 'WAITING');
    const duplicate = await call(attendeeToken, { eventId: event.id, tierId: tier.id });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.body.error.code, 'ALREADY_ON_WAITLIST');
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
