# AI log

## Build 1: Domain core in the terminal

### Prompt 1: Build 1 domain implementation

- **What I asked:**
  I asked the AI to read `README.md` and `docs/build-1.md`, then create the Build 1 domain core in plain JavaScript ES modules for Node 22.13 or newer, with no outside packages. The requested work included:
  - a `DomainError` class with machine-readable error codes;
  - cryptographically generated IDs and readable booking references;
  - a linked-list FIFO queue with private fields and O(1) operations;
  - in-memory event, tier, booking, cancellation, lookup, and waitlist operations;
  - whole-cent money handling and input validation;
  - an event-ticketing demo;
  - a `Map.get` versus `Array.find` benchmark;
  - `"type": "module"` and `demo` and `benchmark` scripts in `package.json`.

- **What came back:**
  The AI created:
  - `package.json`;
  - `src/domain/errors.js`;
  - `src/domain/ids.js`;
  - `src/domain/waitlistQueue.js`;
  - `src/domain/inventory.js`;
  - `scripts/demo.js`;
  - `scripts/benchmark-lookup.js`.

  The implementation uses `Map` for events and bookings, a linked-list queue for waitlists, `node:crypto` for IDs, whole cents for prices, and `DomainError` codes such as `VALIDATION`, `NOT_FOUND`, `SOLD_OUT`, and `ALREADY_CANCELLED`.

- **What was wrong:**
  The first benchmark implementation created 100,000 complete bookings during setup and took too long to reach the lookup comparison. That setup measured cryptographic ID generation and domain object creation in addition to lookup performance.

- **What I changed:**
  I changed the benchmark to use prebuilt booking records in the store, so it measures lookup operations more directly. The benchmark also initially used 10,000 repetitions over 100,000 records, which caused an unnecessarily large number of `Array.find` comparisons. I reduced the repetitions to 100 while preserving the O(1) versus O(n) comparison.

### Prompt 2: Validation and review

- **What I asked:**
  I asked the AI to run the demo, run the benchmark, check JavaScript syntax, and verify the important inventory invariants: FIFO queue behavior, failed bookings leaving inventory and booking maps unchanged, booking lookup by reference, cancellation releasing seats, and double cancellation producing an error.

- **What came back:**
  The demo showed:
  - an event selling out;
  - a booking being refused with `SOLD_OUT`;
  - two people joining the waitlist;
  - a booking being cancelled;
  - the first waitlisted person being named.

  The invariant checks passed. Syntax checks passed. The final benchmark showed:

  ```text
  Map.get:     0.048 ms
  Array.find:  1355.694 ms
  Map lookup is O(1) on average; Array.find is O(n).
  ```

- **What was wrong:**
  Nothing remained wrong with the Build 1 implementation after the benchmark setup was corrected.

- **What I changed:**
  I recorded the validation results here and confirmed that the implementation satisfies the Build 1 requirements. One design choice remains explicit: cancelling a booking releases its seats but does not automatically create a booking for the waitlist. The demo dequeues and names the next person in line, matching the requested Build 1 story.

## Build 2: Event search, sorting and first tests

### Prompt 1: Build 2 implementation

- **What I asked:**
  I asked the AI to read `README.md`, `docs/user-stories.md`, `docs/build-2.md`, and all existing domain files, then add stable non-mutating merge sort, event publishing and summaries, pure event filtering and sorting, acceptance-criterion tests, and an `npm test` script without breaking Build 1.

- **What came back:**
  The AI added `src/domain/sorting.js`, `src/domain/eventSearch.js`, and `test/build-2.test.js`; extended `inventory.js` with publishing and summaries; added Build 2 event fields and draft/published state; and added the `test` script to `package.json`.

- **What was wrong:**
  The supplied S04 section said that three publishing criteria should be written in class, but it contained only a placeholder. Also, Build 1 bookings were marked `CONFIRMED`, while the Build 2 S06 criterion requires new bookings to be `PENDING`.

