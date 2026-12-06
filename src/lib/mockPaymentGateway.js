export function createMockPaymentGateway() {
  return {
    async charge({ amountCents, decline = false }) {
      if (!Number.isSafeInteger(amountCents) || amountCents < 0) {
        throw new TypeError('amountCents must be whole cents');
      }
      if (decline) return { success: false };
      return { success: true, amountCents };
    },
    async refund({ amountCents, bookingReference }) {
      if (!Number.isSafeInteger(amountCents) || amountCents < 0) {
        throw new TypeError('amountCents must be whole cents');
      }
      if (typeof bookingReference !== 'string' || bookingReference.trim() === '') {
        throw new TypeError('bookingReference must be a non-empty string');
      }
      return { success: true, amountCents, bookingReference };
    }
  };
}
