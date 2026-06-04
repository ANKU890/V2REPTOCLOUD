/**
 * admin/config.ts — Admin access configuration
 *
 * ADMIN_IDS is read from the ADMIN_IDS environment variable as a
 * comma-separated list of Telegram user IDs.
 *
 * Example (set in Replit Secrets or .env):
 *   ADMIN_IDS=123456789,987654321
 *
 * To find your Telegram ID, send /showctx to the bot and look at the "id" field.
 */
export const ADMIN_IDS: number[] = (process.env.ADMIN_IDS ?? "")
  .split(",")
  .map((s) => parseInt(s.trim(), 10))
  .filter((n) => Number.isFinite(n) && n > 0);

/**
 * Returns true if the given Telegram user ID is in the ADMIN_IDS list.
 * Used as a guard before every admin action.
 */
export function isAdmin(userId: number): boolean {
  return ADMIN_IDS.includes(userId);
}

export const NOT_AUTHORIZED = "❌ You are not authorized to use this feature.";
