import { DomainError } from '../domain/errors.js';
import { assertTransition } from '../domain/bookingStateMachine.js';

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
  if (!repository || typeof repository.getEvent !== 'function' || typeof repository.getBooking !== 'function'
    || typeof repository.listBookingsByUser !== 'function') {
    throw new TypeError('booking repository is required');
  }
}

export function createBookingService(repository, paymentGateway) {
  requireRepository(repository);
  if (!paymentGateway || typeof paymentGateway.charge !== 'function') {
    throw new TypeError('payment gateway is required');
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
      await repository.reserveSeats(event.id, tier.id, count);
      return repository.createBooking({
        eventId: event.id,
        tierId: tier.id,
        userId: owner,
        quantity: count,
        totalCents: tier.priceCents * count,
        status: 'PENDING',
        createdAt: new Date().toISOString()
      });
    },

    async get(reference, userId) {
      const bookingReference = requireText(reference, 'reference');
      const owner = requireText(userId, 'userId');
      const booking = await repository.getBooking(bookingReference);
      if (!booking || booking.userId !== owner) {
        throw new DomainError('NOT_FOUND', `Booking ${bookingReference} was not found`);
      }
      const event = await repository.getEvent(booking.eventId);
      const tier = event?.tiers.get(booking.tierId);
      return {
        ...booking,
        eventTitle: event?.title ?? 'Event unavailable',
        tierName: tier?.name ?? 'Ticket tier unavailable'
      };
    },

    async listForUser(userId) {
      const owner = requireText(userId, 'userId');
      const bookings = await repository.listBookingsByUser(owner);
      return Promise.all(bookings.map(async (booking) => {
        const event = await repository.getEvent(booking.eventId);
        const tier = event?.tiers.get(booking.tierId);
        return {
          ...booking,
          eventTitle: event?.title ?? 'Event unavailable',
          tierName: tier?.name ?? 'Ticket tier unavailable'
        };
      }));
    },

    async pay(reference, userId, options = {}) {
      const bookingReference = requireText(reference, 'reference');
      const owner = requireText(userId, 'userId');
      const booking = await repository.getBooking(bookingReference);
      if (!booking) throw new DomainError('NOT_FOUND', `Booking ${bookingReference} was not found`);
      if (booking.userId !== owner) throw new DomainError('NOT_FOUND', `Booking ${bookingReference} was not found`);
      if (booking.status !== 'PENDING') {
        assertTransition(booking.status.toLowerCase(), 'paid');
      }
      const result = await paymentGateway.charge({
        amountCents: booking.totalCents,
        decline: options.decline === true
      });
      if (!result.success) throw new DomainError('PAYMENT_DECLINED', 'Payment was declined');
      assertTransition(booking.status.toLowerCase(), 'paid');
      return repository.updateBooking(booking.reference, { status: 'PAID', paidAt: new Date().toISOString() });
    },

    async cancel(reference, userId) {
      const bookingReference = requireText(reference, 'reference');
      const owner = requireText(userId, 'userId');
      const booking = await repository.getBooking(bookingReference);
      if (!booking) throw new DomainError('NOT_FOUND', `Booking ${bookingReference} was not found`);
      if (booking.userId !== owner) throw new DomainError('NOT_FOUND', `Booking ${bookingReference} was not found`);
      if (booking.status !== 'PENDING') {
        throw new DomainError('INVALID_TRANSITION', `Booking cannot transition from ${booking.status.toLowerCase()} to cancelled`);
      }

      const event = await repository.getEvent(booking.eventId);
      const tier = event?.tiers.get(booking.tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Booking tier was not found');
      await repository.updateTier(event.id, tier.id, {
        available: tier.available + booking.quantity,
        sold: tier.sold - booking.quantity
      });
      return repository.updateBooking(booking.reference, {
        status: 'CANCELLED',
        cancelledAt: new Date().toISOString()
      });
    }
  };
}
