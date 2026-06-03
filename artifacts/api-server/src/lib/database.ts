/**
 * database.ts — SQLite database module
 *
 * PACKAGE: better-sqlite3
 *   A fast, synchronous SQLite library for Node.js.
 *   "Synchronous" means database calls return a result immediately
 *   (no need for callbacks or Promises for the SQL itself).
 *   We still wrap everything in async functions so the rest of the
 *   bot code can use await consistently.
 *
 * WHY SQLITE?
 *   SQLite stores everything in a single file (database.db).
 *   No separate server process is needed — perfect for a Telegram bot.
 */

import Database from "better-sqlite3";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { logger } from "./logger";

// ─── Resolve the database file path ──────────────────────────────────────────
// __dirname is not available in ESM, so we derive it from import.meta.url.
// The database.db file will be created at:
//   artifacts/api-server/database.db
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = path.resolve(__dirname, "../../database.db");

// ─── Open the database ───────────────────────────────────────────────────────
// better-sqlite3 opens (or creates) the file at DB_PATH automatically.
// { verbose: ... } logs every SQL statement to the console in development.
const db = new Database(DB_PATH, {
  verbose: process.env.NODE_ENV === "development"
    ? (sql) => logger.debug({ sql }, "SQLite")
    : undefined,
});

// ─── Performance setting ─────────────────────────────────────────────────────
// WAL (Write-Ahead Logging) makes reads and writes faster and safer.
db.pragma("journal_mode = WAL");

// ─── Create the users table ───────────────────────────────────────────────────
/**
 * SQL: CREATE TABLE IF NOT EXISTS users (...)
 *
 * CREATE TABLE       → makes a new table (like a spreadsheet with columns)
 * IF NOT EXISTS      → skip silently if the table already exists (safe to run on every startup)
 * user_id INTEGER    → stores Telegram's numeric user ID (e.g. 123456789)
 * PRIMARY KEY        → each row is uniquely identified by user_id (no duplicates allowed)
 * first_name TEXT    → the user's Telegram first name
 * username TEXT      → the user's @handle (can be NULL if they have none)
 * joined_at TEXT     → stores date/time as an ISO string (e.g. "2025-06-01T12:00:00.000Z")
 *
 * HOW DUPLICATE PREVENTION WORKS:
 *   PRIMARY KEY on user_id means SQLite will reject any INSERT that uses
 *   an existing user_id with a UNIQUE constraint error.
 *   We use INSERT OR IGNORE (see saveUser below) which silently skips
 *   the insert if the user_id already exists — no error, no duplicate.
 */
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    user_id   INTEGER PRIMARY KEY,
    first_name TEXT    NOT NULL,
    username   TEXT,
    joined_at  TEXT    NOT NULL
  )
`);

logger.info({ path: DB_PATH }, "SQLite database ready");

// ─── Types ───────────────────────────────────────────────────────────────────
export interface UserRecord {
  user_id: number;
  first_name: string;
  username: string | null;
  joined_at: string;
}

// ─── saveUser ─────────────────────────────────────────────────────────────────
/**
 * Saves a new user to the database.
 * If the user already exists, does nothing (no duplicate, no error).
 *
 * SQL: INSERT OR IGNORE INTO users (user_id, first_name, username, joined_at)
 *      VALUES (?, ?, ?, ?)
 *
 * INSERT INTO users  → add a new row to the users table
 * OR IGNORE          → if user_id already exists (PRIMARY KEY conflict), skip silently
 * VALUES (?, ?, ?, ?) → the four ? placeholders are filled with real values at runtime
 *                       (this prevents SQL injection attacks)
 *
 * Returns true if the user was newly inserted, false if they already existed.
 */
export async function saveUser(
  userId: number,
  firstName: string,
  username: string | undefined | null,
): Promise<boolean> {
  try {
    const stmt = db.prepare(`
      INSERT OR IGNORE INTO users (user_id, first_name, username, joined_at)
      VALUES (?, ?, ?, ?)
    `);

    const result = stmt.run(
      userId,
      firstName,
      username ?? null,          // store NULL if no @username
      new Date().toISOString(),  // e.g. "2025-06-01T12:34:56.789Z"
    );

    // result.changes is 1 if a row was inserted, 0 if it was ignored
    return result.changes === 1;
  } catch (err) {
    logger.error({ err, userId }, "Failed to save user");
    return false;
  }
}

// ─── getUserCount ──────────────────────────────────────────────────────────────
/**
 * Returns the total number of registered users.
 *
 * SQL: SELECT COUNT(*) AS total FROM users
 *
 * SELECT             → read data from the table (does not modify anything)
 * COUNT(*)           → counts every row in the table
 * AS total           → names the result column "total" so we can access it as row.total
 * FROM users         → which table to count from
 *
 * .get() returns a single row as an object: { total: 42 }
 */
export async function getUserCount(): Promise<number> {
  try {
    const row = db.prepare("SELECT COUNT(*) AS total FROM users").get() as { total: number };
    return row.total;
  } catch (err) {
    logger.error({ err }, "Failed to get user count");
    return 0;
  }
}

// ─── userExists ────────────────────────────────────────────────────────────────
/**
 * Checks whether a user is already in the database.
 *
 * SQL: SELECT user_id FROM users WHERE user_id = ?
 *
 * WHERE user_id = ?  → only return the row where user_id matches our value
 *                       (without WHERE, SELECT would return ALL rows)
 * .get()             → returns the first matching row, or undefined if none found
 *
 * We use this to decide whether to show "Welcome back!" vs saving a new user.
 */
export async function userExists(userId: number): Promise<boolean> {
  try {
    const row = db.prepare("SELECT user_id FROM users WHERE user_id = ?").get(userId);
    return row !== undefined;
  } catch (err) {
    logger.error({ err, userId }, "Failed to check user existence");
    return false;
  }
}
