import {
  addTicketTier,
  createEvent,
  listOrganizerEvents,
  publishEvent,
  unpublishEvent
} from '../api.js';
import { el, formatDate, formatPrice } from '../ui.js';
import { clearSession, getToken, getSessionUser } from '../session.js';

const eventForm = document.querySelector('#event-form');
const eventFormStatus = document.querySelector('#event-form-status');
const status = document.querySelector('#organizer-status');
const eventList = document.querySelector('#organizer-events');

function setFormLoading(form, loading, label) {
  const button = form.querySelector('button[type="submit"]');
  button.disabled = loading;
  button.textContent = loading ? 'Please wait...' : label;
}

function tierForm(event) {
  return el('form', { className: 'tier-create-form stack-form', onsubmit: async (submitEvent) => {
    submitEvent.preventDefault();
    const form = submitEvent.currentTarget;
    const feedback = form.querySelector('[data-form-status]');
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    feedback.textContent = 'Adding ticket tier...';
    try {
      const data = new FormData(form);
      const price = Number(data.get('priceNaira'));
      if (!Number.isSafeInteger(price) || price < 0) throw new Error('Price must be a whole amount in naira');
      await addTicketTier(event.id, {
        name: data.get('name'),
        priceCents: price * 100,
        capacity: Number(data.get('capacity'))
      });
      form.reset();
      await render();
    } catch (error) {
      feedback.textContent = error.message;
      button.disabled = false;
    }
  } }, [
    el('h3', { textContent: 'Add a ticket tier' }),
    el('label', { for: `tier-name-${event.id}`, textContent: 'Tier name' }),
    el('input', { id: `tier-name-${event.id}`, name: 'name', required: '' }),
    el('label', { for: `tier-price-${event.id}`, textContent: 'Price (₦, whole naira)' }),
    el('input', { id: `tier-price-${event.id}`, name: 'priceNaira', type: 'number', min: '0', step: '1', required: '' }),
    el('label', { for: `tier-capacity-${event.id}`, textContent: 'Capacity' }),
    el('input', { id: `tier-capacity-${event.id}`, name: 'capacity', type: 'number', min: '1', step: '1', required: '' }),
    el('button', { className: 'button button-secondary', type: 'submit', textContent: 'Add tier' }),
    el('p', { className: 'status', 'data-form-status': '', role: 'status' })
  ]);
}

function renderEvent(event) {
  const tiers = event.tiers.map((tier) => el('li', {
    textContent: `${tier.name} · ${formatPrice(tier.priceCents)} · ${tier.available} of ${tier.capacity} available`
  }));
  const action = event.status === 'PUBLISHED'
    ? el('button', {
      className: 'button button-secondary',
      type: 'button',
      textContent: 'Unpublish',
      onclick: async () => runEventAction(event.id, unpublishEvent)
    })
    : el('button', {
      className: 'button',
      type: 'button',
      textContent: 'Publish',
      disabled: event.tiers.length === 0 ? '' : undefined,
      onclick: async () => runEventAction(event.id, publishEvent)
    });
  return el('article', { className: 'card organizer-event-card' }, [
    el('div', { className: 'event-card-top' }, [
      el('h2', { textContent: event.title }),
      el('span', { className: event.status === 'PUBLISHED' ? 'availability' : 'sold-out', textContent: event.status })
    ]),
    el('p', { className: 'muted', textContent: `${event.city} · ${event.venue} · ${formatDate(event.date)}` }),
    el('ul', { className: 'tier-list' }, tiers),
    tierForm(event),
    action
  ]);
}

async function runEventAction(eventId, action) {
  status.textContent = 'Updating event...';
  try {
    await action(eventId);
    await render();
  } catch (error) {
    status.textContent = error.message;
  }
}

async function render() {
  if (!getToken()) {
    status.replaceChildren(
      document.createTextNode('Log in with an organizer account to manage events. '),
      el('a', { href: '/login.html', textContent: 'Go to login' })
    );
    return;
  }
  if (getSessionUser()?.role !== 'organizer') {
    status.textContent = 'This dashboard is only available to organizer accounts.';
    eventForm.hidden = true;
    return;
  }
  status.textContent = 'Loading your events...';
  try {
    const events = await listOrganizerEvents();
    eventList.replaceChildren(...events.map(renderEvent));
    status.textContent = events.length ? `${events.length} event${events.length === 1 ? '' : 's'}` : 'You have not created any events yet.';
  } catch (error) {
    status.textContent = error.message;
  }
}

eventForm.addEventListener('submit', async (submitEvent) => {
  submitEvent.preventDefault();
  eventFormStatus.textContent = '';
  setFormLoading(eventForm, true, 'Create draft event');
  try {
    const data = new FormData(eventForm);
    const date = new Date(data.get('date'));
    if (Number.isNaN(date.getTime())) throw new Error('Choose a valid event date and time');
    await createEvent({
      title: data.get('title'),
      city: data.get('city'),
      venue: data.get('venue'),
      date: date.toISOString()
    });
    eventForm.reset();
    await render();
  } catch (error) {
    eventFormStatus.textContent = error.message;
  } finally {
    setFormLoading(eventForm, false, 'Create draft event');
  }
});

document.querySelector('#logout').addEventListener('click', () => {
  clearSession();
  location.assign('/login.html');
});

render();
