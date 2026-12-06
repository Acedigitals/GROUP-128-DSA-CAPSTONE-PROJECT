import { createReadStream } from 'node:fs';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRouter } from './router.js';
import { createMemoryRepository } from '../repositories/memory.js';
import { createServices } from '../services/index.js';
import { DomainError } from '../domain/errors.js';
import { createAuthService } from '../services/authService.js';
import { requireRole } from './guards.js';
import { registerAuthRoutes } from '../routes/auth.js';
import { registerCheckinRoutes } from '../routes/checkin.js';
import { applySecurityHeaders } from './securityHeaders.js';
import { createRateLimiter } from '../lib/rateLimit.js';

const defaultPublicDir = path.resolve(fileURLToPath(new URL('../../public', import.meta.url)));

const contentTypes = new Map([
  ['.css', 'text/css; charset=utf-8'],
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.txt', 'text/plain; charset=utf-8']
]);

function sendJson(response, statusCode, body) {
  const payload = JSON.stringify(body);
  response.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload)
  });
  response.end(payload);
}

function sendError(response, statusCode, code, message) {
  sendJson(response, statusCode, { error: { code, message } });
}

function statusForError(error) {
  if (error?.code === 'NOT_FOUND') return 404;
  if (error?.code === 'FORBIDDEN') return 403;
  if (error?.code === 'UNAUTHENTICATED' || error?.code === 'INVALID_CREDENTIALS') return 401;
  if (error?.code === 'EMAIL_TAKEN') return 409;
  if (error?.code === 'SOLD_OUT' || error?.code === 'INVALID_STATE'
    || error?.code === 'INVALID_TRANSITION' || error?.code === 'PAYMENT_DECLINED'
    || error?.code === 'ALREADY_CANCELLED' || error?.code === 'NOT_SOLD_OUT'
    || error?.code === 'ALREADY_ON_WAITLIST' || error?.code === 'OFFER_EXPIRED'
    || error?.code === 'BOOKING_EXPIRED' || error?.code === 'EVENT_STARTED'
    || error?.code === 'REFUND_FAILED' || error?.code === 'DUPLICATE_CHECKIN') return 409;
  if (error?.code === 'VALIDATION' || error?.code === 'INVALID') return 400;
  return 500;
}

function registerApiRoutes(router, eventService, bookingService, waitlistService, authService, checkinService, tokenSecret) {
  registerAuthRoutes(router, authService, tokenSecret);
  registerCheckinRoutes(router, checkinService, tokenSecret);
  router.get('/openapi.json', async () => {
    const specificationPath = path.resolve(defaultPublicDir, '..', 'openapi.json');
    return JSON.parse(await fs.readFile(specificationPath, 'utf8'));
  });
  router.post('/api/events', async (request, context) => {
    const user = requireRole('organizer')(request, tokenSecret);
    return eventService.create(context.body, user.id);
  });
  router.post('/api/events/:id/tiers', async (request, context) => {
    const user = requireRole('organizer')(request, tokenSecret);
    return eventService.addTier(context.params.id, context.body, user.id);
  });
  router.post('/api/events/:id/publish', async (request, context) => {
    const user = requireRole('organizer')(request, tokenSecret);
    return eventService.publish(context.params.id, user.id);
  });
  router.post('/api/events/:id/unpublish', async (request, context) => {
    const user = requireRole('organizer')(request, tokenSecret);
    return eventService.unpublish(context.params.id, user.id);
  });
  router.get('/api/organizer/events', async (request) => {
    const user = requireRole('organizer')(request, tokenSecret);
    return eventService.listOwned(user.id);
  });
  router.get('/api/events/:id', async (request, context) => eventService.get(context.params.id));
  router.get('/api/events', async (request, context) => {
    const query = new URL(request.url ?? '/', 'http://localhost').searchParams;
    const criteria = {};
    for (const key of ['q', 'city', 'from', 'to']) {
      if (query.has(key)) criteria[key] = query.get(key);
    }
    if (query.has('maxPriceCents')) criteria.maxPriceCents = Number(query.get('maxPriceCents'));
    if (query.has('onlyAvailable')) {
      const value = query.get('onlyAvailable');
      if (value !== 'true' && value !== 'false') {
        throw new DomainError('VALIDATION', 'onlyAvailable must be true or false');
      }
      criteria.onlyAvailable = value === 'true';
    }
    return eventService.search(criteria, query.get('sortBy') ?? 'date');
  });
  router.post('/api/bookings', async (request, context) => {
    const user = requireRole('attendee')(request, tokenSecret);
    return bookingService.book({ ...context.body, userId: user.id });
  });
  router.get('/api/bookings', async (request) => {
    const user = requireRole('attendee')(request, tokenSecret);
    return bookingService.listForUser(user.id);
  });
  router.get('/api/bookings/:reference', async (request, context) => {
    const user = requireRole('attendee')(request, tokenSecret);
    return bookingService.get(context.params.reference, user.id);
  });
  router.get('/api/bookings/:reference/refund-preview', async (request, context) => {
    const user = requireRole('attendee')(request, tokenSecret);
    return bookingService.refundPreview(context.params.reference, user.id);
  });
  router.post('/api/bookings/:reference/pay', async (request, context) => {
    const user = requireRole('attendee')(request, tokenSecret);
    return bookingService.pay(context.params.reference, user.id, context.body ?? {});
  });
  router.post('/api/bookings/:reference/cancel', async (request, context) => {
    const user = requireRole('attendee')(request, tokenSecret);
    return bookingService.cancel(context.params.reference, user.id);
  });
  router.post('/api/waitlist', async (request, context) => {
    const user = requireRole('attendee')(request, tokenSecret);
    return waitlistService.join({ ...context.body, userId: user.id });
  });
  router.get('/api/waitlist/offers', async (request) => {
    const user = requireRole('attendee')(request, tokenSecret);
    return waitlistService.listForUser(user.id);
  });
  router.post('/api/waitlist/offers/:id/accept', async (request, context) => {
    const user = requireRole('attendee')(request, tokenSecret);
    return waitlistService.accept(context.params.id, user.id);
  });
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    let data = '';
    request.setEncoding('utf8');
    request.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1_000_000) {
        reject(new Error('Request body is too large'));
        request.destroy();
      }
    });
    request.on('end', () => {
      if (data.trim() === '') {
        resolve(null);
        return;
      }
      try {
        resolve(JSON.parse(data));
      } catch {
        reject(new SyntaxError('Request body must be valid JSON'));
      }
    });
    request.on('error', reject);
  });
}

