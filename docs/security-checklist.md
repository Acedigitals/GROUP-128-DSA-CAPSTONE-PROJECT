# Security checklist

- [ ] Store passwords only as per-password scrypt hashes; never log or return passwords.
- [ ] Keep `JWT_SECRET` and `TICKET_TOKEN_SECRET` separate, random, and at least 32 characters. Set them in the environment; never commit `.env` or real secrets.
- [ ] Ticket codes contain only a booking reference and issue time, signed with HMAC-SHA256. Treat the code like a ticket and do not share it publicly.
- [ ] Require a staff bearer token for check-in. Confirm the event and paid booking in the database; reject invalid, cancelled, refunded, and already checked-in tickets.
- [ ] Use a single conditional SQLite update to admit only one simultaneous scan.
- [ ] Rate-limit login and check-in attempts per client IP. Do not trust caller-supplied forwarding headers in this direct-server setup.
- [ ] Send a restrictive Content Security Policy, `X-Content-Type-Options: nosniff`, and a strict referrer policy; keep executable page scripts external.
- [ ] Run `npm test` locally and rely on the CI workflow for every push and pull request.
- [ ] Payments and refunds are simulated by the mock gateway; no real payment processing is configured.

The QR encoder is vendored locally at `public/js/qr.js` under its MIT license; no package or external service is used. Each paid ticket's QR encodes only its signed booking token, which contains no name or email.
