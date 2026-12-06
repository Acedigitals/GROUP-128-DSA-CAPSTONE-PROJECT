# Event Ticketing architecture

This document describes the project as it exists at the end of Build 8. The
application is a plain JavaScript ES-module project for Node.js 22.13 or
newer. It uses a SQLite repository, a role-protected REST API, and a browser
frontend connected to the API.

## Project structure

```text
src/
├── config.js                         PORT configuration
├── server.js                         Node HTTP server entry point
├── routes/
│   └── auth.js                        signup, login, and current-user routes
├── repositories/
│   ├── memory.js                     async in-memory repository for tests
│   └── sqlite.js                     async SQLite repository
├── db/
│   ├── connection.js                 SQLite connection and schema setup
│   └── schema.sql                    relational constraints
├── services/
│   ├── authService.js                account and login use cases
│   ├── eventService.js               event rules and search use cases
│   ├── bookingService.js             booking, cancellation and payment use cases
│   ├── seatService.js                seat release and waitlist promotion
│   ├── waitlistService.js            queue entries and timed offers
│   └── index.js                      service composition
├── jobs/
│   └── maintenance.js                unpaid booking and offer expiry
├── lib/
│   ├── password.js                   scrypt password hashes
│   ├── token.js                      signed, expiring HS256 tokens
│   ├── clock.js                      injectable system clock
│   └── mockPaymentGateway.js         mock charge and refund adapter
├── domain/
│   ├── errors.js                     DomainError and error codes
│   ├── refundPolicy.js                time-based refund calculation
│   ├── ids.js                        secure IDs and booking references
│   ├── waitlistQueue.js              linked-list FIFO queue
│   ├── inventory.js                  events, tiers, bookings, and waitlists
│   ├── sorting.js                    stable merge sort
│   ├── eventSearch.js                pure event filtering and sorting
│   └── bookingStateMachine.js        booking lifecycle rules
└── http/
    ├── guards.js                      bearer authentication and role checks
    ├── router.js                     method and parameter route matching
    └── app.js                        HTTP responses and static files

public/
├── index.html                         event search and browsing
├── event.html                         event details and checkout
├── login.html                         signup and login
├── tickets.html                       attendee's bookings
├── organizer.html                     organizer event dashboard
├── css/styles.css                     shared responsive styles
└── js/
    ├── api.js                         fetch-based API client
    ├── session.js                     browser session token storage
    └── pages/                         page controllers

scripts/
├── demo.js                            Build 1 terminal demonstration
├── benchmark-lookup.js                Map versus Array.find benchmark
├── seed.js                            repeat-safe SQLite seed script
└── oversell-demo.js                   concurrent last-seat demonstration

test/
├── build-2.test.js                    domain and search tests
├── build-3.test.js                    state machine, router, and HTTP tests
├── build-4.test.js                    API booking and payment tests
├── build-8.test.js                    refund, expiry and waitlist tests
├── build-7.test.js                    authentication and authorization tests
├── event-api-extra.test.js            event viewing and unpublishing tests
└── oversell.test.js                   concurrent SQLite reservation test

data/
└── ticketing.sqlite                   persistent SQLite database
```

## Layers and current request flow

```mermaid
flowchart TD
  Browser[Browser or HTTP client] --> Server[src/server.js]
  Server --> App[src/http/app.js]
  App --> Router[src/http/router.js]
  Router --> Health[GET /health]
  App --> Static[public/index.html and other public files]
  App --> OpenAPI[openapi.json]
  App --> Errors[JSON error responses]
  App --> Guards[src/http/guards.js]
  Guards --> Auth[src/services/authService.js]
  App --> Routes[API routes]
  Routes --> Services[Application services]
  Services --> Rules[src/domain rules]
  Services --> Repository[Async SQLite repository]
  Rules --> Inventory[src/domain/inventory.js]
  Rules --> Search[src/domain/eventSearch.js]
  Rules --> StateMachine[src/domain/bookingStateMachine.js]
  Repository --> Store[(SQLite database)]
```

