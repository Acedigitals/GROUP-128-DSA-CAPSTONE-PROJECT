import { createHmac, timingSafeEqual } from 'node:crypto';
import { DomainError } from '../domain/errors.js';

function getSecret(secret) {
  const value = secret ?? process.env.TICKET_TOKEN_SECRET;
  if (typeof value !== 'string' || value.length < 32) {
    throw new DomainError('CONFIGURATION', 'TICKET_TOKEN_SECRET must contain at least 32 characters');
  }
  return value;
}

function invalidTicket() {
  return new DomainError('INVALID', 'Ticket code is invalid');
}

function timestampSeconds(value) {
  const milliseconds = value instanceof Date ? value.getTime() : value;
  if (!Number.isFinite(milliseconds) || milliseconds < 0) {
    throw new TypeError('now must be a non-negative date or timestamp');
  }
  return Math.floor(milliseconds / 1000);
}

function signature(payloadPart, secret) {
  return createHmac('sha256', secret).update(payloadPart).digest();
}

export function signTicketToken(bookingReference, { secret, now = Date.now() } = {}) {
  if (typeof bookingReference !== 'string' || bookingReference.trim() === '') {
    throw new TypeError('bookingReference must be a non-empty string');
  }
  const issuedAt = timestampSeconds(now);
  const payloadPart = Buffer.from(JSON.stringify({
    bookingReference,
    issuedAt
  })).toString('base64url');
  return `${payloadPart}.${signature(payloadPart, getSecret(secret)).toString('base64url')}`;
}

export function verifyTicketToken(token, { secret, now = Date.now() } = {}) {
  const signingSecret = getSecret(secret);
  const currentTime = timestampSeconds(now);
  try {
    if (typeof token !== 'string') throw invalidTicket();
    const parts = token.split('.');
    if (parts.length !== 2 || parts.some((part) => part.length === 0)) throw invalidTicket();

    const [payloadPart, signaturePart] = parts;
    const payloadBytes = Buffer.from(payloadPart, 'base64url');
    const received = Buffer.from(signaturePart, 'base64url');
    if (payloadBytes.toString('base64url') !== payloadPart
      || received.toString('base64url') !== signaturePart) throw invalidTicket();
    const expected = signature(payloadPart, signingSecret);
    if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
      throw invalidTicket();
    }

    const payload = JSON.parse(payloadBytes.toString('utf8'));
    if (payload === null || typeof payload !== 'object' || Array.isArray(payload)
      || Object.keys(payload).length !== 2
      || typeof payload.bookingReference !== 'string' || payload.bookingReference.trim() === ''
      || !Number.isSafeInteger(payload.issuedAt) || payload.issuedAt < 0
      || payload.issuedAt > currentTime) {
      throw invalidTicket();
    }
    return payload;
  } catch (error) {
    if (error instanceof DomainError && error.code === 'CONFIGURATION') throw error;
    throw invalidTicket();
  }
}
