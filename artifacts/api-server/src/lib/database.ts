/**
 * database.ts — SQLite database module
 *
 * PACKAGE: better-sqlite3
 *   A fast, synchronous SQLite library for Node.js.
 *   "Synchronous" means database calls return a result immediately
 *   (no need for callbacks or Promises for the SQL itself).
 *   We still wrap exported functions in async so the rest of the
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
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = path.resolve(__dirname, "../../database.db");

// ─── Open the database ───────────────────────────────────────────────────────
const db = new Database(DB_PATH, {
  verbose:
    process.env.NODE_ENV === "development"
      ? (sql) => logger.debug({ sql }, "SQLite")
      : undefined,
});

// WAL mode makes reads and writes faster and safer under concurrent access.
db.pragma("journal_mode = WAL");

// ─── Create the users table ───────────────────────────────────────────────────
/**
 * CREATE TABLE IF NOT EXISTS → safe to run on every startup; skips if already exists.
 *
 * Columns:
 *   user_id     INTEGER PRIMARY KEY  — Telegram's numeric user ID, no duplicates
 *   first_name  TEXT NOT NULL        — required Telegram first name
 *   username    TEXT                 — optional @handle (NULL if none)
 *   joined_at   TEXT NOT NULL        — ISO timestamp string, e.g. "2025-06-01T12:00:00.000Z"
 *   referrer_id INTEGER              — user_id of the person who referred this user (NULL if none)
 *   referrals   INTEGER DEFAULT 0   — how many users this person has referred
 *   points      INTEGER DEFAULT 0   — reward points earned through referrals (10 per referral)
 */
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    user_id     INTEGER PRIMARY KEY,
    first_name  TEXT    NOT NULL,
    username    TEXT,
    joined_at   TEXT    NOT NULL,
    referrer_id INTEGER,
    referrals   INTEGER NOT NULL DEFAULT 0,
    points      INTEGER NOT NULL DEFAULT 0
  )
`);

// ─── Column migrations ────────────────────────────────────────────────────────
/**
 * SQLite does not support ALTER TABLE … ADD COLUMN IF NOT EXISTS.
 * The standard workaround is to attempt each ALTER TABLE inside a try/catch:
 *   - If the column already exists, SQLite throws "duplicate column name" → we ignore it.
 *   - If the column is new, it is added immediately.
 *
 * This runs on every startup and is safe to run multiple times.
 */
const columnMigrations: string[] = [
  "ALTER TABLE users ADD COLUMN referrer_id INTEGER",
  "ALTER TABLE users ADD COLUMN referrals   INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE users ADD COLUMN points      INTEGER NOT NULL DEFAULT 0",
];

for (const sql of columnMigrations) {
  try {
    db.exec(sql);
  } catch {
    // "duplicate column name" — column already exists, nothing to do
  }
}

logger.info({ path: DB_PATH }, "SQLite database ready");

// ─── Types ───────────────────────────────────────────────────────────────────
export interface UserRecord {
  user_id: number;
  first_name: string;
  username: string | null;
  joined_at: string;
  referrer_id: number | null;
  referrals: number;
  points: number;
}

// ─── Prepared statements (compiled once, reused on every call) ────────────────
/**
 * WHY PREPARE ONCE?
 *   db.prepare() parses and compiles the SQL query into a plan.
 *   Doing this once at module load (rather than inside each function call)
 *   means every subsequent .run() / .get() skips the compile step — faster.
 */
const stmtInsertUser = db.prepare(`
  INSERT OR IGNORE INTO users (user_id, first_name, username, joined_at, referrer_id)
  VALUES (@userId, @firstName, @username, @joinedAt, @referrerId)
`);

/**
 * SQL: UPDATE users SET referrals = referrals + 1, points = points + 10
 *
 * UPDATE users          → modify rows in the users table
 * SET referrals = ...+1 → increment the referrals counter by 1
 * points = ... + 10     → add 10 reward points
 * WHERE user_id = ?     → only for the referrer row (never touches other rows)
 */
const stmtAwardReferrer = db.prepare(`
  UPDATE users
  SET referrals = referrals + 1,
      points    = points    + 10
  WHERE user_id = @referrerId
