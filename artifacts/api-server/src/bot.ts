import { Telegraf } from "telegraf";
import { logger } from "./lib/logger";

if (!process.env.BOT_TOKEN) {
  throw new Error("BOT_TOKEN environment variable is required");
}

export const WEBHOOK_PATH = "/api/bot/webhook";

export const bot = new Telegraf(process.env.BOT_TOKEN);

const mainMenu = {
  inline_keyboard: [
    [{ text: "📖 About", callback_data: "about" }, { text: "📚 Task", callback_data: "task" }],
    [{ text: "⚙️ Settings", callback_data: "settings" }],
  ],
};

bot.start(async (ctx) => {
  await ctx.reply(`Welcome ${ctx.from.first_name} 👋\n\nChoose an option:`, {
    reply_markup: mainMenu,
  });
});

bot.action("about", async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  await ctx.editMessageText("📖 About Page\n\nThis bot is built with Telegraf.", {
    reply_markup: {
      inline_keyboard: [[{ text: "⬅️ Back", callback_data: "home" }]],
    },
  });
});

bot.action("task", async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  await ctx.editMessageText("📚 Task Page\n\nI am learning Telegraf.", {
    reply_markup: {
      inline_keyboard: [[{ text: "⬅️ Back", callback_data: "home" }]],
    },
  });
});

bot.action("settings", async (ctx) => {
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

bot.action("notifications", async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  await ctx.editMessageText("🔔 Notifications\n\nThis feature is coming soon.", {
    reply_markup: {
      inline_keyboard: [[{ text: "⬅️ Back", callback_data: "settings" }]],
    },
  });
});

bot.action("language", async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  await ctx.editMessageText("🌐 Language\n\nThis feature is coming soon.", {
    reply_markup: {
      inline_keyboard: [[{ text: "⬅️ Back", callback_data: "settings" }]],
    },
  });
});

bot.action("home", async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  await ctx.editMessageText(`Welcome ${ctx.from.first_name} 👋\n\nChoose an option:`, {
    reply_markup: mainMenu,
  });
});

bot.command("showctx", (ctx) => {
  ctx.reply(JSON.stringify(ctx.from, null, 2));
});

bot.catch((err, ctx) => {
  logger.error({ err, update: ctx.update }, "Bot error");
});
