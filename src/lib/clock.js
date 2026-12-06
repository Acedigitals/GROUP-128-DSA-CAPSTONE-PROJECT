export function createClock(now = Date.now) {
  if (typeof now !== 'function') {
    throw new TypeError('now must be a function');
  }

  return Object.freeze({
    now() {
      const value = now();
      const timestamp = value instanceof Date ? value.getTime() : value;
      if (!Number.isFinite(timestamp)) {
        throw new TypeError('clock must return a valid date or timestamp');
      }
      return timestamp;
    }
  });
}

export const systemClock = createClock();
