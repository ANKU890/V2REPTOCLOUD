import { Telegraf, Context } from "telegraf";
import { logger } from "./lib/logger";
import {
  registerUser,
  getUserProfile,
  getUserCount,
  getReferralStats,
  deleteUser,
  clearAllUsers,
} from "./lib/database";
import { registerAdminHandlers } from "./admin/handlers";

if (!process.env.BOT_TOKEN) {
  throw new Error("BOT_TOKEN environment variable is required");
}

const CHANNEL_ID = process.env.CHANNEL_ID || "@replitconnect";
const CHANNEL_URL = `https://t.me/${CHANNEL_ID.replace("@", "")}`;

export const WEBHOOK_PATH = "/api/bot/webhook";

export const bot = new Telegraf(process.env.BOT_TOKEN);

// ─── Admin handlers (registered first so broadcast middleware runs early) ─────
registerAdminHandlers(bot);

// ─── Menus ────────────────────────────────────────────────────────────────────
const mainMenu = {
  inline_keyboard: [
    [{ text: "📖 About", callback_data: "about" }, { text: "📚 Task", callback_data: "task" }],
    [{ text: "👤 Profile", callback_data: "profile" }],
    [{ text: "⚙️ Settings", callback_data: "settings" }],
  ],
};

const forceJoinMenu = {
  inline_keyboard: [
    [{ text: "📢 Join Channel", url: CHANNEL_URL }],
    [{ text: "✅ Verify", callback_data: "verify" }],
  ],
};

const backMenu = {
  inline_keyboard: [[{ text: "⬅️ Back", callback_data: "home" }]],
};

// ─── Helpers ──────────────────────────────────────────────────────────────────
async function checkMembership(ctx: Context, userId: number): Promise<boolean> {
  try {
    const member = await ctx.telegram.getChatMember(CHANNEL_ID, userId);
    return ["member", "administrator", "creator"].includes(member.status);
  } catch {
    return false;
  }
}

function forceJoinMessage(name: string) {
  return (
    `👋 Hello, ${name}!\n\n` +
    `To use this bot, you must first join our channel:\n` +
    `📢 ${CHANNEL_URL}\n\n` +
    `After joining, tap ✅ Verify below.`
  );
}

/**
 * Builds the referral link for a user.
 * Uses ctx.botInfo.username (resolved after bot.launch()) so it's always accurate.
 *
 * Format: https://t.me/BOT_USERNAME?start=USER_ID
 */
function buildReferralLink(botUsername: string, userId: number): string {
  return `https://t.me/${botUsername}?start=${userId}`;
}

/**
 * Parses the /start payload for a referrer ID.
 *
 * Telegram passes anything after /start as ctx.startPayload.
 * e.g. user clicks https://t.me/bot?start=123456 → payload is "123456"
 *
 * Returns the numeric referrer ID or null if the payload is absent / not a valid number.
 */
