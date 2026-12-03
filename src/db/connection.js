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

export function createDatabase(filename = process.env.DB_PATH ?? defaultDatabasePath) {
  if (filename !== ':memory:') mkdirSync(path.dirname(filename), { recursive: true });
  const database = new DatabaseSync(filename);
  database.exec(readFileSync(schemaPath, 'utf8'));
  database.exec('PRAGMA foreign_keys = ON');
  ensureColumn(database, 'users', 'email', 'TEXT');
  ensureColumn(database, 'users', 'password_hash', 'TEXT');
  ensureColumn(database, 'users', 'role', "TEXT NOT NULL DEFAULT 'attendee' CHECK (role IN ('attendee', 'organizer', 'staff'))");
  ensureColumn(database, 'events', 'organizer_id', 'TEXT REFERENCES users(id)');
  database.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users(email) WHERE email IS NOT NULL');
  return database;
}
