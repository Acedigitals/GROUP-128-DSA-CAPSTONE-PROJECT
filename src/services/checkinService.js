import { DomainError } from '../domain/errors.js';
import { systemClock } from '../lib/clock.js';
import { verifyTicketToken } from '../lib/ticketToken.js';

function requireText(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new DomainError('VALIDATION', `${label} must be a non-empty string`);
  }
  return value.trim();
}

export function createCheckinService(repository, {
  secret,
  clock = systemClock
} = {}) {
  if (!repository || typeof repository.checkInBooking !== 'function'
    || typeof repository.getBooking !== 'function') {
    throw new TypeError('check-in repository is required');
  }
  if (!clock || typeof clock.now !== 'function') throw new TypeError('clock is required');

  return {
    async checkIn(details) {
      if (details === null || typeof details !== 'object' || Array.isArray(details)) {
        throw new DomainError('VALIDATION', 'check-in details must be an object');
      }
      const { code, eventId } = details;
      const ticketCode = requireText(code, 'code');
      const eventKey = requireText(eventId, 'eventId');
      const now = clock.now();
      const { bookingReference } = verifyTicketToken(ticketCode, { secret, now });
      const checkedInAt = new Date(now).toISOString();
      const checkedIn = await repository.checkInBooking(bookingReference, eventKey, checkedInAt);
      if (checkedIn) {
        return {
          bookingReference: checkedIn.reference,
          eventId: checkedIn.eventId,
          status: checkedIn.status,
          checkedInAt: checkedIn.checkedInAt
        };
      }

      const booking = await repository.getBooking(bookingReference);
      if (!booking || booking.eventId !== eventKey || booking.status !== 'CHECKED_IN') {
        throw new DomainError('INVALID', 'Ticket is invalid for this event or is not eligible for check-in');
      }
      throw new DomainError(
        'DUPLICATE_CHECKIN',
        `Ticket was already checked in at ${booking.checkedInAt}`
      );
    }
  };
}