function parseReferrerId(payload: string | undefined): number | null {
  if (!payload) return null;
  const parsed = parseInt(payload, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

// ─── Membership guard middleware ───────────────────────────────────────────────
async function guardMembership(ctx: Context, next: () => Promise<void>) {
  const userId = ctx.from?.id;
  if (!userId) return;
  const isMember = await checkMembership(ctx, userId);
  if (!isMember) {
    const name = ctx.from?.first_name ?? "there";
    if ("answerCbQuery" in ctx && typeof (ctx as any).answerCbQuery === "function") {
      await (ctx as any).answerCbQuery().catch(() => {});
    }
    try {
      if ("editMessageText" in ctx && typeof (ctx as any).editMessageText === "function") {
        await (ctx as any).editMessageText(forceJoinMessage(name), { reply_markup: forceJoinMenu });
      } else {
        await ctx.reply(forceJoinMessage(name), { reply_markup: forceJoinMenu });
      }
    } catch {
      await ctx.reply(forceJoinMessage(name), { reply_markup: forceJoinMenu });
    }
    return;
  }
  return next();
}

// ─── /start ───────────────────────────────────────────────────────────────────
/**
 * Entry point for every user.
 *
 * REFERRAL FLOW:
 *   1. Telegram appends the start parameter when user follows a referral link.
 *      ctx.startPayload contains that parameter (e.g. "123456789").
 *   2. parseReferrerId() converts it to a number or null.
 *   3. registerUser() handles the full transaction:
 *      - Inserts the new user with referrer_id stored.
 *      - If the user is new AND referrer is valid (exists, not self), awards 10 points.
 *   4. If user already existed, registerUser returns isNew=false and no reward is given.
 */
bot.start(async (ctx) => {
  // ── Log every /start so we can diagnose referral issues ──────────────────
  logger.info(
    {
      userId: ctx.from.id,
      name: ctx.from.first_name,
      rawPayload: ctx.startPayload || "(empty)",
    },
    "/start received",
  );

  const isMember = await checkMembership(ctx, ctx.from.id);
  if (!isMember) {
    await ctx.reply(forceJoinMessage(ctx.from.first_name), {
      reply_markup: forceJoinMenu,
    });
    return;
  }

  const referrerId = parseReferrerId(ctx.startPayload);
  const { isNew, skipReason } = await registerUser(
    ctx.from.id,
    ctx.from.first_name,
    ctx.from.username,
    referrerId,
  );

  if (isNew) {
    logger.info(
      { userId: ctx.from.id, name: ctx.from.first_name, referrerId },
      "New user registered",
    );
  } else {
    logger.info(
      { userId: ctx.from.id, referrerId, skipReason },
      "Existing user — referral skipped",
    );
  }

  const greeting = isNew
    ? `Welcome, ${ctx.from.first_name} 👋 You've been registered!`
    : `Welcome back, ${ctx.from.first_name} 👋`;

  await ctx.reply(`${greeting}\n\nChoose an option:`, {
    reply_markup: mainMenu,
  });
});

// ─── Verify (after force-join) ────────────────────────────────────────────────
bot.action("verify", async (ctx) => {
  const isMember = await checkMembership(ctx, ctx.from.id);
  if (!isMember) {
    await ctx.answerCbQuery("❌ You haven't joined yet. Please join and try again.", {
      show_alert: true,
    }).catch(() => {});
    return;
  }
  await ctx.answerCbQuery("✅ Verified!").catch(() => {});
  await ctx.editMessageText(`Welcome ${ctx.from.first_name} 👋\n\nChoose an option:`, {
    reply_markup: mainMenu,
  });
});

// ─── Home ─────────────────────────────────────────────────────────────────────
bot.action("home", guardMembership, async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  await ctx.editMessageText(`Welcome ${ctx.from.first_name} 👋\n\nChoose an option:`, {
    reply_markup: mainMenu,
  });
});

// ─── About ────────────────────────────────────────────────────────────────────
bot.action("about", guardMembership, async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  await ctx.editMessageText("📖 About Page\n\nThis bot is built with Telegraf.", {
    reply_markup: backMenu,
  });
});

// ─── Task ─────────────────────────────────────────────────────────────────────
bot.action("task", guardMembership, async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  await ctx.editMessageText("📚 Task Page\n\nI am learning Telegraf.", {
    reply_markup: backMenu,
  });
});

// ─── Profile ──────────────────────────────────────────────────────────────────
/**
 * Shows the user's full profile including referral stats and their referral link.
 *
 * getUserProfile() runs:
 *   SELECT user_id, first_name, username, joined_at, referrer_id, referrals, points
 *   FROM users WHERE user_id = ?
 *
 * ctx.botInfo.username is the bot's @handle, available after bot.launch().
 * We use it to construct the referral link dynamically so it always matches
 * the actual bot username, even if the bot is renamed.
 */
bot.action("profile", guardMembership, async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});

  const user = ctx.from;
  const profile = await getUserProfile(user.id);

  const name = [user.first_name, user.last_name].filter(Boolean).join(" ");
  const botUsername = ctx.botInfo.username;
  const referralLink = buildReferralLink(botUsername, user.id);

  const referrals = profile?.referrals ?? 0;
  const points = profile?.points ?? 0;

  const text =
    `👤 Profile\n\n` +
    `Name: ${name}\n` +
    `ID: ${user.id}\n` +
    `Referrals: ${referrals}\n` +
    `Points: ${points}\n\n` +
    `🔗 Your referral link:\n${referralLink}`;

  await ctx.editMessageText(text, {
    reply_markup: backMenu,
    link_preview_options: { is_disabled: true },
  });
});

