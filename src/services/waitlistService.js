import { DomainError } from '../domain/errors.js';

export const DEFAULT_OFFER_DURATION_MS = 15 * 60 * 1000;
const DEFAULT_BOOKING_HOLD_MS = 10 * 60 * 1000;

function requireQuantity(quantity) {
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10) {
    throw new DomainError('VALIDATION', 'quantity must be between 1 and 10');
  }
  return quantity;
}

function requireText(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new DomainError('VALIDATION', `${label} must be a non-empty string`);
  }
  return value.trim();
}

export function createWaitlistService(repository, seatService, {
  clock,
  offerDurationMs = DEFAULT_OFFER_DURATION_MS,
  bookingHoldMs = DEFAULT_BOOKING_HOLD_MS
} = {}) {
  if (!repository || typeof repository.createWaitlistEntry !== 'function'
    || typeof repository.createWaitlistOffer !== 'function') {
    throw new TypeError('waitlist repository is required');
  }
  if (!seatService || typeof seatService.setSeatsFreedHandler !== 'function') {
    throw new TypeError('seat service is required');
  }
  if (!clock || typeof clock.now !== 'function') throw new TypeError('clock is required');
  if (!Number.isSafeInteger(offerDurationMs) || offerDurationMs < 1) {
    throw new TypeError('offerDurationMs must be a positive integer');
  }
  if (!Number.isSafeInteger(bookingHoldMs) || bookingHoldMs < 1) {
    throw new TypeError('bookingHoldMs must be a positive integer');
  }

  async function offerAvailableSeats(eventId, tierId) {
    const offers = [];
    while (true) {
      const now = clock.now();
      const offer = await repository.createWaitlistOffer(
        eventId,
        tierId,
        new Date(now).toISOString(),
        new Date(now + offerDurationMs).toISOString()
      );
      if (!offer) return offers;
      offers.push(offer);
    }
  }

  async function expireOffer(offerId) {
    const expired = await repository.expireWaitlistOffer(offerId, clock.now());
    if (expired) await offerAvailableSeats(expired.eventId, expired.tierId);
    return expired;
  }

  seatService.setSeatsFreedHandler(offerAvailableSeats);

  return {
    async join({ eventId, tierId, userId, quantity = 1 }) {
      const eventKey = requireText(eventId, 'eventId');
      const tierKey = requireText(tierId, 'tierId');
      const userKey = requireText(userId, 'userId');
      const count = requireQuantity(quantity);
      const event = await repository.getEvent(eventKey);
      const tier = event?.tiers.get(tierKey);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier was not found');
      if (tier.available > 0) {
        throw new DomainError('NOT_SOLD_OUT', 'Waitlists are only available for sold-out tiers');
      }
      return repository.createWaitlistEntry({
        eventId: eventKey,
        tierId: tierKey,
        userId: userKey,
        quantity: count,
        joinedAt: new Date(clock.now()).toISOString()
      });
    },

    async listForUser(userId) {
      return repository.listWaitlistOffers(requireText(userId, 'userId'));
    },

    async accept(offerId, userId) {
      const offerKey = requireText(offerId, 'offerId');
      const owner = requireText(userId, 'userId');
      const offer = await repository.getWaitlistOffer(offerKey);
      if (!offer || offer.userId !== owner) throw new DomainError('NOT_FOUND', 'Waitlist offer was not found');
      if (offer.status === 'EXPIRED' || Date.parse(offer.expiresAt) <= clock.now()) {
        await expireOffer(offerKey);
        throw new DomainError('OFFER_EXPIRED', 'This waitlist offer has expired');
      }
      if (offer.status !== 'OFFERED') {
        throw new DomainError('INVALID_TRANSITION', 'This waitlist offer has already been used');
      }

      const event = await repository.getEvent(offer.eventId);
      const tier = event?.tiers.get(offer.tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier was not found');
      const totalCents = tier.priceCents * offer.quantity;
      if (!Number.isSafeInteger(totalCents)) {
        throw new DomainError('VALIDATION', 'booking total must be whole cents within the safe integer range');
      }
      const now = clock.now();
      const result = await repository.acceptWaitlistOffer(offerKey, owner, now, {
        totalCents,
        createdAt: new Date(now).toISOString(),
        expiresAt: new Date(now + bookingHoldMs).toISOString()
      });
      if (result?.expired) {
        await expireOffer(offerKey);
        throw new DomainError('OFFER_EXPIRED', 'This waitlist offer has expired');
      }
      if (!result || (result.status && !result.reference)) {
        throw new DomainError('INVALID_TRANSITION', 'This waitlist offer has already been used');
      }
      return result;
    },

    async expireDueOffers() {
      const due = await repository.listExpiredWaitlistOffers(clock.now());
      const expired = [];
      for (const offer of due) {
        const result = await expireOffer(offer.id);
        if (result) expired.push(result);
      }
      return expired;
    },

    offerAvailableSeats
  };
}