- **What I changed:**
  I documented three concrete S04 publishing criteria in `docs/build-2.md`, created a separate test for each criterion, and changed new bookings to `PENDING` while keeping cancellation valid for both pending and confirmed bookings. I also verified that the merge sort does not call `Array.prototype.sort`, that input lists remain unchanged, and that the original demo and benchmark still pass.

### Prompt 2: Build 2 review and release check

- **What I asked:**
  I asked the AI to review the complete codebase against the exact Build 1 and Build 2 requirements, run all required commands, check the test suite, and confirm whether the files were ready to push to GitHub.

- **What came back:**
  The AI confirmed that Build 1 was complete and that the Build 2 implementation covered the supplied S02, S03, S04, S05, S06, and S16 criteria. The initial review showed 17 passing tests, and the Build 1 demo and benchmark still worked.

- **What was wrong:**
  A real date-validation bug was found. JavaScript normalised invalid date-times such as `2026-02-30T17:00:00Z` instead of rejecting them. Both event creation and event search accepted this invalid date, even though the requirements say dates must be valid ISO dates and invalid dates must produce `VALIDATION`.

  The review also identified that the broader S04 story title mentions unpublishing, but the supplied Build 2 prompt and the three written S04 acceptance criteria only require publishing and hiding drafts. No `unpublishEvent` function was added because it was not part of the exact implementation request or written criteria.

- **What I changed:**
  I added strict calendar-date validation to `src/domain/inventory.js` and `src/domain/eventSearch.js`, including date-times. Invalid dates such as `2026-02-30T17:00:00Z` now throw a `DomainError` with code `VALIDATION`. I added regression tests for the invalid date-time case, reran the complete suite, and confirmed that all 17 tests pass. I also confirmed that `npm run demo`, `npm run benchmark`, and `git diff --check` pass.

  ## Build 3: Architecture, state machine and server skeleton

  ### Prompt 1: Build 3 implementation

  - **What I asked:**
    I asked the AI to read the project requirements and existing domain code, then add the layered architecture diagrams, booking state machine, HTTP router, static-file server, configuration, start script and Build 3 tests without changing the working Build 1/2 behavior.

  - **What came back:**
    The AI added the architecture documentation, explicit booking transitions, a parameter-aware router, a `node:http` application with `/health`, JSON error responses and safe static-file serving, a configurable server entry point, a public index file, and tests for the state machine, router and real HTTP requests.

  - **What was wrong:**
    Nothing remained wrong after review. The only implementation choice worth recording is that the Build 3 skeleton does not add business endpoints; it provides the requested health endpoint and infrastructure for later API builds.

  - **What I changed:**
    I ran the complete test suite, which passed all 22 tests, including the existing Build 1/2 tests. I also started the server on a temporary port and verified that `GET /health` returned HTTP 200 with `{"status":"ok"}`. The malformed JSON and unknown API tests confirmed that responses contain structured errors without stack traces.

  ### Prompt 2: Cross-build alignment review

  - **What I asked:**
    I asked the AI to check the complete repository against the Build 1, Build 2 and Build 3 requirements and run the relevant regression and server checks.

  - **What came back:**
    The tests, demo, benchmark, live health endpoint, static file serving, API 404 handling and traversal protection all worked.

  - **What was wrong:**
    Two small Build 3 alignment issues were identified during review: `canTransition` treated unknown states as validation errors instead of returning `false`, and requesting `/` did not serve the public index file.

  - **What I changed:**
    I changed `canTransition` to return `false` for unknown or unsupported transitions, while `assertTransition` consistently throws `INVALID_TRANSITION`. I also mapped `/` to `public/index.html` and added a regression assertion. The complete suite still passes all 22 tests.

    ## Build 4: Working REST API in memory

    ### Prompt 1: Build 4 implementation

    - **What I asked:**
      I asked the AI to read the Build 4 requirements, architecture, and existing source, then add an async in-memory repository, injected event and booking services, a mock payment gateway, REST routes, API examples, and real HTTP API tests without breaking Builds 1–3.

    - **What came back:**
      The project now has `src/repositories/memory.js`, event and booking services, a mock payment adapter, API routes for events, tiers, publishing, searching, booking, payment, and cancellation, Build 4 curl examples, and end-to-end tests that start a real server on a free port.

    - **What was wrong:**
      The first draft of the Build 4 test helper used asynchronous import syntax inside a non-async Promise callback. The first cancellation implementation also needed to enforce Build 4's unpaid-only rule rather than relying on the broader state machine transition list.

    - **What I changed:**
      I corrected the test helper to use a normal `node:http` import and changed paid bookings to be rejected when cancellation is requested. The API now keeps declined payments pending, checks booking ownership through `x-user-id`, and returns the shared JSON error shape.

    - **Validation:**
      `npm test` passes all 24 tests, including the existing Build 1–3 tests and the Build 4 real-server API tests.