// ─── Settings ─────────────────────────────────────────────────────────────────
bot.action("settings", guardMembership, async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  await ctx.editMessageText("⚙️ Settings\n\nSelect an option:", {
    reply_markup: {
      inline_keyboard: [
        [
          { text: "🔔 Notifications", callback_data: "notifications" },
          { text: "🌐 Language", callback_data: "language" },
        ],
        [{ text: "⬅️ Back", callback_data: "home" }],
      ],
    },
  });
});

bot.action("notifications", guardMembership, async (ctx) => {
  await ctx.answerCbQuery("🔔 Notifications is clicked!", { show_alert: true }).catch(() => {});
});

bot.action("language", guardMembership, async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  await ctx.editMessageText("🌐 Select your language:", {
    reply_markup: {
      inline_keyboard: [
        [
          { text: "🇬🇧 English", callback_data: "lang_en" },
          { text: "🇷🇺 Русский", callback_data: "lang_ru" },
        ],
        [{ text: "⬅️ Back", callback_data: "settings" }],
      ],
    },
  });
});

bot.action("lang_en", guardMembership, async (ctx) => {
  await ctx.answerCbQuery("✅ Language set to English!", { show_alert: true }).catch(() => {});
});

bot.action("lang_ru", guardMembership, async (ctx) => {
  await ctx.answerCbQuery("✅ Язык установлен на Русский!", { show_alert: true }).catch(() => {});
});

// ─── /stats ───────────────────────────────────────────────────────────────────
bot.command("stats", async (ctx) => {
  try {
    const total = await getUserCount();
    await ctx.reply(`📊 Bot Statistics\n\n👥 Total registered users: ${total}`);
  } catch (err) {
    logger.error({ err }, "Failed to fetch stats");
    await ctx.reply("❌ Could not fetch stats. Please try again.");
  }
});

// ─── /refstats ────────────────────────────────────────────────────────────────
/**
 * Admin command: shows referral aggregate statistics.
 *
 * totalUsers     → COUNT(*) FROM users
 * totalReferrals → COUNT(*) FROM users WHERE referrer_id IS NOT NULL
 *                  (users who joined through a referral link)
 */
bot.command("refstats", async (ctx) => {
  try {
    const { totalUsers, totalReferrals } = await getReferralStats();
    await ctx.reply(
      `📊 Referral Statistics\n\n` +
      `👥 Total users: ${totalUsers}\n` +
      `🔗 Users via referral: ${totalReferrals}`,
    );
  } catch (err) {
    logger.error({ err }, "Failed to fetch referral stats");
    await ctx.reply("❌ Could not fetch referral stats. Please try again.");
  }
});

// ─── /resetme ─────────────────────────────────────────────────────────────────
/**
 * Deletes the calling user from the database so they can re-register fresh.
 * Useful for testing the referral system without wiping everyone else's data.
 *
 * After running this, the user can click a referral link and will be treated
 * as a brand-new user — referral rewards will fire normally.
 */
bot.command("resetme", async (ctx) => {
  const deleted = await deleteUser(ctx.from.id);
  if (deleted) {
    logger.info({ userId: ctx.from.id }, "User self-reset");
    await ctx.reply(
      "🗑️ Your data has been deleted.\n\n" +
      "You are now a fresh user. Click a referral link and send /start to re-register.",
    );
  } else {
    await ctx.reply("⚠️ You were not found in the database — nothing to delete.");
  }
});

// ─── /clearall ────────────────────────────────────────────────────────────────
/**
 * Wipes ALL rows from the users table.
 * Use only for testing — this cannot be undone.
 */
bot.command("clearall", async (ctx) => {
  const count = await clearAllUsers();
  logger.warn({ deletedBy: ctx.from.id, count }, "Full database wipe via /clearall");
  await ctx.reply(`🗑️ Done. ${count} user record(s) deleted. The database is now empty.`);
});

// ─── Debug ────────────────────────────────────────────────────────────────────
bot.command("showctx", guardMembership, (ctx) => {
  ctx.reply(JSON.stringify(ctx.from, null, 2));
});

// ─── Error handler ────────────────────────────────────────────────────────────
bot.catch((err, ctx) => {
  logger.error({ err, update: ctx.update }, "Bot error");
});