`);

const stmtGetUser = db.prepare(`
  SELECT user_id, first_name, username, joined_at, referrer_id, referrals, points
  FROM users
  WHERE user_id = @userId
`);

const stmtCountUsers = db.prepare(`
  SELECT COUNT(*) AS total FROM users
`);

/**
 * SQL: SELECT COUNT(*) AS total FROM users WHERE referrer_id IS NOT NULL
 *
 * WHERE referrer_id IS NOT NULL → only rows where someone was referred
 * This counts how many users were registered through a referral link.
 */
const stmtCountReferrals = db.prepare(`
  SELECT COUNT(*) AS total FROM users WHERE referrer_id IS NOT NULL
`);

// ─── registerUser ─────────────────────────────────────────────────────────────
/**
 * Registers a new user and (if valid) rewards their referrer — atomically.
 *
 * TRANSACTION:
 *   A transaction groups multiple SQL statements so they either ALL succeed
 *   or ALL fail together. This prevents a state where the user is inserted
 *   but the referrer reward fails (or vice versa).
 *
 * ABUSE PREVENTION:
 *   1. INSERT OR IGNORE → if user_id already exists, skip silently.
 *      result.changes === 0 means user already existed — referral NOT rewarded again.
 *   2. referrerId !== userId → prevents self-referrals.
 *   3. Referrer lookup → prevents rewards for non-existent referrer IDs.
 *   4. referrer_id is set on INSERT only → existing users cannot change their referrer.
 *
 * @param userId      Telegram user ID of the new user
 * @param firstName   Telegram first name
 * @param username    Telegram @handle (or null)
 * @param referrerId  user_id of the referring user (or null if no referral)
 * @returns { isNew: boolean } — true if a new row was inserted
 */
const _registerTransaction = db.transaction(
  (
    userId: number,
    firstName: string,
    username: string | null,
    referrerId: number | null,
  ): { isNew: boolean; skipReason: string | null } => {
    // Step 1: Insert the new user.
    // referrer_id is stored on INSERT and cannot be changed later because
    // any subsequent /start call hits the OR IGNORE branch (changes === 0).
    const result = stmtInsertUser.run({
      userId,
      firstName,
      username,
      joinedAt: new Date().toISOString(),
      referrerId,
    });

    const isNew = result.changes === 1;

    // Step 2: Award the referrer only when:
    //   - The user was genuinely new (not a re-join)
    //   - A referrerId was provided
    //   - The referrer is not the user themselves
    //   - The referrer actually exists in the database
    if (!isNew) {
      const reason = referrerId === null
        ? "no referral payload"
        : "already registered — referral link ignored";
      return { isNew: false, skipReason: reason };
    }

    if (referrerId === null) {
      return { isNew: true, skipReason: "no referral payload" };
    }
    if (referrerId === userId) {
      return { isNew: true, skipReason: "self-referral blocked" };
    }

    const referrer = stmtGetUser.get({ userId: referrerId }) as UserRecord | undefined;
    if (!referrer) {
      return { isNew: true, skipReason: `referrer ${referrerId} not found in DB` };
    }

    stmtAwardReferrer.run({ referrerId });
    logger.info(
      { newUserId: userId, referrerId, newPoints: referrer.points + 10 },
      "Referral rewarded",
    );

    return { isNew: true, skipReason: null };
  },
);

export async function registerUser(
  userId: number,
  firstName: string,
  username: string | undefined | null,
  referrerId: number | null = null,
): Promise<{ isNew: boolean; skipReason: string | null }> {
  try {
    return _registerTransaction(userId, firstName, username ?? null, referrerId) as
      { isNew: boolean; skipReason: string | null };
  } catch (err) {
    logger.error({ err, userId }, "Failed to register user");
    return { isNew: false, skipReason: "database error" };
  }
}

// ─── getUserProfile ────────────────────────────────────────────────────────────
/**
 * Returns the full profile row for a user, or null if not found.
 *
 * SQL: SELECT user_id, first_name, username, joined_at, referrer_id, referrals, points
 *      FROM users WHERE user_id = ?
 *
 * .get() returns the first matching row as an object, or undefined if no row matched.
 */
export async function getUserProfile(userId: number): Promise<UserRecord | null> {
  try {
    const row = stmtGetUser.get({ userId }) as UserRecord | undefined;
    return row ?? null;
  } catch (err) {
    logger.error({ err, userId }, "Failed to get user profile");
    return null;
  }
}

// ─── getUserCount ──────────────────────────────────────────────────────────────
/**
 * Returns the total number of registered users.
 *
 * SQL: SELECT COUNT(*) AS total FROM users
 *   COUNT(*) counts every row in the table.
 *   AS total  names the result column so we access it as row.total.
 *   .get()    returns a single row: { total: 42 }
 */
export async function getUserCount(): Promise<number> {
  try {
    const row = stmtCountUsers.get() as { total: number };
    return row.total;
  } catch (err) {
    logger.error({ err }, "Failed to get user count");
    return 0;
  }
}

// ─── deleteUser ───────────────────────────────────────────────────────────────
/**
 * Deletes a single user row by user_id.
 *
 * SQL: DELETE FROM users WHERE user_id = ?
 *
 * DELETE FROM users   → remove rows from the users table
 * WHERE user_id = ?   → only the row matching this ID (without WHERE it would delete ALL rows)
 *
 * Returns true if a row was actually deleted, false if the user wasn't found.
 */
export async function deleteUser(userId: number): Promise<boolean> {
  try {
    const result = db.prepare("DELETE FROM users WHERE user_id = @userId").run({ userId });
    return result.changes === 1;
  } catch (err) {
    logger.error({ err, userId }, "Failed to delete user");
    return false;
  }
}

// ─── clearAllUsers ────────────────────────────────────────────────────────────
/**
 * Deletes every row from the users table.
 *
 * SQL: DELETE FROM users
 *
 * Without a WHERE clause, DELETE removes every row.
 * The table structure (columns, indexes) remains intact — only the data is gone.
 *
 * Returns the number of rows deleted.
 */
export async function clearAllUsers(): Promise<number> {
  try {
    const result = db.prepare("DELETE FROM users").run();
    logger.warn({ deleted: result.changes }, "All user data cleared");
    return result.changes;
  } catch (err) {
    logger.error({ err }, "Failed to clear all users");
    return 0;
  }
}

// ─── getReferralStats ─────────────────────────────────────────────────────────
/**
 * Returns aggregate referral statistics for the /refstats admin command.
 *
 * totalUsers    → total rows in the users table
 * totalReferrals → rows where referrer_id IS NOT NULL (users who joined via a link)
 */
export async function getReferralStats(): Promise<{
  totalUsers: number;
  totalReferrals: number;
}> {
  try {
    const users = stmtCountUsers.get() as { total: number };
    const referrals = stmtCountReferrals.get() as { total: number };
    return { totalUsers: users.total, totalReferrals: referrals.total };
  } catch (err) {
    logger.error({ err }, "Failed to get referral stats");
    return { totalUsers: 0, totalReferrals: 0 };
  }
}

// ─── getTotalUsers ────────────────────────────────────────────────────────────
/**
 * Returns the total number of registered users.
 * Alias of getUserCount() kept as a named function for admin module clarity.
 */
export async function getTotalUsers(): Promise<number> {
  try {
    const row = stmtCountUsers.get() as { total: number };
    return row.total;
  } catch (err) {
    logger.error({ err }, "Failed to get total users");
    return 0;
  }
}

// ─── getStatistics ────────────────────────────────────────────────────────────
/**
 * Returns aggregated statistics for the admin panel.
 *
 * totalUsers     → COUNT(*) FROM users
 * totalReferrals → COUNT(*) WHERE referrer_id IS NOT NULL
 * totalPoints    → SUM(points) — total points ever distributed across all users
 * newUsersToday  → COUNT(*) WHERE date(joined_at) = date('now')
 *
 * SQLite date() extracts the date part of an ISO string, so
 *   date('2025-06-01T12:34:56.000Z') → '2025-06-01'
 * compared against date('now') which returns today's UTC date.
 *
 * COALESCE(SUM(points), 0) returns 0 instead of NULL when the table is empty.
 */
export async function getStatistics(): Promise<{
  totalUsers: number;
  totalReferrals: number;
  totalPoints: number;
  newUsersToday: number;
}> {
  try {
    const users       = db.prepare("SELECT COUNT(*) AS total FROM users").get() as { total: number };
    const referrals   = db.prepare("SELECT COUNT(*) AS total FROM users WHERE referrer_id IS NOT NULL").get() as { total: number };
    const points      = db.prepare("SELECT COALESCE(SUM(points), 0) AS total FROM users").get() as { total: number };
    const today       = db.prepare("SELECT COUNT(*) AS total FROM users WHERE date(joined_at) = date('now')").get() as { total: number };
    return {
      totalUsers:     users.total,
      totalReferrals: referrals.total,
      totalPoints:    points.total,
      newUsersToday:  today.total,
    };
  } catch (err) {
    logger.error({ err }, "Failed to get statistics");
    return { totalUsers: 0, totalReferrals: 0, totalPoints: 0, newUsersToday: 0 };
  }
}

// ─── getTopReferrers ──────────────────────────────────────────────────────────
/**
 * Returns the top N users ordered by referrals count descending.
 *
 * SQL: SELECT ... FROM users WHERE referrals > 0 ORDER BY referrals DESC LIMIT ?
 *
 * WHERE referrals > 0  → skip users who haven't referred anyone
 * ORDER BY ... DESC    → highest referrers first
 * LIMIT ?              → cap results (default 10)
 */
export async function getTopReferrers(limit = 10): Promise<UserRecord[]> {
  try {
    return db.prepare(`
      SELECT user_id, first_name, username, referrals, points, joined_at, referrer_id
      FROM users
      WHERE referrals > 0
      ORDER BY referrals DESC
      LIMIT ?
    `).all(limit) as UserRecord[];
  } catch (err) {
    logger.error({ err }, "Failed to get top referrers");
    return [];
  }
}

// ─── getTopPoints ─────────────────────────────────────────────────────────────
/**
 * Returns the top N users ordered by points descending.
 *
 * SQL: SELECT ... FROM users WHERE points > 0 ORDER BY points DESC LIMIT ?
 */
export async function getTopPoints(limit = 10): Promise<UserRecord[]> {
  try {
    return db.prepare(`
      SELECT user_id, first_name, username, referrals, points, joined_at, referrer_id
      FROM users
      WHERE points > 0
      ORDER BY points DESC
      LIMIT ?
    `).all(limit) as UserRecord[];
  } catch (err) {
    logger.error({ err }, "Failed to get top points");
    return [];
  }
}

// ─── getAllUsers ───────────────────────────────────────────────────────────────
/**
 * Returns the user_id of every registered user.
 * Used by the broadcast system to iterate over all recipients.
 *
 * SQL: SELECT user_id FROM users
 *
 * We only select user_id (not the full row) to keep memory usage low
 * when the user base is large.
 */
export async function getAllUsers(): Promise<{ user_id: number }[]> {
  try {
    return db.prepare("SELECT user_id FROM users").all() as { user_id: number }[];
  } catch (err) {
    logger.error({ err }, "Failed to get all users");
    return [];
  }
}

// ─── userExists (kept for backward compat) ───────────────────────────────────
export async function userExists(userId: number): Promise<boolean> {
  try {
    const row = stmtGetUser.get({ userId });
    return row !== undefined;
  } catch (err) {
    logger.error({ err, userId }, "Failed to check user existence");
    return false;
  }
}