## Build 5: SQLite and the overselling fix

### Prompt 1 and Prompt 2: SQLite migration and atomic inventory reservation

- **What I asked:**
  I asked the AI to move persistence from the in-memory repository to SQLite
  using `node:sqlite`, add relational constraints, seed data, reproduce the
  last-ticket race, and fix it with an atomic database update.

- **What came back:**
  The project now has a SQLite schema and connection module, an async SQLite
  repository with the same service-facing operations as the memory repository,
  a persistent server database, a repeat-safe seed script, an oversell demo,
  and a concurrency test.

- **What was wrong:**
  The initial SQLite repository update method constructed a dynamic SQL
  assignment list. Although its values were parameterised, this was
  unnecessary for the fixed booking fields and did not follow the prompt's
  strongest interpretation of avoiding query construction.

- **What I changed:**
  I replaced that dynamic update with three fixed parameterised statements.
  Seat reservation now uses one conditional `UPDATE` and checks its changed-row
  count; a failed update raises `SOLD_OUT`. I also updated the architecture
  documentation to describe SQLite persistence and the atomic reservation.

- **Validation:**
  `npm test` passes all 26 tests. `npm run oversell` reports 1 successful
  booking, 49 `SOLD_OUT` responses, and 2 seats sold including the setup
  booking. Syntax checks pass.

## Cross-build audit: Builds 1 to 5

- **What I checked:**
  I compared the Build 1–5 requirements, user stories, acceptance criteria,
  milestone notes, architecture, API examples, OpenAPI specification, source
  files, scripts, database schema, repositories, and tests. I also reviewed the
  Git status and milestone commit history.

- **What I ran:**
  - `npm test`
  - `npm run demo`
  - `npm run benchmark`
  - `npm run oversell`
  - `npm run seed`
  - JavaScript syntax checks and `git diff --check`
  - A live SQLite-backed server check for `/health`, `/`, `/docs.html`, and an
    unknown API route
  - A close-and-reopen database check for persistence

- **What passed:**
  The automated suite passed 26 tests with zero failures. The Build 1 demo
  showed sell-out, rejection, FIFO waitlist behavior, and cancellation. The
  lookup benchmark compared `Map.get()` with `Array.find()`. The Build 5
  oversell demo reported one successful booking, 49 `SOLD_OUT` responses, and
  two seats sold including the setup booking. The live server returned 200 for
  `/health`, `/`, and `/docs.html`, and 404 for an unknown API route.
  Closing and reopening SQLite preserved an inserted event.

- **What is aligned:**
  Builds 1–4 match their implemented requirements and have corresponding
  domain, HTTP, API, and state-machine tests. Build 5 has SQLite persistence,
  relational constraints, parameterized queries, an atomic conditional seat
  reservation, a concurrency test, a demo, and a seed script.

