/**
 * admin/handlers.ts — All admin commands and actions
 *
 * Call registerAdminHandlers(bot) once in bot.ts BEFORE other handlers.
 * This ensures the broadcast middleware intercepts messages before any
 * other text handler runs.
 */

import { Telegraf } from "telegraf";
import { logger } from "../lib/logger";
import { ADMIN_IDS, isAdmin, NOT_AUTHORIZED } from "./config";
import {
  getTotalUsers,
  getStatistics,
  getTopReferrers,
  getTopPoints,
  getAllUsers,
} from "../lib/database";

// ─── Admin menu keyboard ──────────────────────────────────────────────────────
const adminMenu = {
  inline_keyboard: [
    [
      { text: "👥 Total Users",    callback_data: "admin_users" },
      { text: "📊 Statistics",     callback_data: "admin_stats" },
    ],
    [
      { text: "🏆 Top Referrals",  callback_data: "admin_top_referrals" },
      { text: "⭐ Top Points",     callback_data: "admin_top_points" },
    ],
    [{ text: "📢 Broadcast",       callback_data: "admin_broadcast" }],
    [{ text: "⬅️ Back",            callback_data: "home" }],
  ],
};

const backToAdminMenu = {
  inline_keyboard: [[{ text: "⬅️ Back", callback_data: "admin_home" }]],
};

// ─── Broadcast state ──────────────────────────────────────────────────────────
/**
 * Tracks which admin user IDs are currently waiting to type a broadcast message.
 * When an admin clicks "📢 Broadcast", their ID is added here.
 * When their next message arrives, it is broadcast and their ID is removed.
 *
 * Using an in-memory Set is fine — the bot is single-process and broadcast
 * sessions are short-lived. A restart clears any pending sessions safely.
 */
const broadcastPending = new Set<number>();

// ─── Helpers ─────────────────────────────────────────────────────────────────
function formatTopList(
  rows: { first_name: string; username: string | null; referrals: number; points: number }[],
  valueKey: "referrals" | "points",
  unit: string,
): string {
  if (rows.length === 0) return "No data yet.";
  return rows
    .map((row, i) => {
      const name = row.username ? `@${row.username}` : row.first_name;
      return `${i + 1}. ${name} — ${row[valueKey]} ${unit}`;
    })
    .join("\n");
}