- **HTTP entry point (`src/server.js`)** starts `node:http` with the configured
  port; it may start the server but may not contain business rules.
- **HTTP application and routes (`src/http/app.js` and `router.js`)** parse
  requests, match methods and `:params`, serve `public/`, and format responses.
  `src/http/guards.js` verifies bearer tokens and enforces roles before
  protected handlers run.
- **Application services (`src/services/`)** coordinate API use cases and call
  domain rules and repositories; authentication, event ownership, and booking
  ownership are checked server-side.
- **Domain rules (`src/domain/`)** validate input and enforce inventory,
  searching, sorting, queue, error, and booking-state rules; they must not
  depend on HTTP.
- **Repository/data (`src/repositories/sqlite.js`)** provides async account,
  event, tier, and booking operations over SQLite. It does not own business
  policy.
  The memory repository remains available for isolated tests, and the server
  uses SQLite through `src/server.js`.
- **Database (`src/db/`)** owns the schema, foreign keys, uniqueness rules and
  ticket-inventory constraints. Last-seat reservation uses one atomic
  conditional `UPDATE` and the changed-row count. All repository SQL uses
  placeholders for values.

## Data model

```mermaid
erDiagram
  EVENT ||--o{ TICKET_TIER : has
  EVENT ||--o{ BOOKING : receives
  EVENT ||--o{ WAITLIST_ENTRY : queues
  USER ||--o{ EVENT : organizes
  TICKET_TIER ||--o{ BOOKING : contains
  TICKET_TIER ||--o{ WAITLIST_ENTRY : queues
  USER ||--o{ WAITLIST_ENTRY : joins
  WAITLIST_ENTRY ||--o| WAITLIST_OFFER : receives
  EVENT {
    string id
    string organizer_id
    string title
    string city
    string venue
    string date
    string status
  }
  TICKET_TIER {
    string id
    string event_id
    string name
    integer capacity
    integer sold
    integer available
    integer price_cents
  }
  BOOKING {
    string id
    string reference
    string event_id
    string tier_id
    string user_id
    integer quantity
    integer total_cents
    string status
    integer refund_cents
    string expires_at
  }
  WAITLIST_ENTRY {
    string id
    string event_id
    string tier_id
    string user_id
    integer quantity
    string status
    string joined_at
  }
  WAITLIST_OFFER {
    string id
    string entry_id
    string status
    string offered_at
    string expires_at
  }
  USER ||--o{ BOOKING : makes
  USER {
    string id
    string name
    string email
    string password_hash
    string role
  }
```

### Current data behavior

- The server opens the SQLite database at `data/ticketing.sqlite`; the
  repository data survives closing and reopening the database.
- Events begin as `DRAFT` and become `PUBLISHED` through the event service.
- Ticket tiers store money as whole `priceCents` and track `capacity`, `sold`,
  and `available`.
- The Build 1 domain store uses `Map` for events and bookings, while the
  SQLite repository stores events, tiers, users, and bookings in tables.
- Build 7 stores normalized email addresses, scrypt password hashes, and one
  of the `attendee`, `organizer`, or `staff` roles in SQLite. Passwords are
  never returned by the API.
- Protected API requests use expiring HS256 bearer tokens signed with the
  `JWT_SECRET` environment variable. The server requires this secret to be at
  least 32 characters when it starts.
- New events store their organizer ID. Organizer routes only allow the owner
  to manage an event. Attendees can list, view, pay, or cancel only their own
  bookings; another user's booking is reported as `NOT_FOUND`.
- Build 8 waitlist entries and timed offers are stored in SQLite. An active
  offer reserves seats by increasing the tier's `sold` count; accepting turns
  that reservation into a pending booking without reserving those seats twice.
- Booking creation records an `expiresAt` (ten minutes by default); paid bookings are
  excluded from expiry. Cancellation and maintenance first compare-and-set
  the booking status, then release seats once and promote the waitlist.
- Paid cancellation uses the event start time to calculate a 100%, 50%, or
  0% mock refund. A refund greater than zero moves the booking to `REFUNDED`;
  a zero-refund cancellation ends in `CANCELLED`.
