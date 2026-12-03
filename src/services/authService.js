import { DomainError } from '../domain/errors.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { signToken } from '../lib/token.js';

const ROLES = new Set(['attendee', 'organizer', 'staff']);

function requireObject(value, label) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new DomainError('VALIDATION', `${label} must be an object`);
  }
}

function normaliseEmail(value) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new DomainError('VALIDATION', 'email must be a non-empty string');
  }
  const email = value.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new DomainError('VALIDATION', 'email must be a valid email address');
  }
  return email;
}

function publicUser(user) {
  return { id: user.id, email: user.email, role: user.role };
}

export function createAuthService(repository, { secret, tokenExpiresInSeconds } = {}) {
  if (!repository || typeof repository.createUser !== 'function'
    || typeof repository.getUserByEmail !== 'function' || typeof repository.getUser !== 'function') {
    throw new TypeError('authentication repository is required');
  }

  return {
    async signup(details) {
      requireObject(details, 'signup details');
      const email = normaliseEmail(details.email);
      if (typeof details.password !== 'string' || details.password.length < 8) {
        throw new DomainError('VALIDATION', 'password must be at least 8 characters');
      }
      const role = details.role ?? 'attendee';
      if (!ROLES.has(role)) throw new DomainError('VALIDATION', 'role must be attendee, organizer, or staff');
      if (await repository.getUserByEmail(email)) {
        throw new DomainError('EMAIL_TAKEN', 'An account with this email already exists');
      }

      const user = await repository.createUser({
        email,
        name: email,
        passwordHash: await hashPassword(details.password),
        role
      });
      return {
        user: publicUser(user),
        token: signToken({ sub: user.id, role: user.role }, {
          secret,
          expiresInSeconds: tokenExpiresInSeconds
        })
      };
    },

    async login(details) {
      requireObject(details, 'login details');
      const email = normaliseEmail(details.email);
      if (typeof details.password !== 'string') {
        throw new DomainError('VALIDATION', 'password must be a string');
      }
      const user = await repository.getUserByEmail(email);
      const validPassword = user?.passwordHash
        ? await verifyPassword(details.password, user.passwordHash)
        : false;
      if (!validPassword) {
        throw new DomainError('INVALID_CREDENTIALS', 'Email or password is incorrect');
      }
      return {
        user: publicUser(user),
        token: signToken({ sub: user.id, role: user.role }, {
          secret,
          expiresInSeconds: tokenExpiresInSeconds
        })
      };
    },

    async me(userId) {
      const user = await repository.getUser(userId);
      if (!user) throw new DomainError('UNAUTHENTICATED', 'User account is no longer available');
      return publicUser(user);
    }
  };
}