- **What remains unclear or unfinished:**
  The Build 5 test suite does not yet automate server-restart persistence.
  The booking service currently permits booking a `DRAFT` event because it
  checks the event and tier but not the event status; this should be resolved
  before claiming the published-event booking rule is complete. Build 1 queue
  and waitlist functions are demonstrated but do not each have dedicated
  automated tests. Authentication, refunds, expiry, persisted waitlists, QR
  check-in, CI, and security features belong to later builds and were not
  found in the current implementation.

  ## Build 6: Browser frontend on mock data

  - **What I checked:**
    I reviewed the Build 6 requirements, the new HTML pages, CSS, browser
    modules, mock data, API adapter, and the existing static-file server.

  - **What I ran:**
    - `node --check` for every new browser JavaScript module
    - `npm test`
    - A local server check for `/`, `/event.html?id=event-lagos-tech`, and the
      frontend module and stylesheet paths
    - Browser checks for event rendering, city filtering, sold-out tiers,
      booking, the checkout countdown, declined payment, retry, and successful
      payment
    - `git diff --check`

  - **What passed:**
    The browser lists three mock published events. City filtering reduced the
    list to the Abuja event. Event details show available and sold-out tiers;
    the sold-out VIP button is disabled. A booking opened checkout with a
    ten-minute countdown. A declined mock payment displayed
    `Payment was declined. You can try again.`, and retrying with the decline
    option cleared completed payment and showed the booking confirmation.
    Existing backend tests still pass all 26 tests.

  - **What remains unclear or unfinished:**
    Build 6 uses mock data only and does not call the real API. The countdown
    stops at zero but does not automatically release seats from mock data.
    The mock card field is required, but no card-number format validation was
    found in code. No browser test framework or automated DOM test suite was
    found in the repository.

## Build 7: Authentication, roles, and connected frontend

- **What I asked:**
  I asked for scrypt password hashes, expiring HS256 bearer tokens, signup,
  login and current-user routes, server-side role and ownership enforcement,
  a fetch-based frontend with login, attendee tickets and organizer pages,
  and tests for authentication and privacy.

- **What came back:**
  The API now creates accounts with a random-salt scrypt hash, issues and
  verifies HS256 tokens, and enforces attendee and organizer permissions on
  the server. SQLite and the in-memory repository support account lookup,
  event ownership, and attendee-owned booking lists. The browser uses bearer
  tokens for API calls and includes login/signup, my tickets, and organizer
  dashboard pages. API examples, OpenAPI, and architecture documentation were
  updated.

- **What was wrong:**
  Existing API tests and documentation still used the prior caller-supplied
  identity header, so they had to be changed to authenticate as real users.
  The existing SQLite database also had no email, password-hash, role, or
  event-owner columns; startup now performs additive migrations. An initial
  signup implementation referenced the wrong token-expiry variable and
  returned an internal error; that was corrected before the final test run.
  A concurrent duplicate-signup test also exposed that Node reports this
  SQLite constraint using a generic error code, so the repository now maps
  the exact email uniqueness violation to `EMAIL_TAKEN` and rethrows other
  database errors.

- **What I changed:**
  Added password hashing and verification, token signing and verification,
  auth service/routes, bearer guards, repository account and ownership
  operations, private booking endpoints, and organizer-owned event routes.
  Replaced the mock browser API with `fetch`, added session handling and the
  three requested pages, and removed the no-longer-used mock event data.
  Updated existing API tests to use bearer tokens and added Build 7 tests for
  password hashing, token algorithm and expiry checks, signup/login,
  authorization, booking privacy, SQLite persistence, and legacy schema
  migration.

- **Validation:**
  `npm test` passes all 33 tests. Changed JavaScript modules pass
  `node --check`; `openapi.json` parses and `git diff --check` passes. A live
  SQLite-backed browser check completed organizer signup, event creation,
  tier creation, publishing, attendee signup, booking, mock payment, and
  viewing the booking on the attendee's tickets page.

- **What remains or needs production consideration:**
  The supplied requirement allows public signup to select any of the three
  roles, so staff signup currently follows that requirement. A production
  system should restrict staff account creation to an invitation or
  administrator. Browser sessions are stored in `localStorage` and expire
  after one hour; refresh tokens and server-side revocation are not part of
  this build.

## Build 8: Refunds, waitlist offers, and booking expiry