function safeFilePath(publicDir, pathname) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const candidate = path.resolve(publicDir, `.${decodedPath}`);
  const relative = path.relative(publicDir, candidate);
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    return null;
  }
  return candidate;
}

async function serveStatic(response, publicDir, pathname) {
  const filePath = safeFilePath(publicDir, pathname === '/' ? '/index.html' : pathname);
  if (!filePath) {
    sendError(response, 404, 'NOT_FOUND', 'File not found');
    return;
  }
  try {
    const stats = await fs.stat(filePath);
    if (!stats.isFile()) throw new Error('Not a file');
    response.writeHead(200, {
      'content-type': contentTypes.get(path.extname(filePath).toLowerCase()) ?? 'application/octet-stream',
      'content-length': stats.size
    });
    createReadStream(filePath).pipe(response);
  } catch {
    sendError(response, 404, 'NOT_FOUND', 'File not found');
  }
}

export function createApp({
  router = createRouter(),
  publicDir = defaultPublicDir,
  repository,
  eventService,
  bookingService,
  waitlistService,
  authService,
  checkinService,
  tokenSecret = process.env.JWT_SECRET,
  ticketTokenSecret = process.env.TICKET_TOKEN_SECRET,
  services,
  clock,
  bookingHoldMs,
  offerDurationMs,
  rateLimits,
  paymentGateway
} = {}) {
  const dataRepository = repository ?? createMemoryRepository();
  const serviceSet = services ?? createServices(dataRepository, {
    ...(clock ? { clock } : {}),
    ...(bookingHoldMs !== undefined ? { bookingHoldMs } : {}),
    ...(offerDurationMs !== undefined ? { offerDurationMs } : {}),
    ticketTokenSecret,
    ...(paymentGateway ? { paymentGateway } : {})
  });
  const events = eventService ?? serviceSet.events;
  const bookings = bookingService ?? serviceSet.bookings;
  const waitlist = waitlistService ?? serviceSet.waitlist;
  const checkin = checkinService ?? serviceSet.checkin;
  const auth = authService ?? createAuthService(dataRepository, { secret: tokenSecret });
  registerApiRoutes(router, events, bookings, waitlist, auth, checkin, tokenSecret);
  router.get('/health', (_request, _context) => ({ status: 'ok' }));
  const limits = {
    login: createRateLimiter(rateLimits?.login ?? { limit: 10, windowMs: 15 * 60 * 1000 }),
    checkin: createRateLimiter(rateLimits?.checkin ?? { limit: 30, windowMs: 60 * 1000 })
  };

  return async function app(request, response) {
    applySecurityHeaders(response);
    try {
      const url = new URL(request.url ?? '/', 'http://localhost');
      if (request.method === 'POST'
        && (url.pathname === '/api/auth/login' || url.pathname === '/api/checkin')) {
        const limiter = url.pathname === '/api/auth/login' ? limits.login : limits.checkin;
        const ip = request.socket?.remoteAddress ?? 'unknown';
        if (!limiter.consume(ip)) {
          sendError(response, 429, 'RATE_LIMITED', 'Too many attempts. Please try again later.');
          return;
        }
      }
      let body = null;
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        try {
          body = await readJson(request);
        } catch (error) {
          sendError(response, 400, 'BAD_JSON', error instanceof Error ? error.message : 'Bad JSON');
          return;
        }
      }

      const match = router.match(request.method ?? 'GET', url.pathname);
      if (match) {
        const result = await match.handler(request, {
          params: match.params,
          body
        });
        if (!response.writableEnded) sendJson(response, 200, result);
        return;
      }

      if (url.pathname.startsWith('/api/')) {
        sendError(response, 404, 'NOT_FOUND', 'API route not found');
        return;
      }
      await serveStatic(response, publicDir, url.pathname);
    } catch (error) {
      if (!response.writableEnded) {
        const statusCode = statusForError(error);
        const code = error?.code ?? 'INTERNAL_ERROR';
        sendError(response, statusCode, code, statusCode === 500 ? 'Internal server error' : error.message);
      }
    }
  };
}
