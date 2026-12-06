import {
  acceptWaitlistOffer,
  cancelBooking,
  getRefundPreview,
  listMyBookings,
  listMyWaitlistOffers,
  pay
} from '../api.js';
import { el, formatPrice } from '../ui.js';
import { clearSession, getToken } from '../session.js';

const list = document.querySelector('#ticket-list');
const status = document.querySelector('#tickets-status');
const offers = document.querySelector('#waitlist-offers');
const logout = document.querySelector('#logout');
let countdownTimers = [];

function createTicketQr(code, reference) {
  if (typeof window.qrcode !== 'function') {
    throw new Error('The local ticket QR encoder could not be loaded.');
  }
  const qr = window.qrcode(0, 'M');
  qr.addData(code);
  qr.make();

  const moduleCount = qr.getModuleCount();
  const quietZone = 4;
  const cellSize = 6;
  const dimension = (moduleCount + quietZone * 2) * cellSize;
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser cannot render ticket QR codes.');

  canvas.width = dimension;
  canvas.height = dimension;
  canvas.className = 'ticket-qr';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', `QR code for booking ${reference}`);

  context.fillStyle = '#fff';
  context.fillRect(0, 0, dimension, dimension);
  context.fillStyle = '#000';
  for (let row = 0; row < moduleCount; row += 1) {
    for (let column = 0; column < moduleCount; column += 1) {
      if (qr.isDark(row, column)) {
        context.fillRect(
          (column + quietZone) * cellSize,
          (row + quietZone) * cellSize,
          cellSize,
          cellSize
        );
      }
    }
  }
  return canvas;
}

function clearCountdowns() {
  for (const timer of countdownTimers) clearInterval(timer);
  countdownTimers = [];
}

function ticketCard(booking) {
  const actions = [];
  const ticketCode = booking.status === 'PAID' && booking.ticketCode
    ? [
      el('p', { className: 'muted', textContent: 'Show this QR code to staff, or use the copyable code below:' }),
      createTicketQr(booking.ticketCode, booking.reference),
      el('code', { className: 'ticket-code', textContent: booking.ticketCode })
    ]
    : [];
  if (booking.status === 'PENDING') {
    actions.push(el('button', {
      className: 'button',
      type: 'button',
      textContent: 'Pay with mock payment',
      onclick: async (event) => {
        const button = event.currentTarget;
        button.disabled = true;
        status.textContent = 'Processing payment...';
        try {
          const paid = await pay(booking.reference);
          await render();
          status.textContent = `Payment complete. Booking ${paid.reference} is confirmed.`;
        } catch (error) {
          status.textContent = error.message;
          button.disabled = false;
        }
      }
    }));
  }
  if (booking.status === 'PENDING' || booking.status === 'PAID') {
    actions.push(el('button', {
      className: 'button button-secondary',
      type: 'button',
      textContent: 'Cancel booking',
      onclick: async () => {
        try {
          const preview = await getRefundPreview(booking.reference);
          const message = `Cancel this booking? Refund: ${formatPrice(preview.refundCents)} (${preview.percentage}%).`;
          if (!window.confirm(message)) return;
          status.textContent = 'Cancelling booking...';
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
    ...ticketCode,
    el('div', { className: 'action-row' }, actions)
  ]);
}

function offerCard(offer) {
  const countdown = el('p', { className: 'countdown', role: 'timer' });
  const active = offer.status === 'OFFERED';
  const updateCountdown = () => {
    const seconds = Math.max(0, Math.ceil((Date.parse(offer.expiresAt) - Date.now()) / 1000));
    countdown.textContent = seconds > 0
      ? `Offer expires in ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
      : 'Offer expired';
  };
  if (active) {
    updateCountdown();
    countdownTimers.push(setInterval(updateCountdown, 1000));
  } else {
    countdown.textContent = offer.status.toLowerCase();
  }
  const actions = active ? [el('button', {
    className: 'button',
    type: 'button',
    textContent: 'Accept offer',
    onclick: async () => {
      try {
        await acceptWaitlistOffer(offer.id);
        await render();
      } catch (error) {
        status.textContent = error.message;
        await render();
      }
    }
  })] : [];
  return el('article', { className: 'card ticket-card' }, [
    el('h3', { textContent: `${offer.eventTitle} · ${offer.tierName}` }),
    el('p', { textContent: `${offer.quantity} ticket${offer.quantity === 1 ? '' : 's'}` }),
    countdown,
    el('div', { className: 'action-row' }, actions)
  ]);
}

async function render() {
  clearCountdowns();
  if (!getToken()) {
    status.replaceChildren(
      document.createTextNode('Log in to see your tickets. '),
      el('a', { href: '/login.html', textContent: 'Go to login' })
    );
    return;
  }
  status.textContent = 'Loading your tickets...';
  try {
    const [bookings, myOffers] = await Promise.all([listMyBookings(), listMyWaitlistOffers()]);
    list.replaceChildren(...bookings.map(ticketCard));
    offers.replaceChildren(...myOffers.map(offerCard));
    status.textContent = bookings.length
      ? `${bookings.length} booking${bookings.length === 1 ? '' : 's'}`
      : 'You have no bookings yet.';
  } catch (error) {
    status.textContent = error.message;
  }
}

logout.addEventListener('click', () => {
  clearSession();
  location.assign('/login.html');
});

render();
