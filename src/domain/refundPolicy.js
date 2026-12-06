import { DomainError } from './errors.js';

const DAY_MS = 24 * 60 * 60 * 1000;

function timestamp(value, label) {
  const parsed = value instanceof Date ? value.getTime() : typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(parsed)) {
    throw new DomainError('VALIDATION', `${label} must be a valid date`);
  }
  return parsed;
}

export function calculateRefund({ amountCents, startsAt, now }) {
  if (!Number.isSafeInteger(amountCents) || amountCents < 0) {
    throw new DomainError('VALIDATION', 'amountCents must be whole cents');
  }
  const start = timestamp(startsAt, 'startsAt');
  const current = timestamp(now, 'now');
  const timeToStart = start - current;

  if (timeToStart <= 0) {
    throw new DomainError('EVENT_STARTED', 'The event has already started');
  }

  const percentage = timeToStart >= 7 * DAY_MS ? 100 : timeToStart >= 2 * DAY_MS ? 50 : 0;
  const refundCents = percentage === 100
    ? amountCents
    : percentage === 50
      ? Math.floor(amountCents / 2)
      : 0;
  return {
    amountCents,
    refundCents,
    percentage
  };
}
