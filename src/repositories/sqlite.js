import { newId, newReference } from '../domain/ids.js';
import { DomainError } from '../domain/errors.js';

function eventFromRows(eventRow, tierRows) {
  if (!eventRow) return undefined;
  const tiers = new Map(tierRows.map((tier) => [tier.id, {
    id: tier.id,
    eventId: tier.event_id,
    name: tier.name,
    capacity: tier.capacity,
    sold: tier.sold,
    available: tier.capacity - tier.sold,
    priceCents: tier.price_cents
  }]));
  return {
    id: eventRow.id,
    organizerId: eventRow.organizer_id,
    title: eventRow.title,
    city: eventRow.city,
    venue: eventRow.venue,
    date: eventRow.date,
    status: eventRow.status,
    tiers
  };
}

function bookingFromRow(row) {
  if (!row) return undefined;
  return {
    id: row.id,
    reference: row.reference,
    eventId: row.event_id,
    tierId: row.tier_id,
    userId: row.user_id,
    quantity: row.quantity,
    totalCents: row.total_cents,
    status: row.status,
    createdAt: row.created_at,
    ...(row.expires_at ? { expiresAt: row.expires_at } : {}),
    ...(row.paid_at ? { paidAt: row.paid_at } : {}),
    ...(row.cancelled_at ? { cancelledAt: row.cancelled_at } : {}),
    ...(row.expired_at ? { expiredAt: row.expired_at } : {}),
    refundCents: row.refund_cents ?? 0,
    ...(row.refunded_at ? { refundedAt: row.refunded_at } : {}),
    ...(row.checked_in_at ? { checkedInAt: row.checked_in_at } : {})
  };
}

