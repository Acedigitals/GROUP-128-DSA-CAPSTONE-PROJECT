import { createHmac, timingSafeEqual } from 'node:crypto';
import { DomainError } from '../domain/errors.js';

const TOKEN_TTL_SECONDS = 60 * 60;

function tokenError() {
  return new DomainError('UNAUTHENTICATED', 'Bearer token is invalid or expired');
}

function getSecret(secret) {
  const value = secret ?? process.env.JWT_SECRET;
  if (typeof value !== 'string' || value.length === 0) {
    throw new DomainError('CONFIGURATION', 'JWT_SECRET environment variable is required');
  }
  return value;
}

function encode(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function signature(input, secret) {
  return createHmac('sha256', getSecret(secret)).update(input).digest();
}

export function signToken(payload, {
  secret,
  expiresInSeconds = TOKEN_TTL_SECONDS,
  now = Date.now()
} = {}) {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new TypeError('token payload must be an object');
  }
  if (!Number.isSafeInteger(expiresInSeconds) || expiresInSeconds < 1) {
    throw new TypeError('expiresInSeconds must be a positive integer');
  }
  const issuedAt = Math.floor(now / 1000);
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const body = encode({ ...payload, iat: issuedAt, exp: issuedAt + expiresInSeconds });
  const signingInput = `${header}.${body}`;
  return `${signingInput}.${signature(signingInput, secret).toString('base64url')}`;
}

export function verifyToken(token, { secret, now = Date.now() } = {}) {
  try {
    if (typeof token !== 'string') throw tokenError();
    const parts = token.split('.');
    if (parts.length !== 3 || parts.some((part) => part.length === 0)) throw tokenError();

    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    if (header?.alg !== 'HS256') throw tokenError();
    const expected = signature(`${parts[0]}.${parts[1]}`, secret);
    const received = Buffer.from(parts[2], 'base64url');
    if (received.length !== expected.length || !timingSafeEqual(received, expected)) throw tokenError();

    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    const currentTime = Math.floor(now / 1000);
    if (payload === null || typeof payload !== 'object' || Array.isArray(payload)
      || typeof payload.sub !== 'string' || payload.sub.length === 0
      || !['attendee', 'organizer', 'staff'].includes(payload.role)
      || !Number.isSafeInteger(payload.exp) || payload.exp <= currentTime
      || !Number.isSafeInteger(payload.iat) || payload.iat > currentTime) {
      throw tokenError();
    }
    return payload;
  } catch (error) {
    if (error instanceof DomainError && error.code === 'CONFIGURATION') throw error;
    throw tokenError();
  }
}
