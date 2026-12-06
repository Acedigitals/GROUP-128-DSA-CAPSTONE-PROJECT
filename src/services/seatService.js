import { DomainError } from '../domain/errors.js';

export function createSeatService(repository) {
  if (!repository || typeof repository.releaseSeats !== 'function') {
    throw new TypeError('seat repository is required');
  }
  let onSeatsFreed = async () => {};

  return {
    setSeatsFreedHandler(handler) {
      if (typeof handler !== 'function') throw new TypeError('seats-freed handler must be a function');
      onSeatsFreed = handler;
    },

    async release(eventId, tierId, quantity) {
      if (!Number.isSafeInteger(quantity) || quantity < 1) {
        throw new DomainError('VALIDATION', 'released quantity must be a positive integer');
      }
      const tier = await repository.releaseSeats(eventId, tierId, quantity);
      await onSeatsFreed(eventId, tierId);
      return tier;
    }
  };
}
