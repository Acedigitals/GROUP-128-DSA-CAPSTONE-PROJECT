import { cancelBooking, listMyBookings } from '../api.js';
import { el, formatPrice } from '../ui.js';
import { clearSession, getToken } from '../session.js';

const list = document.querySelector('#ticket-list');
const status = document.querySelector('#tickets-status');
const logout = document.querySelector('#logout');

function ticketCard(booking) {
  const actions = [];
  if (booking.status === 'PENDING') {
    actions.push(el('button', {
      className: 'button button-secondary',
      type: 'button',
      textContent: 'Cancel booking',
      onclick: async () => {
        status.textContent = 'Cancelling booking...';
        try {
          await cancelBooking(booking.reference);
          await render();
        } catch (error) {
          status.textContent = error.message;
        }
      }
    }));
  }
  return el('article', { className: 'card ticket-card' }, [
    el('div', { className: 'event-card-top' }, [
      el('h2', { textContent: booking.eventTitle }),
      el('span', { className: 'availability', textContent: booking.status })
    ]),
    el('p', { textContent: `${booking.tierName} · ${booking.quantity} ticket${booking.quantity === 1 ? '' : 's'}` }),
    el('p', { textContent: `Reference: ${booking.reference}` }),
    el('p', { className: 'price', textContent: formatPrice(booking.totalCents) }),
    el('div', { className: 'action-row' }, actions)
  ]);
}

async function render() {
  if (!getToken()) {
    status.replaceChildren(
      document.createTextNode('Log in to see your tickets. '),
      el('a', { href: '/login.html', textContent: 'Go to login' })
    );
    return;
  }
  status.textContent = 'Loading your tickets...';
  try {
    const bookings = await listMyBookings();
    list.replaceChildren(...bookings.map(ticketCard));
    status.textContent = bookings.length ? `${bookings.length} booking${bookings.length === 1 ? '' : 's'}` : 'You have no bookings yet.';
  } catch (error) {
    status.textContent = error.message;
  }
}

logout.addEventListener('click', () => {
  clearSession();
  location.assign('/login.html');
});

render();
