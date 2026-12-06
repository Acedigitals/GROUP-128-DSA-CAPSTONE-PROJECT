import { createBookingService } from './bookingService.js';
import { createEventService } from './eventService.js';
import { createMaintenanceJob, DEFAULT_BOOKING_HOLD_MS } from '../jobs/maintenance.js';
import { createClock, systemClock } from '../lib/clock.js';
import { createMockPaymentGateway } from '../lib/mockPaymentGateway.js';
import { createSeatService } from './seatService.js';
import { createWaitlistService, DEFAULT_OFFER_DURATION_MS } from './waitlistService.js';

export function createServices(repository, {
  clock = systemClock,
  paymentGateway = createMockPaymentGateway(),
  bookingHoldMs = DEFAULT_BOOKING_HOLD_MS,
  offerDurationMs = DEFAULT_OFFER_DURATION_MS
} = {}) {
  const resolvedClock = typeof clock === 'function' ? createClock(clock) : clock;
  const seats = createSeatService(repository);
  const waitlist = createWaitlistService(repository, seats, {
    clock: resolvedClock,
    offerDurationMs,
    bookingHoldMs
  });
  const bookings = createBookingService(repository, paymentGateway, {
    clock: resolvedClock,
    bookingHoldMs,
    seatService: seats
  });
  return {
    events: createEventService(repository),
    bookings,
    waitlist,
    maintenance: createMaintenanceJob(repository, seats, waitlist, { clock: resolvedClock })
  };
}
