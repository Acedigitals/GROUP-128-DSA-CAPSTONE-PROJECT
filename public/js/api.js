import { getToken } from './session.js';

async function request(path, { method = 'GET', body, authenticated = true } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  const token = authenticated ? getToken() : null;
  if (token) headers.authorization = `Bearer ${token}`;

  const response = await fetch(path, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });

  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error('The server returned an invalid response');
  }
  if (!response.ok) {
    const error = new Error(result?.error?.message ?? 'The request failed');
    error.code = result?.error?.code ?? 'REQUEST_FAILED';
    error.status = response.status;
    throw error;
  }
  return result;
}

export function signup(details) {
  return request('/api/auth/signup', { method: 'POST', body: details, authenticated: false });
}

export function login(credentials) {
  return request('/api/auth/login', { method: 'POST', body: credentials, authenticated: false });
}

export function getCurrentUser() {
  return request('/api/auth/me');
}

export function listEvents(criteria = {}, sortBy = 'date') {
  const query = new URLSearchParams();
  for (const key of ['q', 'city', 'from', 'to', 'maxPriceCents', 'onlyAvailable']) {
    if (criteria[key] !== undefined) query.set(key, String(criteria[key]));
  }
  query.set('sortBy', sortBy);
  return request(`/api/events?${query}`);
}

export function getEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}`);
}

export function createBooking(details) {
  return request('/api/bookings', { method: 'POST', body: details });
}

export function pay(reference, options = {}) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/pay`, {
    method: 'POST',
    body: options
  });
}

export function cancelBooking(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/cancel`, { method: 'POST' });
}

export function getRefundPreview(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/refund-preview`);
}

export function listMyBookings() {
  return request('/api/bookings');
}

export function getMyBooking(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}`);
}

export function joinWaitlist(details) {
  return request('/api/waitlist', { method: 'POST', body: details });
}

export function listMyWaitlistOffers() {
  return request('/api/waitlist/offers');
}

export function acceptWaitlistOffer(offerId) {
  return request(`/api/waitlist/offers/${encodeURIComponent(offerId)}/accept`, { method: 'POST' });
}

export function checkInTicket(details) {
  return request('/api/checkin', { method: 'POST', body: details });
}

export function createEvent(details) {
  return request('/api/events', { method: 'POST', body: details });
}

export function addTicketTier(eventId, details) {
  return request(`/api/events/${encodeURIComponent(eventId)}/tiers`, {
    method: 'POST',
    body: details
  });
}

export function publishEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/publish`, { method: 'POST' });
}

export function unpublishEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/unpublish`, { method: 'POST' });
}

export function listOrganizerEvents() {
  return request('/api/organizer/events');
}
