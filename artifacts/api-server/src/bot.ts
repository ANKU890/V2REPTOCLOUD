import { Telegraf, Context } from "telegraf";
import { logger } from "./lib/logger";
import { saveUser, getUserCount, userExists } from "./lib/database";

if (!process.env.BOT_TOKEN) {
  throw new Error("BOT_TOKEN environment variable is required");
}

const CHANNEL_ID = process.env.CHANNEL_ID || "@replitconnect";
const CHANNEL_URL = `https://t.me/${CHANNEL_ID.replace("@", "")}`;

export const WEBHOOK_PATH = "/api/bot/webhook";

export const bot = new Telegraf(process.env.BOT_TOKEN);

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

bot.start(async (ctx) => {
  const isMember = await checkMembership(ctx, ctx.from.id);
  if (!isMember) {
    await ctx.reply(forceJoinMessage(ctx.from.first_name), {
      reply_markup: forceJoinMenu,
    });
    return;
  }

  // ── Save user to database ──────────────────────────────────────────────────
  // userExists() runs SELECT first to avoid unnecessary writes.
  // saveUser() uses INSERT OR IGNORE, so even without the check it's safe.
  // We check first so we can greet returning users differently.
  const alreadyRegistered = await userExists(ctx.from.id);

  if (!alreadyRegistered) {
    // New user — save their details to the database
    await saveUser(ctx.from.id, ctx.from.first_name, ctx.from.username);
    logger.info({ userId: ctx.from.id, name: ctx.from.first_name }, "New user saved");
  }

  const greeting = alreadyRegistered
    ? `Welcome back, ${ctx.from.first_name} 👋`
    : `Welcome, ${ctx.from.first_name} 👋 You've been registered!`;

  await ctx.reply(`${greeting}\n\nChoose an option:`, {
    reply_markup: mainMenu,
  });
});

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

async function guardMembership(ctx: Context, next: () => Promise<void>) {
  const userId = ctx.from?.id;
  if (!userId) return;
  const isMember = await checkMembership(ctx, userId);
  if (!isMember) {
    const name = ctx.from?.first_name ?? "there";
    const fn = async () => {
      try {
        if ("editMessageText" in ctx && typeof (ctx as any).editMessageText === "function") {
          await (ctx as any).editMessageText(forceJoinMessage(name), { reply_markup: forceJoinMenu });
        } else {
          await ctx.reply(forceJoinMessage(name), { reply_markup: forceJoinMenu });
        }
      } catch {
        await ctx.reply(forceJoinMessage(name), { reply_markup: forceJoinMenu });
      }
    };
    if ("answerCbQuery" in ctx && typeof (ctx as any).answerCbQuery === "function") {
      await (ctx as any).answerCbQuery().catch(() => {});
    }
    await fn();
    return;
  }
  return next();
}

bot.action("about", guardMembership, async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  await ctx.editMessageText("📖 About Page\n\nThis bot is built with Telegraf.", {
    reply_markup: {
      inline_keyboard: [[{ text: "⬅️ Back", callback_data: "home" }]],
    },
  });
});

bot.action("task", guardMembership, async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  await ctx.editMessageText("📚 Task Page\n\nI am learning Telegraf.", {
    reply_markup: {
      inline_keyboard: [[{ text: "⬅️ Back", callback_data: "home" }]],
    },
  });
});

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

bot.action("profile", guardMembership, async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  const user = ctx.from;
  const name = [user.first_name, user.last_name].filter(Boolean).join(" ");
  const username = user.username ? `@${user.username}` : "—";
  await ctx.editMessageText(
    `👤 Profile\n\n` +
    `Name: ${name}\n` +
    `Username: ${username}\n` +
    `ID: ${user.id}\n` +
    `Language: ${user.language_code ?? "—"}`,
    {
      reply_markup: {
        inline_keyboard: [[{ text: "⬅️ Back", callback_data: "home" }]],
      },
    }
  );
});

bot.action("home", guardMembership, async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  await ctx.editMessageText(`Welcome ${ctx.from.first_name} 👋\n\nChoose an option:`, {
    reply_markup: mainMenu,
  });
});

bot.command("showctx", guardMembership, (ctx) => {
  ctx.reply(JSON.stringify(ctx.from, null, 2));
});

// ── /stats command ─────────────────────────────────────────────────────────────
// getUserCount() runs: SELECT COUNT(*) AS total FROM users
// COUNT(*) counts every row in the table → total registered users
bot.command("stats", async (ctx) => {
  try {
    const total = await getUserCount();
    await ctx.reply(`📊 Bot Statistics\n\n👥 Total registered users: ${total}`);
  } catch (err) {
    logger.error({ err }, "Failed to fetch stats");
    await ctx.reply("❌ Could not fetch stats. Please try again.");
  }
});

bot.catch((err, ctx) => {
  logger.error({ err, update: ctx.update }, "Bot error");
});
