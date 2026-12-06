# Build 7-9 API examples

Start the server with two different private secrets, each at least 32 characters:

```powershell
$env:JWT_SECRET = "replace-this-with-a-long-random-secret-at-least-32-chars"
$env:TICKET_TOKEN_SECRET = "use-a-different-long-random-ticket-secret"
npm start
```

In another terminal, set the API URL:

```bash
BASE=http://localhost:3000
```

## 1. Sign up as an organizer

```bash
curl -X POST "$BASE/api/auth/signup" \
  -H "content-type: application/json" \
  -d '{"email":"organizer@example.test","password":"organizer-pass-123","role":"organizer"}'
```

Copy the returned `token` into `ORGANIZER_TOKEN`. The password is never
returned. Omit `role` during signup to create an attendee account.

## 2. Create an event, add a tier, and publish

```bash
curl -X POST "$BASE/api/events" \
  -H "content-type: application/json" \
  -H "authorization: Bearer $ORGANIZER_TOKEN" \
  -d '{"title":"Lagos Tech Meetup","city":"Lagos","venue":"Civic Hall","date":"2026-12-05T17:00:00Z"}'
```

Save the returned event `id` as `EVENT_ID`.

```bash
curl -X POST "$BASE/api/events/$EVENT_ID/tiers" \
  -H "content-type: application/json" \
  -H "authorization: Bearer $ORGANIZER_TOKEN" \
  -d '{"name":"General","priceCents":500000,"capacity":100}'

curl -X POST "$BASE/api/events/$EVENT_ID/publish" \
  -H "authorization: Bearer $ORGANIZER_TOKEN"
```

Organizers can list only their own events at `GET /api/organizer/events`.
Editing another organizer's event returns `FORBIDDEN`.

## 3. Search published events

```bash
curl "$BASE/api/events?q=tech&city=lagos&sortBy=date"
```

## 4. Sign up as an attendee

```bash
curl -X POST "$BASE/api/auth/signup" \
  -H "content-type: application/json" \
  -d '{"email":"attendee@example.test","password":"attendee-pass-123","role":"attendee"}'
```

Copy the returned `token` into `ATTENDEE_TOKEN`. Use
`GET /api/auth/me` with this bearer token to verify the current account.

## 5. Book and pay

Save the event tier `id` as `TIER_ID`.

```bash
curl -X POST "$BASE/api/bookings" \
  -H "content-type: application/json" \
  -H "authorization: Bearer $ATTENDEE_TOKEN" \
  -d "{\"eventId\":\"$EVENT_ID\",\"tierId\":\"$TIER_ID\",\"quantity\":2}"
```

Save the returned booking `reference` as `REFERENCE`.

```bash
curl -X POST "$BASE/api/bookings/$REFERENCE/pay" \
  -H "content-type: application/json" \
  -H "authorization: Bearer $ATTENDEE_TOKEN" \
  -d '{"decline":false}'
```

## 6. View or cancel your tickets

```bash
curl "$BASE/api/bookings" \
  -H "authorization: Bearer $ATTENDEE_TOKEN"

curl "$BASE/api/bookings/$REFERENCE" \
  -H "authorization: Bearer $ATTENDEE_TOKEN"

curl -X POST "$BASE/api/bookings/$REFERENCE/cancel" \
  -H "authorization: Bearer $ATTENDEE_TOKEN"
```

An attendee requesting another attendee's booking receives `NOT_FOUND`.
Protected requests require `Authorization: Bearer <token>`; an `x-user-id`
header is not accepted.

## 7. Preview a refund and cancel

The preview returns whole-cent values and uses the event's start time. Confirm
the cancellation only after showing the returned amount to the attendee.

```bash
curl "$BASE/api/bookings/$REFERENCE/refund-preview" \
  -H "authorization: Bearer $ATTENDEE_TOKEN"

curl -X POST "$BASE/api/bookings/$REFERENCE/cancel" \
  -H "authorization: Bearer $ATTENDEE_TOKEN"
```

The mock policy refunds 100% at least seven days before the event, 50% from
two days up to (but not including) seven days, and 0% inside two days.
Cancelling a paid booking releases the seats once. Refunds are simulated;
the project does not move real money.

## 8. Join a sold-out tier waitlist

```bash
curl -X POST "$BASE/api/waitlist" \
  -H "content-type: application/json" \
  -H "authorization: Bearer $ATTENDEE_TOKEN" \
  -d "{\"eventId\":\"$EVENT_ID\",\"tierId\":\"$TIER_ID\",\"quantity\":1}"
```

The quantity is optional and defaults to one. Joining a tier that has seats
left returns `NOT_SOLD_OUT`; joining the same tier twice while already waiting
or holding an offer returns `ALREADY_ON_WAITLIST`.

List your offers, then accept an active offer before its `expiresAt`:

```bash
curl "$BASE/api/waitlist/offers" \
  -H "authorization: Bearer $ATTENDEE_TOKEN"

curl -X POST "$BASE/api/waitlist/offers/OFFER_ID/accept" \
  -H "authorization: Bearer $ATTENDEE_TOKEN"
```

An accepted offer becomes a pending booking with its own ten-minute payment
hold. Expired offers release their held seats and pass the offer to the next
attendee in FIFO order.

## 9. Timed maintenance

The server runs booking and waitlist-offer expiry checks every 30 seconds.
The default booking hold is ten minutes; the default waitlist offer window is
15 minutes. Tests call the maintenance job directly with an injected clock.

## 10. Staff check-in

Only a staff account can check in a ticket. Create one with the `staff` role,
then copy its bearer token from the signup response. For every paid booking,
`GET /api/bookings` includes a signed `ticketCode` containing only the booking
reference and issue time. Paste that code into `/checkin.html`, choose the
event, and submit it. The API request has this shape:

```bash
curl -X POST "$BASE/api/checkin" \
  -H "content-type: application/json" \
  -H "authorization: Bearer $STAFF_TOKEN" \
  -d "{\"eventId\":\"$EVENT_ID\",\"code\":\"$TICKET_CODE\"}"
```

A valid paid ticket is admitted once. A forged, cancelled, refunded, or
wrong-event code returns `INVALID`; a repeated scan returns
`DUPLICATE_CHECKIN` and includes the first check-in time. Login attempts are
limited to 10 per 15 minutes per IP; check-in attempts are limited to 30 per
minute per IP. The QR encoder requested for Build 9 is not present, so this
build currently uses copied ticket codes rather than QR images.