function withTransaction(database, callback) {
  database.exec('BEGIN IMMEDIATE');
  try {
    const result = callback();
    database.exec('COMMIT');
    return result;
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

function waitlistOfferFromDatabase(database, offerId) {
  return database.prepare(`
    SELECT o.id, o.entry_id, o.status, o.offered_at, o.expires_at, o.booking_reference,
      w.event_id, w.tier_id, w.user_id, w.quantity, e.title AS event_title, t.name AS tier_name
    FROM waitlist_offers o
    JOIN waitlist_entries w ON w.id = o.entry_id
    JOIN events e ON e.id = w.event_id
    JOIN ticket_tiers t ON t.id = w.tier_id
    WHERE o.id = ?
  `).get(offerId);
}

function mapWaitlistOffer(row) {
  if (!row) return undefined;
  return {
    id: row.id,
    entryId: row.entry_id,
    eventId: row.event_id,
    tierId: row.tier_id,
    userId: row.user_id,
    quantity: row.quantity,
    status: row.status,
    offeredAt: row.offered_at,
    expiresAt: row.expires_at,
    bookingReference: row.booking_reference,
    eventTitle: row.event_title,
    tierName: row.tier_name
  };
}

function mapWaitlistEntry(row) {
  if (!row) return undefined;
  return {
    id: row.id,
    eventId: row.event_id,
    tierId: row.tier_id,
    userId: row.user_id,
    quantity: row.quantity,
    status: row.status,
    joinedAt: row.joined_at
  };
}

function userFromRow(row) {
  if (!row) return undefined;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    passwordHash: row.password_hash,
    role: row.role
  };
}

function eventRows(database, eventId) {
  const event = database.prepare(
    'SELECT id, organizer_id, title, city, venue, date, status FROM events WHERE id = ?'
  ).get(eventId);
  if (!event) return undefined;
  const tiers = database.prepare(
    'SELECT id, event_id, name, price_cents, capacity, sold FROM ticket_tiers WHERE event_id = ? ORDER BY rowid'
  ).all(eventId);
  return eventFromRows(event, tiers);
}

export function createSqliteRepository(database) {
  if (!database || typeof database.prepare !== 'function') {
    throw new TypeError('database is required');
  }

  return {
    async createUser({ email, name, passwordHash, role }) {
      const id = newId();
      try {
        database.prepare(
          'INSERT INTO users (id, name, email, password_hash, role) VALUES (?, ?, ?, ?, ?)'
        ).run(id, name, email, passwordHash, role);
      } catch (error) {
        if (error.code === 'ERR_SQLITE_ERROR' && error.message === 'UNIQUE constraint failed: users.email') {
          throw new DomainError('EMAIL_TAKEN', 'An account with this email already exists');
        }
        throw error;
      }
      return userFromRow(database.prepare('SELECT * FROM users WHERE id = ?').get(id));
    },

    async getUser(userId) {
      return userFromRow(database.prepare('SELECT * FROM users WHERE id = ?').get(userId));
    },

    async getUserByEmail(email) {
      return userFromRow(database.prepare('SELECT * FROM users WHERE email = ?').get(email));
    },

    async createEvent({ title, city, venue, date, organizerId = null }) {
      const id = newId();
      database.prepare(
        'INSERT INTO events (id, organizer_id, title, city, venue, date, status) VALUES (?, ?, ?, ?, ?, ?, ?)'
      ).run(id, organizerId, title, city, venue, date, 'DRAFT');
      return eventRows(database, id);
    },

    async getEvent(eventId) {
      return eventRows(database, eventId);
    },

    async listEvents() {
      return database.prepare('SELECT id FROM events ORDER BY rowid').all()
        .map(({ id }) => eventRows(database, id));
    },

    async listEventsByOrganizer(organizerId) {
      return database.prepare('SELECT id FROM events WHERE organizer_id = ? ORDER BY rowid').all(organizerId)
        .map(({ id }) => eventRows(database, id));
    },

    async updateEvent(eventId, changes) {
      if (!eventRows(database, eventId)) return undefined;
      if (changes.status !== undefined) {
        database.prepare('UPDATE events SET status = ? WHERE id = ?').run(changes.status, eventId);
      }
      return eventRows(database, eventId);
    },

    async createTier(eventId, { name, priceCents, capacity }) {
      if (!eventRows(database, eventId)) return undefined;
      const id = newId();
      database.prepare(
        'INSERT INTO ticket_tiers (id, event_id, name, price_cents, capacity, sold) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(id, eventId, name, priceCents, capacity, 0);
      return eventRows(database, eventId).tiers.get(id);
    },

    async getTier(eventId, tierId) {
      return eventRows(database, eventId)?.tiers.get(tierId);
    },

    async updateTier(eventId, tierId, changes) {
      if (!eventRows(database, eventId)?.tiers.has(tierId)) return undefined;
      if (changes.sold !== undefined) {
        database.prepare('UPDATE ticket_tiers SET sold = ? WHERE id = ? AND event_id = ?')
          .run(changes.sold, tierId, eventId);
      }
      return eventRows(database, eventId).tiers.get(tierId);
    },

    async reserveSeats(eventId, tierId, quantity) {
      const result = database.prepare(
        'UPDATE ticket_tiers SET sold = sold + ? WHERE id = ? AND event_id = ? AND sold + ? <= capacity'
      ).run(quantity, tierId, eventId, quantity);
      if (result.changes === 0) {
        throw new DomainError('SOLD_OUT', 'Not enough seats available');
      }
      return eventRows(database, eventId).tiers.get(tierId);
    },

    async createBooking(details) {
      const id = newId();
      const reference = newReference();
      database.prepare('INSERT OR IGNORE INTO users (id, name) VALUES (?, ?)')
        .run(details.userId, details.userId);
      database.prepare(
        `INSERT INTO bookings
          (id, reference, event_id, tier_id, user_id, quantity, total_cents, status, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id, reference, details.eventId, details.tierId, details.userId,
        details.quantity, details.totalCents, details.status, details.createdAt, details.expiresAt ?? null
      );
      return bookingFromRow(database.prepare(
        'SELECT * FROM bookings WHERE reference = ?'
      ).get(reference));
    },

    async getBooking(reference) {
      return bookingFromRow(database.prepare('SELECT * FROM bookings WHERE reference = ?').get(reference));
    },

    async listBookingsByUser(userId) {
      return database.prepare('SELECT * FROM bookings WHERE user_id = ? ORDER BY created_at DESC')
        .all(userId)
        .map(bookingFromRow);
    },

    async updateBooking(reference, changes) {
      const columns = {
        status: 'status',
        paidAt: 'paid_at',
        cancelledAt: 'cancelled_at',
        expiredAt: 'expired_at',
        refundCents: 'refund_cents',
        refundedAt: 'refunded_at'
      };
      const updates = Object.entries(columns).filter(([key]) => changes[key] !== undefined);
      if (updates.length > 0) {
        database.prepare(
          `UPDATE bookings SET ${updates.map(([, column]) => `${column} = ?`).join(', ')} WHERE reference = ?`
        ).run(...updates.map(([key]) => changes[key]), reference);
      }
      return this.getBooking(reference);
    },

    async transitionBooking(reference, expectedStatus, changes) {
      const columns = {
        status: 'status',
        paidAt: 'paid_at',
        cancelledAt: 'cancelled_at',
        expiredAt: 'expired_at',
        refundCents: 'refund_cents',
        refundedAt: 'refunded_at'
      };
      const updates = Object.entries(columns).filter(([key]) => changes[key] !== undefined);
      if (updates.length === 0) throw new TypeError('booking transition requires changes');
      const result = database.prepare(
        `UPDATE bookings SET ${updates.map(([, column]) => `${column} = ?`).join(', ')} WHERE reference = ? AND status = ?`
      ).run(...updates.map(([key]) => changes[key]), reference, expectedStatus);
      return result.changes === 1 ? this.getBooking(reference) : undefined;
    },

    async checkInBooking(reference, eventId, checkedInAt) {
      const result = database.prepare(
        `UPDATE bookings
         SET status = 'CHECKED_IN', checked_in_at = ?
         WHERE reference = ? AND event_id = ? AND status = 'PAID'`
      ).run(checkedInAt, reference, eventId);
      return result.changes === 1
        ? { reference, eventId, status: 'CHECKED_IN', checkedInAt }
        : undefined;
    },

    async listBookingsByStatus(status) {
      return database.prepare('SELECT * FROM bookings WHERE status = ? ORDER BY created_at')
        .all(status).map(bookingFromRow);
    },

    async releaseSeats(eventId, tierId, quantity) {
      const result = database.prepare(
        'UPDATE ticket_tiers SET sold = sold - ? WHERE id = ? AND event_id = ? AND sold >= ?'
      ).run(quantity, tierId, eventId, quantity);
      if (result.changes === 0) {
        throw new DomainError('INVALID_STATE', 'Cannot release more seats than are reserved');
      }
      return eventRows(database, eventId).tiers.get(tierId);
    },

    async createWaitlistEntry({ eventId, tierId, userId, quantity, joinedAt }) {
      return withTransaction(database, () => {
        const tier = database.prepare(
          'SELECT capacity, sold FROM ticket_tiers WHERE id = ? AND event_id = ?'
        ).get(tierId, eventId);
        if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier was not found');
        if (tier.capacity > tier.sold) {
          throw new DomainError('NOT_SOLD_OUT', 'Waitlists are only available for sold-out tiers');
        }
        if (database.prepare(
          "SELECT 1 FROM waitlist_entries WHERE tier_id = ? AND user_id = ? AND status IN ('WAITING', 'OFFERED')"
        ).get(tierId, userId)) {
          throw new DomainError('ALREADY_ON_WAITLIST', 'You are already on this tier waitlist');
        }
        const id = newId();
        try {
          database.prepare(
            'INSERT INTO waitlist_entries (id, event_id, tier_id, user_id, quantity, status, joined_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
          ).run(id, eventId, tierId, userId, quantity, 'WAITING', joinedAt);
        } catch (error) {
          if (error.code === 'ERR_SQLITE_ERROR'
            && error.message.includes('waitlist_entries.tier_id, waitlist_entries.user_id')) {
            throw new DomainError('ALREADY_ON_WAITLIST', 'You are already on this tier waitlist');
          }
          throw error;
        }
        return mapWaitlistEntry(database.prepare('SELECT * FROM waitlist_entries WHERE id = ?').get(id));
      });
    },

    async createWaitlistOffer(eventId, tierId, offeredAt, expiresAt) {
      return withTransaction(database, () => {
        const tier = database.prepare(
          'SELECT capacity, sold FROM ticket_tiers WHERE id = ? AND event_id = ?'
        ).get(tierId, eventId);
        if (!tier || tier.capacity <= tier.sold) return undefined;
        const entry = database.prepare(
          "SELECT * FROM waitlist_entries WHERE tier_id = ? AND status = 'WAITING' ORDER BY joined_at, rowid LIMIT 1"
        ).get(tierId);
        if (!entry || tier.capacity - tier.sold < entry.quantity) return undefined;

        const reserved = database.prepare(
          'UPDATE ticket_tiers SET sold = sold + ? WHERE id = ? AND event_id = ? AND sold + ? <= capacity'
        ).run(entry.quantity, tierId, eventId, entry.quantity);
        if (reserved.changes !== 1) return undefined;
        const claimed = database.prepare(
          "UPDATE waitlist_entries SET status = 'OFFERED' WHERE id = ? AND status = 'WAITING'"
        ).run(entry.id);
        if (claimed.changes !== 1) throw new DomainError('INVALID_STATE', 'Waitlist entry was claimed concurrently');

        const offerId = newId();
        database.prepare(
          'INSERT INTO waitlist_offers (id, entry_id, status, offered_at, expires_at) VALUES (?, ?, ?, ?, ?)'
        ).run(offerId, entry.id, 'OFFERED', offeredAt, expiresAt);
        return mapWaitlistOffer(waitlistOfferFromDatabase(database, offerId));
      });
    },

    async listWaitlistOffers(userId) {
      return database.prepare(`
        SELECT o.id, o.entry_id, o.status, o.offered_at, o.expires_at, o.booking_reference,
          w.event_id, w.tier_id, w.user_id, w.quantity, e.title AS event_title, t.name AS tier_name
        FROM waitlist_offers o
        JOIN waitlist_entries w ON w.id = o.entry_id
        JOIN events e ON e.id = w.event_id
        JOIN ticket_tiers t ON t.id = w.tier_id
        WHERE w.user_id = ?
        ORDER BY o.offered_at DESC
      `).all(userId).map(mapWaitlistOffer);
    },

    async getWaitlistOffer(offerId) {
      return mapWaitlistOffer(waitlistOfferFromDatabase(database, offerId));
    },

    async listExpiredWaitlistOffers(now) {
      return database.prepare(
        "SELECT id FROM waitlist_offers WHERE status = 'OFFERED' AND expires_at <= ? ORDER BY expires_at"
      ).all(new Date(now).toISOString())
        .map(({ id }) => mapWaitlistOffer(waitlistOfferFromDatabase(database, id)));
    },

    async expireWaitlistOffer(offerId, now) {
      return withTransaction(database, () => {
        const offer = mapWaitlistOffer(waitlistOfferFromDatabase(database, offerId));
        if (!offer || offer.status !== 'OFFERED' || Date.parse(offer.expiresAt) > now) return undefined;
        const updated = database.prepare(
          "UPDATE waitlist_offers SET status = 'EXPIRED' WHERE id = ? AND status = 'OFFERED' AND expires_at <= ?"
        ).run(offerId, new Date(now).toISOString());
        if (updated.changes !== 1) return undefined;
        const entryUpdated = database.prepare(
          "UPDATE waitlist_entries SET status = 'EXPIRED' WHERE id = ? AND status = 'OFFERED'"
        ).run(offer.entryId);
        const released = database.prepare(
          'UPDATE ticket_tiers SET sold = sold - ? WHERE id = ? AND event_id = ? AND sold >= ?'
        ).run(offer.quantity, offer.tierId, offer.eventId, offer.quantity);
        if (entryUpdated.changes !== 1 || released.changes !== 1) {
          throw new DomainError('INVALID_STATE', 'Waitlist offer inventory is inconsistent');
        }
        return mapWaitlistOffer(waitlistOfferFromDatabase(database, offerId));
      });
    },

    async acceptWaitlistOffer(offerId, userId, now, bookingDetails) {
      return withTransaction(database, () => {
        const offer = mapWaitlistOffer(waitlistOfferFromDatabase(database, offerId));
        if (!offer || offer.userId !== userId) return undefined;
        if (offer.status !== 'OFFERED') return { status: offer.status };
        if (Date.parse(offer.expiresAt) <= now) return { expired: true };

        const updated = database.prepare(
          "UPDATE waitlist_offers SET status = 'ACCEPTED' WHERE id = ? AND status = 'OFFERED' AND expires_at > ?"
        ).run(offerId, new Date(now).toISOString());
        const entryUpdated = database.prepare(
          "UPDATE waitlist_entries SET status = 'ACCEPTED' WHERE id = ? AND status = 'OFFERED'"
        ).run(offer.entryId);
        if (updated.changes !== 1 || entryUpdated.changes !== 1) {
          throw new DomainError('INVALID_STATE', 'Waitlist offer was claimed concurrently');
        }

        const id = newId();
        const reference = newReference();
        database.prepare(
          `INSERT INTO bookings
            (id, reference, event_id, tier_id, user_id, quantity, total_cents, status, created_at, expires_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?)`
        ).run(
          id, reference, offer.eventId, offer.tierId, userId, offer.quantity,
          bookingDetails.totalCents, bookingDetails.createdAt, bookingDetails.expiresAt
        );
        database.prepare('UPDATE waitlist_offers SET booking_reference = ? WHERE id = ?')
          .run(reference, offerId);
        return bookingFromRow(database.prepare('SELECT * FROM bookings WHERE reference = ?').get(reference));
      });
    }
  };
}
