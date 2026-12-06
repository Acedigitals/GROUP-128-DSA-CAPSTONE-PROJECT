export function createRateLimiter({ limit, windowMs, now = Date.now, maxClients = 10_000 } = {}) {
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new TypeError('limit must be a positive integer');
  }
  if (!Number.isSafeInteger(windowMs) || windowMs < 1) {
    throw new TypeError('windowMs must be a positive integer');
  }
  if (typeof now !== 'function') throw new TypeError('now must be a function');
  if (!Number.isSafeInteger(maxClients) || maxClients < 1) {
    throw new TypeError('maxClients must be a positive integer');
  }

  const clients = new Map();
  return Object.freeze({
    consume(key) {
      if (typeof key !== 'string' || key === '') throw new TypeError('client key must be a non-empty string');
      const currentTime = now();
      if (!Number.isFinite(currentTime)) throw new TypeError('now must return a finite timestamp');

      let window = clients.get(key);
      if (!window || currentTime >= window.resetAt) {
        if (!window && clients.size >= maxClients) {
          for (const [client, entry] of clients) {
            if (currentTime >= entry.resetAt) clients.delete(client);
          }
          while (clients.size >= maxClients) {
            clients.delete(clients.keys().next().value);
          }
        }
        window = { count: 0, resetAt: currentTime + windowMs };
        clients.set(key, window);
      }
      if (window.count >= limit) return false;
      window.count += 1;
      return true;
    }
  });
}
