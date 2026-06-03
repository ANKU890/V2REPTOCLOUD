const { Telegraf } = require("telegraf");

const token = process.env.BOT_TOKEN;
if (!token) {
  throw new Error("BOT_TOKEN environment variable is required");
}

const bot = new Telegraf(token);

bot.start(async (ctx) => {
  await ctx.reply(`Welcome ${ctx.from.first_name} 👋\n\nChoose an option:`, {
    reply_markup: {
      inline_keyboard: [
        [{ text: "📖 About", callback_data: "about" }],
      ],
    },
  });
});

bot.action("about", async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  await ctx.editMessageText("📖 About Page\n\nThis bot is built with Telegraf.", {
    reply_markup: {
      inline_keyboard: [
        [{ text: "⬅️ Back", callback_data: "home" }],
      ],
    },
  });
});

bot.action("home", async (ctx) => {
  await ctx.answerCbQuery().catch(() => {});
  await ctx.editMessageText(`Welcome ${ctx.from.first_name} 👋\n\nChoose an option:`, {
    reply_markup: {
      inline_keyboard: [
        [{ text: "📖 About", callback_data: "about" }],
      ],
    },
  });
});

const webhookUrl = process.env.WEBHOOK_URL;

if (webhookUrl) {
  const port = parseInt(process.env.PORT || "3000", 10);
  bot.launch({ webhook: { domain: webhookUrl, port } });
  console.log(`Bot started in webhook mode on port ${port}`);
  console.log(`Webhook URL: ${webhookUrl}`);
} else {
  bot.launch();
  console.log("Bot started in polling mode (no WEBHOOK_URL set)");
}

process.once("SIGINT", () => bot.stop("SIGINT"));
process.once("SIGTERM", () => bot.stop("SIGTERM"));
