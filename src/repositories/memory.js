import { newId, newReference } from '../domain/ids.js';
import { Queue } from '../domain/waitlistQueue.js';
import { DomainError } from '../domain/errors.js';

function cloneTier(tier) {
  return {
    id: tier.id,
    eventId: tier.eventId,
    name: tier.name,
    capacity: tier.capacity,
    sold: tier.sold,
    available: tier.available,
    priceCents: tier.priceCents
  };
}

function cloneEvent(event) {
  return {
    id: event.id,
    organizerId: event.organizerId,
    title: event.title,
    city: event.city,
    venue: event.venue,
    date: event.date,
    status: event.status,
    tiers: new Map([...event.tiers].map(([id, tier]) => [id, cloneTier(tier)]))
  };
}

function cloneBooking(booking) {
  return { ...booking };
}

export function createMemoryRepository() {
  const events = new Map();
  const bookings = new Map();
  const users = new Map();
  const usersByEmail = new Map();
  const waitlistEntries = new Map();
  const waitlistOffers = new Map();

  function createBooking(details) {
    const booking = {
      id: newId(),
      reference: newReference(),
      ...details
    };
    bookings.set(booking.reference, booking);
    return cloneBooking(booking);
  }

  function offerDetails(offer) {
    const entry = waitlistEntries.get(offer.entryId);
    const event = events.get(offer.eventId);
    const tier = event?.tiers.get(offer.tierId);
    return {
      ...offer,
      userId: entry?.userId,
      eventTitle: event?.title ?? 'Event unavailable',
      tierName: tier?.name ?? 'Ticket tier unavailable'
    };
  }

  return {
    async createUser({ email, name, passwordHash, role }) {
      if (usersByEmail.has(email)) {
        throw new DomainError('EMAIL_TAKEN', 'An account with this email already exists');
      }
      const user = { id: newId(), email, name, passwordHash, role };
      users.set(user.id, user);
      usersByEmail.set(email, user.id);
      return { ...user };
    },

    async getUser(userId) {
      const user = users.get(userId);
      return user ? { ...user } : undefined;
    },

    async getUserByEmail(email) {
      const userId = usersByEmail.get(email);
      return userId ? { ...users.get(userId) } : undefined;
    },

    async createEvent({ title, city, venue, date, organizerId = null }) {
      const event = {
        id: newId(),
        organizerId,
        title,
        city,
        venue,
        date,
        status: 'DRAFT',
        tiers: new Map()
      };
      events.set(event.id, event);
      return cloneEvent(event);
    },

    async getEvent(eventId) {
      const event = events.get(eventId);
      return event ? cloneEvent(event) : undefined;
    },

    async listEvents() {
      return [...events.values()].map(cloneEvent);
    },

    async listEventsByOrganizer(organizerId) {
      return [...events.values()]
        .filter((event) => event.organizerId === organizerId)
        .map(cloneEvent);
    },

    async updateEvent(eventId, changes) {
      const event = events.get(eventId);
      if (!event) return undefined;
      Object.assign(event, changes);
      return cloneEvent(event);
    },

    async createTier(eventId, { name, priceCents, capacity }) {
      const event = events.get(eventId);
      if (!event) return undefined;
      const tier = {
        id: newId(),
        eventId,
        name,
        priceCents,
        capacity,
        sold: 0,
        available: capacity,
        waitlist: new Queue()
      };
      event.tiers.set(tier.id, tier);
      return cloneTier(tier);
    },

    async getTier(eventId, tierId) {
      const event = events.get(eventId);
      const tier = event?.tiers.get(tierId);
      return tier ? cloneTier(tier) : undefined;
    },

    async updateTier(eventId, tierId, changes) {
      const event = events.get(eventId);
      const tier = event?.tiers.get(tierId);
      if (!tier) return undefined;
      Object.assign(tier, changes);
      return cloneTier(tier);
    },

    async reserveSeats(eventId, tierId, quantity) {
      const event = events.get(eventId);
      const tier = event?.tiers.get(tierId);
      if (!tier || tier.available < quantity) {
        throw new DomainError('SOLD_OUT', 'Not enough seats available');
      }
      tier.available -= quantity;
      tier.sold += quantity;
      return cloneTier(tier);
    },

    async createBooking(details) {
      return createBooking(details);
    },

    async getBooking(reference) {
      const booking = bookings.get(reference);
      return booking ? cloneBooking(booking) : undefined;
    },

    async listBookingsByUser(userId) {
      return [...bookings.values()]
        .filter((booking) => booking.userId === userId)
        .map(cloneBooking);
    },

    async updateBooking(reference, changes) {
      const booking = bookings.get(reference);
      if (!booking) return undefined;
      Object.assign(booking, changes);
      return cloneBooking(booking);
    },

    async transitionBooking(reference, expectedStatus, changes) {
      const booking = bookings.get(reference);
      if (!booking || booking.status !== expectedStatus) return undefined;
      Object.assign(booking, changes);
      return cloneBooking(booking);
    },

    async checkInBooking(reference, eventId, checkedInAt) {
      const booking = bookings.get(reference);
      if (!booking || booking.eventId !== eventId || booking.status !== 'PAID') return undefined;
      booking.status = 'CHECKED_IN';
      booking.checkedInAt = checkedInAt;
      return cloneBooking(booking);
    },

    async listBookingsByStatus(status) {
      return [...bookings.values()].filter((booking) => booking.status === status).map(cloneBooking);
    },

    async releaseSeats(eventId, tierId, quantity) {
      const event = events.get(eventId);
      const tier = event?.tiers.get(tierId);
      if (!tier || tier.sold < quantity) {
        throw new DomainError('INVALID_STATE', 'Cannot release more seats than are reserved');
      }
      tier.sold -= quantity;
      tier.available += quantity;
      return cloneTier(tier);
    },

    async createWaitlistEntry({ eventId, tierId, userId, quantity, joinedAt }) {
      const event = events.get(eventId);
      const tier = event?.tiers.get(tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier was not found');
      if (tier.available > 0) throw new DomainError('NOT_SOLD_OUT', 'Waitlists are only available for sold-out tiers');
      if ([...waitlistEntries.values()].some((entry) => (
        entry.tierId === tierId && entry.userId === userId && ['WAITING', 'OFFERED'].includes(entry.status)
      ))) {
        throw new DomainError('ALREADY_ON_WAITLIST', 'You are already on this tier waitlist');
      }
      const entry = {
        id: newId(), eventId, tierId, userId, quantity, joinedAt, status: 'WAITING'
      };
      waitlistEntries.set(entry.id, entry);
      return { ...entry };
    },

    async createWaitlistOffer(eventId, tierId, offeredAt, expiresAt) {
      const event = events.get(eventId);
      const tier = event?.tiers.get(tierId);
      if (!tier || tier.available <= 0) return undefined;
      const entry = [...waitlistEntries.values()]
        .find((candidate) => candidate.tierId === tierId && candidate.status === 'WAITING');
      if (!entry || tier.available < entry.quantity) return undefined;

      tier.available -= entry.quantity;
      tier.sold += entry.quantity;
      entry.status = 'OFFERED';
      const offer = {
        id: newId(),
        entryId: entry.id,
        eventId,
        tierId,
        quantity: entry.quantity,
        status: 'OFFERED',
        offeredAt,
        expiresAt,
        bookingReference: null
      };
      waitlistOffers.set(offer.id, offer);
      return offerDetails(offer);
    },

    async listWaitlistOffers(userId) {
      return [...waitlistOffers.values()]
        .filter((offer) => waitlistEntries.get(offer.entryId)?.userId === userId)
        .sort((left, right) => right.offeredAt.localeCompare(left.offeredAt))
        .map(offerDetails);
    },

    async getWaitlistOffer(offerId) {
      const offer = waitlistOffers.get(offerId);
      return offer ? offerDetails(offer) : undefined;
    },

    async listExpiredWaitlistOffers(now) {
      return [...waitlistOffers.values()]
        .filter((offer) => offer.status === 'OFFERED' && Date.parse(offer.expiresAt) <= now)
        .map(offerDetails);
    },

    async expireWaitlistOffer(offerId, now) {
      const offer = waitlistOffers.get(offerId);
      if (!offer || offer.status !== 'OFFERED' || Date.parse(offer.expiresAt) > now) return undefined;
      const entry = waitlistEntries.get(offer.entryId);
      const event = events.get(offer.eventId);
      const tier = event?.tiers.get(offer.tierId);
      if (!entry || !tier || tier.sold < offer.quantity) {
        throw new DomainError('INVALID_STATE', 'Waitlist offer inventory is inconsistent');
      }
      offer.status = 'EXPIRED';
      entry.status = 'EXPIRED';
      tier.sold -= offer.quantity;
      tier.available += offer.quantity;
      return offerDetails(offer);
    },

    async acceptWaitlistOffer(offerId, userId, now, bookingDetails) {
      const offer = waitlistOffers.get(offerId);
      const entry = offer ? waitlistEntries.get(offer.entryId) : undefined;
      if (!offer || !entry || entry.userId !== userId) return undefined;
      if (offer.status !== 'OFFERED') return { status: offer.status };
      if (Date.parse(offer.expiresAt) <= now) return { expired: true };
      offer.status = 'ACCEPTED';
      entry.status = 'ACCEPTED';
      const booking = createBooking({
        eventId: offer.eventId,
        tierId: offer.tierId,
        userId,
        quantity: offer.quantity,
        totalCents: bookingDetails.totalCents,
        status: 'PENDING',
        createdAt: bookingDetails.createdAt,
        expiresAt: bookingDetails.expiresAt
      });
      offer.bookingReference = booking.reference;
      return booking;
    }
  };
}