- Booking creation rejects events that are not `PUBLISHED`.
- SQLite booking statuses include `PENDING`, `PAID`, `CANCELLED`, and
  `REFUNDED`. Expired unpaid bookings are marked `CANCELLED` with `expiredAt`
  so later payment attempts return `BOOKING_EXPIRED`.

## Booking life cycle

```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> paid
  pending --> cancelled
  paid --> checked_in
  paid --> refunded
  paid --> cancelled
  cancelled --> [*]
  refunded --> [*]
  checked_in --> [*]
```

The lifecycle is represented as data in
`src/domain/bookingStateMachine.js`. `canTransition(from, to)` returns whether
a move is allowed, while `assertTransition(from, to)` throws a
`DomainError` with `INVALID_TRANSITION` for an illegal move. `cancelled`,
`refunded`, and `checked_in` are final states.

The SQLite repository uses the uppercase status values in the data model. The
state machine provides the lowercase lifecycle contract; Build 8 uses its
transitions alongside repository compare-and-set updates for cancellation and
payment.

## HTTP behavior delivered through Build 8

| Request | Current result |
|---|---|
| `GET /` | Serves `public/index.html` |
| `GET /health` | Returns `{"status":"ok"}` |
| `POST /api/auth/signup` | Creates an account and returns a signed token |
| `POST /api/auth/login` | Verifies credentials and returns a signed token |
| `GET /api/auth/me` | Returns the current account |
| `POST /api/events` | Organizer creates an owned draft event |
| `POST /api/events/:id/tiers` | Event owner adds a ticket tier |
| `GET /api/events/:id` | Views an event |
| `POST /api/events/:id/publish` | Event owner publishes an event |
| `POST /api/events/:id/unpublish` | Event owner returns event to draft status |
| `GET /api/events` | Searches published events |
| `GET /api/organizer/events` | Lists the current organizer's events |
| `POST /api/bookings` | Attendee creates a pending booking |
| `GET /api/bookings` | Lists the current attendee's bookings |
| `GET /api/bookings/:reference` | Views an owned booking |
| `POST /api/bookings/:reference/pay` | Owner pays with the mock gateway |
| `GET /api/bookings/:reference/refund-preview` | Owner previews the policy refund |
| `POST /api/bookings/:reference/cancel` | Owner cancels a pending or paid booking; paid bookings receive the policy refund |
| `POST /api/waitlist` | Attendee joins a sold-out tier in FIFO order |
| `GET /api/waitlist/offers` | Lists the attendee's waitlist offers |
| `POST /api/waitlist/offers/:id/accept` | Accepts an active offer and creates a pending booking |
| `GET /openapi.json` | Returns the OpenAPI specification |
| Unknown `/api/...` path | JSON `404` with `{ "error": { "code", "message" } }` |
| Invalid JSON request body | JSON `400` with the same error shape |
| Missing public file | JSON `404` |
| Path attempting to escape `public/` | Rejected with JSON `404` |

All unexpected server errors return a generic JSON `500` response. Stack
traces are not sent to clients.

The server runs the maintenance job every 30 seconds. The job expires unpaid
holds and waitlist offers using the injected clock. The default unpaid hold
is 10 minutes and the default offer window is 15 minutes.

The browser stores the bearer token and sends it in the `Authorization`
header for protected API requests. The static pages themselves remain
publicly accessible; authorization is enforced by API guards, not by hiding
links in the frontend.

## Build 5 concurrency behavior

`reserveSeats()` in `src/repositories/sqlite.js` executes one conditional
`UPDATE`:

```sql
UPDATE ticket_tiers
SET sold = sold + ?
WHERE id = ? AND event_id = ? AND sold + ? <= capacity
```

If SQLite reports zero changed rows, the repository throws `SOLD_OUT`.
The Build 5 demo and test send 50 concurrent booking attempts after one
setup booking has left one seat available. Exactly one attempt succeeds, 49
return `SOLD_OUT`, and the final sold count remains within capacity.

The current automated suite does not include a server-restart persistence
test; persistence has been verified by closing and reopening the database.
