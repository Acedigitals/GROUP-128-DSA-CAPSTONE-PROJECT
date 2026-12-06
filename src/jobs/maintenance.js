export const DEFAULT_BOOKING_HOLD_MS = 10 * 60 * 1000;

export function createMaintenanceJob(repository, seatService, waitlistService, { clock } = {}) {
  if (!repository || typeof repository.listBookingsByStatus !== 'function'
    || typeof repository.transitionBooking !== 'function') {
    throw new TypeError('maintenance repository is required');
  }
  if (!seatService || !waitlistService || !clock) throw new TypeError('seat, waitlist services and clock are required');

  return {
    async run() {
      const now = clock.now();
      const nowIso = new Date(now).toISOString();
      const expiredBookings = [];
      for (const booking of await repository.listBookingsByStatus('PENDING')) {
        if (!booking.expiresAt || Date.parse(booking.expiresAt) > now) continue;
        const expired = await repository.transitionBooking(booking.reference, 'PENDING', {
          status: 'CANCELLED',
          cancelledAt: nowIso,
          expiredAt: nowIso
        });
        if (!expired) continue;
        await seatService.release(booking.eventId, booking.tierId, booking.quantity);
        expiredBookings.push(expired);
      }
      const expiredOffers = await waitlistService.expireDueOffers();
      return { expiredBookings, expiredOffers };
    }
  };
}
