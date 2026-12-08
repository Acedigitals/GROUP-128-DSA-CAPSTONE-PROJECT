# Event Ticketing and Booking: Course Capstone

**Organizers publish events. Attendees buy tickets. Staff check people in with QR codes.**

This repository contains a full-stack event ticketing platform built over nine weekly Build sessions. The project explores three difficult problems: preventing ticket overselling, applying refunds consistently, and offering released seats to waitlisted attendees.

## Contributors

- **Olawale isreal feranmi** — Team lead
- **Taribo Samuel Nyeduko** — Member
- **Ugwuoke Jennifer Chizaram** — Member
- **Chiemenam Maureen Nkechinyere** — Member
- **Excellence Aderibigbe** — Member
- **Oladosu Dorcas Oluwabusayomi** — Member
- **Akunna Chiemelie Andrew** — Member
- **Jennifer Ishaya** — Member
- **Yusuf Ibrohim IKeolapo** — Member
- **Akinade Emmanuel** — Member

## The three hard problems

1. **Overselling.** One ticket is left and fifty people press Buy at the same moment. Exactly one of them must get it.
2. **Refunds.** When someone cancels, how much money goes back depends on how close the event is, and the seats must be released exactly once.
3. **Waitlists.** When an event is sold out and a seat frees up, the person who has waited longest is offered it, for a limited time, and then it passes to the next person.

## Current functionality

| Role | What they can do |
|---|---|
| **Organizer** | Create events, add ticket tiers, publish or unpublish events, and list their own events. Event editing and organizer booking lists are not implemented. |
| **Attendee** | Browse and search events, book tickets, use mock payment, cancel and receive a policy-based simulated refund, join waitlists, accept offers, and view their own tickets and paid-ticket QR codes. |
| **Staff** | Select an event and check in a paid ticket using its signed code. The page accepts pasted code or input from a scanner that types like a keyboard; it does not use a camera. Staff-to-event assignments are not implemented. |

The project has a website (HTML, CSS, JavaScript), a JavaScript API, and a SQLite database. Payments and refunds are simulated; no real money moves.

## How the course works

Every Build session has four steps:

1. **Gap lesson.** Your instructor teaches the things you have not been taught yet but need for this build.
2. **Prompt and build.** You give your AI tool a clear description of the milestone and the rules, and let it write a first draft.
3. **Review.** You read the code, run it, and decide what is wrong. You fix it, and you tell the AI why it was wrong.
4. **Ship.** You commit on a branch named `build-N`, open a pull request into `main`, and merge it.

**The AI writing the code is not the skill being graded.** The skill is knowing what to ask for, and knowing whether what came back is correct.

### The AI log

Keep a file called `docs/ai-log.md`. For every important prompt, write:

- what you asked,
- what came back,
- what was wrong with it (or "nothing"), and what you changed.

You will add at least one entry in every build. It counts toward your grade.

## The nine Build classes

The capstone is built in nine Build classes, one milestone each. Every class follows the same four steps: a short gap lesson, prompt and build, review, ship. The full list of what each class delivers and when it is done is in [docs/milestones.md](docs/milestones.md).

| Build | Class | You deliver | New ideas taught first |
| --- | --- | --- | --- |
| 1 | Domain core in the terminal | Events, ticket tiers, bookings with a capacity rule, a first-in-first-out waitlist, fast lookup by reference | Running Node, modules, `Map`, classes, errors, money as whole cents, Big O |
| 2 | Search, sorting and the first tests | Search, filter and sort events with your own merge sort, the backlog as user stories, the first automated tests | `node:test`, pure functions, comparators, stability, user stories and acceptance criteria |
| 3 | Architecture, state machine and server skeleton | A layered design, the booking life cycle as a state machine, a web server with `/health` and static files | HTTP requests and responses, status codes, routers, state machines, diagrams |
| 4 | A working REST API (in memory) | Create, publish, search, book, pay (mock) and cancel through an API | `async`/`await`, dependency injection, repositories, REST design |
| 5 | SQLite and the overselling fix | Data in SQLite, and the last-ticket problem reproduced and then fixed | SQL, atomic updates, constraints, parameterised queries, concurrency |
| 6 | Frontend on mock data | Browse, filter, view an event, choose tickets, check out with a countdown, mock card payment | The DOM, forms, ES modules in the browser, accessibility basics |
| 7 | Login, roles and a connected app | Signup and login, three roles, private data, the website talking to the real API | `fetch`, password hashing, tokens, authentication versus authorization |
| 8 | Refunds, waitlist, expiry and a real test suite | A refund policy, cancelling, waitlist offers with a time limit, unpaid bookings that expire, a debugging exercise | A controllable clock in tests, boundary cases, testing concurrency, debugging method, scheduled jobs |
| 9 | QR check-in, CI and security | Signed QR tickets, staff check-in, forged and repeated scans rejected, security headers, rate limiting, tests on every push, a demo-ready project | Signing versus encrypting, GitHub Actions, security headers, secrets |

