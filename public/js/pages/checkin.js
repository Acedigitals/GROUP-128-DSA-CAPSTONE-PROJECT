import { checkInTicket, listEvents } from '../api.js';
import { el } from '../ui.js';
import { getSessionUser, getToken } from '../session.js';

const form = document.querySelector('#checkin-form');
const eventSelect = document.querySelector('#event-id');
const status = document.querySelector('#checkin-status');

async function load() {
  if (!getToken()) {
    status.replaceChildren(
      document.createTextNode('Log in with a staff account to check in tickets. '),
      el('a', { href: '/login.html', textContent: 'Go to login' })
    );
    return;
  }
  if (getSessionUser()?.role !== 'staff') {
    status.textContent = 'This page is only available to staff accounts.';
    return;
  }

  try {
    const events = await listEvents();
    eventSelect.replaceChildren(
      el('option', { value: '', textContent: 'Select an event' }),
      ...events.map((event) => el('option', {
        value: event.id,
        textContent: `${event.title} · ${event.city}`
      }))
    );
    form.hidden = false;
    status.textContent = events.length ? 'Ready to check in tickets.' : 'No published events are available.';
  } catch (error) {
    status.textContent = error.message;
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  status.textContent = 'Checking ticket...';
  try {
    const data = new FormData(form);
    const result = await checkInTicket({
      eventId: data.get('eventId'),
      code: data.get('code').trim()
    });
    status.textContent = `Admitted ticket ${result.bookingReference} at ${result.checkedInAt}.`;
    form.reset();
  } catch (error) {
    status.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

load();
