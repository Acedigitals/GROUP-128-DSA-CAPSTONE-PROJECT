import { DomainError } from '../domain/errors.js';
import { assertTransition } from '../domain/bookingStateMachine.js';
import { calculateRefund } from '../domain/refundPolicy.js';
import { systemClock } from '../lib/clock.js';
import { signTicketToken } from '../lib/ticketToken.js';
import { DEFAULT_BOOKING_HOLD_MS } from '../jobs/maintenance.js';
import { createSeatService } from './seatService.js';

function requireText(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new DomainError('VALIDATION', `${label} must be a non-empty string`);
  }
  return value.trim();
}

function requireQuantity(value) {
  if (!Number.isSafeInteger(value) || value < 1 || value > 10) {
    throw new DomainError('VALIDATION', 'quantity must be between 1 and 10');
  }
  return value;
}

function requireRepository(repository) {
  if (!repository || typeof repository.getEvent !== 'function'
    || typeof repository.getBooking !== 'function'
    || typeof repository.listBookingsByUser !== 'function'
    || typeof repository.transitionBooking !== 'function') {
    throw new TypeError('booking repository is required');
  }
}

export function createBookingService(repository, paymentGateway, {
  clock = systemClock,
  bookingHoldMs = DEFAULT_BOOKING_HOLD_MS,
  seatService = createSeatService(repository),
  ticketTokenSecret
} = {}) {
  requireRepository(repository);
  if (!paymentGateway || typeof paymentGateway.charge !== 'function'
    || typeof paymentGateway.refund !== 'function') {
    throw new TypeError('payment gateway with charge and refund is required');
  }
  if (!clock || typeof clock.now !== 'function') throw new TypeError('clock is required');
  if (!Number.isSafeInteger(bookingHoldMs) || bookingHoldMs < 1) {
    throw new TypeError('bookingHoldMs must be a positive integer');
  }

  async function expirePendingBooking(booking, now) {
    const nowIso = new Date(now).toISOString();
    const expired = await repository.transitionBooking(booking.reference, 'PENDING', {
      status: 'CANCELLED',
      cancelledAt: nowIso,
      expiredAt: nowIso
    });
    if (!expired) return undefined;
    await seatService.release(booking.eventId, booking.tierId, booking.quantity);
    return expired;
  }

  async function bookingWithDetails(booking) {
    const event = await repository.getEvent(booking.eventId);
    const tier = event?.tiers.get(booking.tierId);
    return {
      ...booking,
      eventTitle: event?.title ?? 'Event unavailable',
      eventDate: event?.date ?? null,
      tierName: tier?.name ?? 'Ticket tier unavailable'
    };
  }

  return {
    async book({ eventId, tierId, userId, quantity }) {
      const event = await repository.getEvent(requireText(eventId, 'eventId'));
      if (!event) throw new DomainError('NOT_FOUND', `Event ${eventId} was not found`);
      if (event.status !== 'PUBLISHED') {
        throw new DomainError('INVALID_STATE', 'Event is not open for booking');
      }
      const tier = event.tiers.get(requireText(tierId, 'tierId'));
      if (!tier) throw new DomainError('NOT_FOUND', `Tier ${tierId} was not found`);
      const owner = requireText(userId, 'userId');
      const count = requireQuantity(quantity);
      const totalCents = tier.priceCents * count;
      if (!Number.isSafeInteger(totalCents)) {
        throw new DomainError('VALIDATION', 'booking total must be whole cents within the safe integer range');
      }
      const now = clock.now();
      await repository.reserveSeats(event.id, tier.id, count);
      return repository.createBooking({
        eventId: event.id,
        tierId: tier.id,
        userId: owner,
        quantity: count,
        totalCents,
        status: 'PENDING',
        createdAt: new Date(now).toISOString(),
        expiresAt: new Date(now + bookingHoldMs).toISOString()
      });
    },

    async get(reference, userId) {
      const bookingReference = requireText(reference, 'reference');
      const owner = requireText(userId, 'userId');
      const booking = await repository.getBooking(bookingReference);
      if (!booking || booking.userId !== owner) {
        throw new DomainError('NOT_FOUND', `Booking ${bookingReference} was not found`);
      }
      return bookingWithDetails(booking);
    },

    async listForUser(userId) {
      const owner = requireText(userId, 'userId');
      const bookings = await repository.listBookingsByUser(owner);
      return Promise.all(bookings.map(async (booking) => {
        const details = await bookingWithDetails(booking);
        if (booking.status !== 'PAID') return details;
        return {
          ...details,
          ticketCode: signTicketToken(booking.reference, {
            secret: ticketTokenSecret,
            now: clock.now()
          })
        };
      }));
    },

    async refundPreview(reference, userId) {
      const bookingReference = requireText(reference, 'reference');
      const owner = requireText(userId, 'userId');
      const booking = await repository.getBooking(bookingReference);
      if (!booking || booking.userId !== owner) {
        throw new DomainError('NOT_FOUND', `Booking ${bookingReference} was not found`);
      }
      if (booking.status === 'PENDING') {
        return { amountCents: booking.totalCents, refundCents: 0, percentage: 0 };
      }
      if (booking.status !== 'PAID') {
        throw new DomainError('INVALID_TRANSITION', 'Only pending or paid bookings can be cancelled');
      }
      const event = await repository.getEvent(booking.eventId);
      if (!event) throw new DomainError('NOT_FOUND', 'Booking event was not found');
      return calculateRefund({
        amountCents: booking.totalCents,
        startsAt: event.date,
        now: clock.now()
      });
    },

    async pay(reference, userId, options = {}) {
      const bookingReference = requireText(reference, 'reference');
      const owner = requireText(userId, 'userId');
      const booking = await repository.getBooking(bookingReference);
      if (!booking) throw new DomainError('NOT_FOUND', `Booking ${bookingReference} was not found`);
      if (booking.userId !== owner) throw new DomainError('NOT_FOUND', `Booking ${bookingReference} was not found`);
      const now = clock.now();
      if (booking.status === 'CANCELLED' && booking.expiredAt) {
        throw new DomainError('BOOKING_EXPIRED', 'This booking hold has expired');
      }
      if (booking.status === 'PENDING' && booking.expiresAt && Date.parse(booking.expiresAt) <= now) {
        await expirePendingBooking(booking, now);
        throw new DomainError('BOOKING_EXPIRED', 'This booking hold has expired');
      }
      if (booking.status !== 'PENDING') {
        assertTransition(booking.status.toLowerCase(), 'paid');
      }

      const result = await paymentGateway.charge({
        amountCents: booking.totalCents,
        decline: options.decline === true
      });
      if (!result.success) throw new DomainError('PAYMENT_DECLINED', 'Payment was declined');
      assertTransition(booking.status.toLowerCase(), 'paid');
      const paid = await repository.transitionBooking(booking.reference, 'PENDING', {
        status: 'PAID',
        paidAt: new Date(now).toISOString()
      });
      if (!paid) {
        const latest = await repository.getBooking(booking.reference);
        if (latest?.expiredAt || (latest?.expiresAt && Date.parse(latest.expiresAt) <= clock.now())) {
          if (latest.status === 'PENDING') await expirePendingBooking(latest, clock.now());
          throw new DomainError('BOOKING_EXPIRED', 'This booking hold has expired');
        }
        throw new DomainError('INVALID_TRANSITION', 'This booking has already changed state');
      }
      return paid;
    },

    async cancel(reference, userId) {
      const bookingReference = requireText(reference, 'reference');
      const owner = requireText(userId, 'userId');
      const booking = await repository.getBooking(bookingReference);
      if (!booking) throw new DomainError('NOT_FOUND', `Booking ${bookingReference} was not found`);
      if (booking.userId !== owner) throw new DomainError('NOT_FOUND', `Booking ${bookingReference} was not found`);

      const now = clock.now();
      const nowIso = new Date(now).toISOString();
      let refundCents = 0;
      let targetStatus;
      if (booking.status === 'PENDING') {
        assertTransition('pending', 'cancelled');
        targetStatus = 'CANCELLED';
      } else if (booking.status === 'PAID') {
        const event = await repository.getEvent(booking.eventId);
        if (!event) throw new DomainError('NOT_FOUND', 'Booking event was not found');
        const refund = calculateRefund({
          amountCents: booking.totalCents,
          startsAt: event.date,
          now
        });
        refundCents = refund.refundCents;
        targetStatus = refundCents > 0 ? 'REFUNDED' : 'CANCELLED';
        assertTransition('paid', targetStatus.toLowerCase());
      } else {
        assertTransition(booking.status.toLowerCase(), 'cancelled');
      }

      const cancelled = await repository.transitionBooking(booking.reference, booking.status, {
        status: targetStatus,
        cancelledAt: nowIso,
        refundCents,
        ...(refundCents > 0 ? { refundedAt: nowIso } : {})
      });
      if (!cancelled) {
        throw new DomainError('INVALID_TRANSITION', 'This booking has already changed state');
      }

      if (refundCents > 0) {
        const refund = await paymentGateway.refund({
          amountCents: refundCents,
          bookingReference: booking.reference
        });
        if (!refund.success) {
          throw new DomainError('REFUND_FAILED', 'The mock payment gateway could not process the refund');
        }
      }
      await seatService.release(booking.eventId, booking.tierId, booking.quantity);
      return cancelled;
    },

    async expirePending(booking, now = clock.now()) {
      return expirePendingBooking(booking, now);
    }
  };
}