The three hard problems arrive where you would expect: overselling in Build 5, and refunds and waitlists in Build 8.

For every Build class, work on a branch named `build-N` (for example `build-2`), open a pull request into `main`, and merge it.

## Stack

- **Frontend:** HTML, CSS, JavaScript (no framework)
- **Backend:** Node.js 22.13 or newer, JavaScript API
- **Database:** SQLite
- **Tests:** Node's built-in test runner
- No npm package installation is required. The QR encoder is vendored locally; no external QR service is used. Check your Node version with `node --version`.

## Run the current application

### 1. Install Node.js and get the project

Install Node.js 22.13 or newer from [nodejs.org](https://nodejs.org/). npm is included with Node.js. Then clone the repository and enter its folder:

```bash
git clone https://github.com/Acedigitals/GROUP-128-DSA-CAPSTONE-PROJECT.git
cd GROUP-128-DSA-CAPSTONE-PROJECT
node --version
npm test
```

The version command should report v22.13.0 or newer. The test command runs the automated test suite. No `npm install` is needed because the project has no npm package dependencies.

### 2. Set local secrets and start the server

The server needs two different secrets, each at least 32 characters. Generate them in the terminal you will use to run the server, and keep that terminal open. These are local development secrets, not production credentials.

**Windows PowerShell:**

```powershell
$env:JWT_SECRET = (node -p "require('node:crypto').randomBytes(32).toString('hex')").Trim()
$env:TICKET_TOKEN_SECRET = (node -p "require('node:crypto').randomBytes(32).toString('hex')").Trim()
npm start
```

**macOS or Linux (Bash):**

```bash
export JWT_SECRET="$(node -p 'require("node:crypto").randomBytes(32).toString("hex")')"
export TICKET_TOKEN_SECRET="$(node -p 'require("node:crypto").randomBytes(32).toString("hex")')"
npm start
```

The server prints its port when it starts. By default, open [http://localhost:3000](http://localhost:3000). To use another port if 3000 is already in use, stop the server and restart with `PORT=3001 npm start` (macOS/Linux) or `$env:PORT = '3001'; npm start` (PowerShell).

### 3. Try the application in your browser

1. Open [http://localhost:3000/login.html](http://localhost:3000/login.html), create an account using a valid email and a password of at least eight characters, and select **Organizer**.
2. Open [http://localhost:3000/organizer.html](http://localhost:3000/organizer.html). Create an event with a future date and time. In the event card, add a ticket tier with a whole-number price in naira and a capacity, then publish the event.
3. Return to `/login.html`, create another account, and select **Attendee**. Go to the home page, open the event, choose a ticket tier and quantity, and complete the mock payment. No real payment is made.
4. Open [http://localhost:3000/tickets.html](http://localhost:3000/tickets.html) to view your paid ticket and QR code. You can show the QR code or copy its signed code.
5. Create or log in to an account with the **Staff** role, then open [http://localhost:3000/checkin.html](http://localhost:3000/checkin.html). Select the event and enter the ticket code. The page accepts pasted text or input from a scanner that types like a keyboard; it does not use a device camera. A ticket cannot be checked in twice.

Use separate accounts for the organizer, attendee, and staff steps. The signup form allows anyone to select any of these roles for this course project; a production system should restrict creation of privileged accounts.

### Database and reset

On first start, the app creates its SQLite database at `data/ticketing.sqlite` and initializes or upgrades its schema. The database is local and persists when you stop or restart the server. You can set `DB_PATH` to use a different database file.

To erase the local accounts, events, and tickets and start with a fresh database, stop the server first, then remove only `data/ticketing.sqlite` from the project root:

**Windows PowerShell:**

```powershell
Remove-Item .\data\ticketing.sqlite
```

**macOS or Linux:**

```bash
rm data/ticketing.sqlite
```

The app will create a new empty database the next time it starts. This permanently deletes the data in that database file.

### Troubleshooting

| Problem | What to try |
|---|---|
| `node` or `npm` is not recognized | Install Node.js 22.13 or newer, then open a new terminal. |
| Startup says a secret is missing or too short | Set both secrets in the same terminal before running `npm start`; each must be at least 32 characters. |
| Startup says the secrets must be different | Generate a new `TICKET_TOKEN_SECRET` value; it must not match `JWT_SECRET`. |
| Port 3000 is already in use | Set `PORT` to another available port (for example, 3001) and open that port's localhost address. |
| A page says login is required or the role is wrong | Sign up or log in with the account role required for that page: organizer, attendee, or staff. |

## Course exercise: Build 1 terminal demo

This is the original Build 1 domain-core exercise, not the finished web application described above. It runs booking rules in the terminal; the website, API, and SQLite database were added in later builds.

### 1. Check Node

```bash
node --version      # must print v22.13.0 or higher
```

If it is lower, install the current LTS from https://nodejs.org and open a new terminal.

### 2. Get the code

```bash
git clone https://github.com/Acedigitals/GROUP-128-DSA-CAPSTONE-PROJECT.git
cd GROUP-128-DSA-CAPSTONE-PROJECT
```

There is nothing to `npm install`; the project has no npm package dependencies.

### 3. Run the demo

```bash
npm run demo
```

You should see Ada book 2 of 3 seats, Bayo refused for asking for 2 when only 1 is left (`SOLD_OUT`), the event sell out, two people join the waitlist, a booking found by its reference, and Ada's cancellation freeing seats so the waitlist shows who is next. The reference code and ids change on every run. That is expected.

### 4. Run the benchmark

```bash
npm run benchmark
```

It looks up 500 bookings among 100,000, once with `Array.find` and once with `Map.get`. The exact times depend on your computer, but the Map should be hundreds of times faster. Open `scripts/benchmark-lookup.js`, double `BOOKINGS`, and run it again. Which number grows, and which stays flat?

### 5. Read the code

Read in this order:

1. `src/domain/errors.js`: one error type with a code, such as `SOLD_OUT`.
2. `src/domain/ids.js`: ids and booking references.
3. `src/domain/inventory.js`: tiers, seats left, and the booking rules.
4. `src/domain/waitlistQueue.js`: a first-in-first-out queue built from a linked list.
5. `scripts/demo.js`: how the pieces are used together.

### If something goes wrong

| You see | Do this |
|---|---|
| `command not found: node` | Install Node (step 1). |
| `SyntaxError: Cannot use import statement` or an unknown-option error | Your Node is too old. Upgrade to 22.13 or higher. |
| `Cannot find module` | You are in the wrong folder. Run `pwd` and `cd` into the project root, where `package.json` is. |

### Your Build 1 task

Follow the "Done when" list in [docs/build-1.md](docs/build-1.md). Work on a branch called `build-1`, add your first entry to `docs/ai-log.md`, and open a pull request into `main`.

## Documents

- [docs/milestones.md](docs/milestones.md): the nine Builds at a glance, with a glossary.
- [docs/build-1.md](docs/build-1.md) to [docs/build-9.md](docs/build-9.md): one file per Build, with its deliverables and its user stories with acceptance criteria.
- [docs/user-stories.md](docs/user-stories.md): the product backlog and the definition of done.
- [docs/api-examples.md](docs/api-examples.md): example API requests and Build 9 setup notes.
- [docs/security-checklist.md](docs/security-checklist.md): security controls and demo limitations.
- [docs/ai-log.md](docs/ai-log.md): prompts, implementation notes, corrections, and validation history.

## Rules of the road

- Work on a branch called `build-N`, open a pull request, merge to `main`. Do not push straight to `main`.
- Never commit secrets, passwords or `.env` files.
- Money is stored as whole numbers of the smallest unit (kobo or cents), never as decimals.
- You are responsible for every line of your project, including the lines the AI wrote.

## Project layout

```
src/domain/       core event, booking, search, and state-machine rules
src/services/     application and business workflows
src/repositories/ in-memory and SQLite data access
src/db/           SQLite schema, connection, and migrations
src/http/         HTTP application, router, and security headers
src/routes/       authentication and check-in route handlers
src/jobs/         scheduled expiry and maintenance work
src/lib/          clocks, tokens, rate limiting, and payment helpers
public/           browser pages, styles, and JavaScript modules
scripts/          demos, seed tools, benchmark, and oversell exercise
test/             automated tests using node:test
docs/             build requirements, user stories, API, and security docs
```
