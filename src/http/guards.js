import { DomainError } from '../domain/errors.js';
import { verifyToken } from '../lib/token.js';

export function requireUser(request, secret) {
  const authorization = request.headers.authorization;
  if (typeof authorization !== 'string') {
    throw new DomainError('UNAUTHENTICATED', 'A valid bearer token is required');
  }
  const match = /^Bearer ([^\s]+)$/i.exec(authorization);
  if (!match) throw new DomainError('UNAUTHENTICATED', 'A valid bearer token is required');
  const claims = verifyToken(match[1], { secret });
  return { id: claims.sub, role: claims.role };
}

export function requireRole(role) {
  return (request, secret) => {
    const user = requireUser(request, secret);
    if (user.role !== role) {
      throw new DomainError('FORBIDDEN', `The ${role} role is required`);
    }
    return user;
  };
}
