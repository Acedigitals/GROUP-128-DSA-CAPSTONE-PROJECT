import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const projectRoot = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
export const defaultDatabasePath = path.join(projectRoot, 'data', 'ticketing.sqlite');
const schemaPath = fileURLToPath(new URL('./schema.sql', import.meta.url));

function ensureColumn(database, table, column, definition) {
  const columns = database.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some((entry) => entry.name === column)) {
    database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function upgradeBookingStatuses(database) {
  const definition = database.prepare(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'bookings'"
  ).get()?.sql ?? '';
  if (definition.includes("'REFUNDED'") && definition.includes("'CHECKED_IN'")) return;

  const columns = new Set(database.prepare('PRAGMA table_info(bookings)').all().map((entry) => entry.name));
  const expression = (column, fallback) => columns.has(column) ? column : fallback;
  database.exec('BEGIN IMMEDIATE');
  try {
    database.exec('ALTER TABLE bookings RENAME TO bookings_legacy');
    database.exec(`
      CREATE TABLE bookings (
        id TEXT PRIMARY KEY,
        reference TEXT NOT NULL UNIQUE,
        event_id TEXT NOT NULL REFERENCES events(id),
        tier_id TEXT NOT NULL REFERENCES ticket_tiers(id),
        user_id TEXT NOT NULL REFERENCES users(id),
        quantity INTEGER NOT NULL CHECK (quantity >= 1 AND quantity <= 10),
        total_cents INTEGER NOT NULL CHECK (total_cents >= 0),
        status TEXT NOT NULL CHECK (status IN ('PENDING', 'PAID', 'CANCELLED', 'REFUNDED', 'CHECKED_IN')),
        created_at TEXT NOT NULL,
        expires_at TEXT,
        paid_at TEXT,
        cancelled_at TEXT,
        expired_at TEXT,
        refund_cents INTEGER NOT NULL DEFAULT 0 CHECK (refund_cents >= 0),
        refunded_at TEXT,
        checked_in_at TEXT
      )
    `);
    database.exec(`
      INSERT INTO bookings (
        id, reference, event_id, tier_id, user_id, quantity, total_cents, status,
        created_at, expires_at, paid_at, cancelled_at, expired_at, refund_cents, refunded_at, checked_in_at
      )
      SELECT id, reference, event_id, tier_id, user_id, quantity, total_cents, status,
        created_at, ${expression('expires_at', 'NULL')}, ${expression('paid_at', 'NULL')},
        ${expression('cancelled_at', 'NULL')}, ${expression('expired_at', 'NULL')},
        ${expression('refund_cents', '0')}, ${expression('refunded_at', 'NULL')},
        ${expression('checked_in_at', 'NULL')}
      FROM bookings_legacy
    `);
    database.exec('DROP TABLE bookings_legacy');
    database.exec('COMMIT');
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

export function createDatabase(filename = process.env.DB_PATH ?? defaultDatabasePath) {
  if (filename !== ':memory:') mkdirSync(path.dirname(filename), { recursive: true });
  const database = new DatabaseSync(filename);
  database.exec(readFileSync(schemaPath, 'utf8'));
  database.exec('PRAGMA foreign_keys = ON');
  ensureColumn(database, 'users', 'email', 'TEXT');
  ensureColumn(database, 'users', 'password_hash', 'TEXT');
  ensureColumn(database, 'users', 'role', "TEXT NOT NULL DEFAULT 'attendee' CHECK (role IN ('attendee', 'organizer', 'staff'))");
  ensureColumn(database, 'events', 'organizer_id', 'TEXT REFERENCES users(id)');
  upgradeBookingStatuses(database);
  ensureColumn(database, 'bookings', 'expires_at', 'TEXT');
  ensureColumn(database, 'bookings', 'expired_at', 'TEXT');
  ensureColumn(database, 'bookings', 'refund_cents', 'INTEGER NOT NULL DEFAULT 0 CHECK (refund_cents >= 0)');
  ensureColumn(database, 'bookings', 'refunded_at', 'TEXT');
  ensureColumn(database, 'bookings', 'checked_in_at', 'TEXT');
  database.exec(`
    UPDATE bookings
    SET expires_at = strftime('%Y-%m-%dT%H:%M:%fZ', created_at, '+10 minutes')
    WHERE status = 'PENDING' AND expires_at IS NULL
  `);
  database.exec('CREATE INDEX IF NOT EXISTS bookings_status_expiry ON bookings(status, expires_at)');
  database.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users(email) WHERE email IS NOT NULL');
  return database;
}