- **What I asked:**
  I asked for a controllable clock, a refund policy with exact day boundaries,
  compare-and-set cancellation and one-time seat release, persistent FIFO
  waitlists with timed seat-holding offers, expiry of unpaid booking holds,
  browser flows, and focused tests.

- **What came back:**
  The application now calculates cancellation refunds, runs a maintenance
  job for unpaid bookings and offers, exposes attendee-protected waitlist
  routes, reserves inventory while an offer is active, and lets attendees
  accept offers from their tickets page. SQLite stores waitlist entries,
  offers, booking expiry, and refund metadata; the memory repository supports
  the same service behavior.

- **What was wrong and what I changed:**
  An initial in-memory FIFO tie-break sorted equal join timestamps by random
  UUID, which could give a later attendee the first offer. I changed the
  in-memory repository to retain insertion order and documented the debugging
  exercise in `docs/debugging-exercise.md`. I also normalized the SQLite
  waitlist-entry response to the same camelCase shape as the memory
  repository, and added a migration that upgrades existing Build 7 booking
  status constraints and fills expiry times for existing pending bookings.

- **Validation:**
  The final `npm test` run passes all 44 tests, including exact refund
  boundaries, repeat cancellation, FIFO seat holds and offer handoff, unpaid
  expiry, paid-booking preservation, and attendee-only waitlist access. The
  Build 8 behavior is exercised against both the memory and SQLite
  repositories. UI browser automation is not configured in this repository.

- **Unspecified defaults:**
  The Build 8 requirements do not give durations for booking holds or
  waitlist offers. I used a 10-minute booking hold (matching the existing
  Build 6 checkout countdown) and a 15-minute waitlist offer window. Both are
  injectable when creating services. The server checks for expirations every
  30 seconds.

## Build 9: Signed tickets, staff check-in, and security

- **What I asked:** Implement signed ticket codes, staff-only check-in with
  single-use concurrent handling, security headers, per-IP rate limits, CI,
  secret configuration, documentation, and the required tests.
- **What came back:** Ticket codes are HMAC-SHA256 signed with a dedicated
  environment secret and contain only a booking reference and issue time.
  Staff check-in verifies the code and event, then uses a conditional atomic
  SQLite update to admit one scan. Login and check-in have per-IP rate limits;
  security headers and a Node 22 GitHub Actions workflow were added.
- **What was wrong:** The Build 9 prompt expected the vendored
  `public/js/qr.js`, but it is absent from the workspace and Git history. The
  user confirmed it is unavailable and asked to ignore it. I did not invent or
  install a replacement encoder; the attendee page displays a signed code for
  staff to paste, so QR image rendering remains unfinished.
- **What I changed:** Added `.env.example` and `.gitignore` rules for secrets
  and local database files, added the staff check-in page and API, added
  migration support for checked-in bookings, removed the existing inline
  script from the API docs page, and updated API/security documentation.
- **Validation:** The Build 9 tests cover signed-token payload privacy and
  forgery, invalid and cancelled tickets, duplicate scans with the first-use
  time, role enforcement, simultaneous SQLite scans, rate limits, response
  security headers, and database migration. The final `npm test` run passes all
  53 tests, `node --check` passes for 55 JavaScript files, the OpenAPI paths and
  schemas validate, and `git diff --check` passes. These local checks ran on
  Node 24.21.0; the new GitHub Actions workflow is configured for Node 22 but
  has not yet run remotely.

### Build 9 follow-up: QR tickets

- **What I asked:** Complete QR image rendering while following the rule to use
  the local `public/js/qr.js` encoder without adding a package or putting
  personal data in the QR.
- **What came back:** A locally vendored, MIT-licensed QR encoder renders a
  code for each paid booking. The QR contains only the existing signed ticket
  token; the copyable code remains available for staff entry.
- **What changed:** Added the encoder and its license, loaded it as a local
  script on the tickets page, and rendered its matrix to an accessible canvas.
  Updated security and API docs to reflect that QR rendering is implemented.