// ─── Register all admin handlers ──────────────────────────────────────────────
export function registerAdminHandlers(bot: Telegraf) {

  // ── Broadcast middleware — must be first ────────────────────────────────────
  /**
   * This middleware runs before every incoming update.
   * If the sender is an admin currently in "broadcast pending" state,
   * we capture their message and broadcast it to all users.
   *
   * We return early (do NOT call next()) so no other handler processes the message.
   */
  bot.use(async (ctx, next) => {
    const userId = ctx.from?.id;
    if (!userId || !broadcastPending.has(userId)) return next();
    if (!ctx.message || !("text" in ctx.message)) return next();

    broadcastPending.delete(userId);
    const text = ctx.message.text;
    const users = await getAllUsers();

    logger.info({ adminId: userId, recipients: users.length }, "Broadcast started");

    let sent = 0;
    let failed = 0;

    for (const user of users) {
      try {
        await ctx.telegram.sendMessage(user.user_id, text);
        sent++;
      } catch {
        // User may have blocked the bot or account may be deleted — skip gracefully
        failed++;
      }
      // Small delay to avoid hitting Telegram's rate limit (30 msg/s per bot)
      await new Promise((r) => setTimeout(r, 50));
    }

    logger.info({ sent, failed }, "Broadcast complete");

    await ctx.reply(
      `📢 Broadcast complete\n\n` +
      `✅ Sent: ${sent}\n` +
      `❌ Failed: ${failed}`,
      { reply_markup: backToAdminMenu },
    );
  });

  // ── /admin command ──────────────────────────────────────────────────────────
  bot.command("admin", async (ctx) => {
    if (!isAdmin(ctx.from.id)) {
      await ctx.reply(NOT_AUTHORIZED);
      return;
    }
    await ctx.reply("👑 Admin Panel\n\nSelect an option:", {
      reply_markup: adminMenu,
    });
  });

  // ── /broadcast command (text shortcut) ─────────────────────────────────────
  bot.command("broadcast", async (ctx) => {
    if (!isAdmin(ctx.from.id)) {
      await ctx.reply(NOT_AUTHORIZED);
      return;
    }
    broadcastPending.add(ctx.from.id);
    await ctx.reply(
      "📢 Broadcast mode\n\nSend the message you want to broadcast to all users.\n\n" +
      "(Your next message will be sent to everyone.)",
    );
  });

  // ── admin_home (back to admin panel) ───────────────────────────────────────
  bot.action("admin_home", async (ctx) => {
    if (!isAdmin(ctx.from.id)) {
      await ctx.answerCbQuery(NOT_AUTHORIZED, { show_alert: true }).catch(() => {});
      return;
    }
    await ctx.answerCbQuery().catch(() => {});
    await ctx.editMessageText("👑 Admin Panel\n\nSelect an option:", {
      reply_markup: adminMenu,
    });
  });

  // ── 👥 Total Users ──────────────────────────────────────────────────────────
  bot.action("admin_users", async (ctx) => {
    if (!isAdmin(ctx.from.id)) {
      await ctx.answerCbQuery(NOT_AUTHORIZED, { show_alert: true }).catch(() => {});
      return;
    }
    await ctx.answerCbQuery().catch(() => {});
    const total = await getTotalUsers();
    await ctx.editMessageText(
      `👥 Total Users\n\n${total} registered user(s)`,
      { reply_markup: backToAdminMenu },
    );
  });

  // ── 📊 Statistics ───────────────────────────────────────────────────────────
  bot.action("admin_stats", async (ctx) => {
    if (!isAdmin(ctx.from.id)) {
      await ctx.answerCbQuery(NOT_AUTHORIZED, { show_alert: true }).catch(() => {});
      return;
    }
    await ctx.answerCbQuery().catch(() => {});
    const s = await getStatistics();
    await ctx.editMessageText(
      `📊 Statistics\n\n` +
      `👥 Total users: ${s.totalUsers}\n` +
      `🔗 Total referrals: ${s.totalReferrals}\n` +
      `⭐ Total points distributed: ${s.totalPoints}\n` +
      `🆕 New users today: ${s.newUsersToday}`,
      { reply_markup: backToAdminMenu },
    );
  });

  // ── 🏆 Top Referrals ────────────────────────────────────────────────────────
  bot.action("admin_top_referrals", async (ctx) => {
    if (!isAdmin(ctx.from.id)) {
      await ctx.answerCbQuery(NOT_AUTHORIZED, { show_alert: true }).catch(() => {});
      return;
    }
    await ctx.answerCbQuery().catch(() => {});
    const rows = await getTopReferrers(10);
    const list = formatTopList(rows, "referrals", "referrals");
    await ctx.editMessageText(
      `🏆 Top Referrers\n\n${list}`,
      { reply_markup: backToAdminMenu },
    );
  });

  // ── ⭐ Top Points ────────────────────────────────────────────────────────────
  bot.action("admin_top_points", async (ctx) => {
    if (!isAdmin(ctx.from.id)) {
      await ctx.answerCbQuery(NOT_AUTHORIZED, { show_alert: true }).catch(() => {});
      return;
    }
    await ctx.answerCbQuery().catch(() => {});
    const rows = await getTopPoints(10);
    const list = formatTopList(rows, "points", "pts");
    await ctx.editMessageText(
      `⭐ Top Points\n\n${list}`,
      { reply_markup: backToAdminMenu },
    );
  });

  // ── 📢 Broadcast (inline button) ────────────────────────────────────────────
  bot.action("admin_broadcast", async (ctx) => {
    if (!isAdmin(ctx.from.id)) {
      await ctx.answerCbQuery(NOT_AUTHORIZED, { show_alert: true }).catch(() => {});
      return;
    }
    await ctx.answerCbQuery().catch(() => {});
    broadcastPending.add(ctx.from.id);
    await ctx.editMessageText(
      "📢 Broadcast mode\n\nSend the message you want to broadcast to all users.\n\n" +
      "(Your next message will be sent to everyone.)",
      { reply_markup: backToAdminMenu },
    );
  });

  logger.info({ adminCount: ADMIN_IDS.length }, "Admin handlers registered");
}
