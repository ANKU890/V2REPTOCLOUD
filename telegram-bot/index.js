const { Telegraf } = require("telegraf");

const token = process.env.BOT_TOKEN;
if (!token) {
  throw new Error("BOT_TOKEN environment variable is required");
}

const bot = new Telegraf(token);

bot.start((ctx) => {
  const username = ctx.from.first_name || "User";

  ctx.reply(
    `Welcome ${username}\n\nGreat to see you here 😊`
  );
});

bot.command("showctx", (ctx) => {
  ctx.reply(JSON.stringify(ctx.from, null, 2));
});

const webhookUrl = process.env.WEBHOOK_URL;

if (webhookUrl) {
  const port = parseInt(process.env.PORT || "3000", 10);

  bot.launch({
    webhook: {
      domain: webhookUrl,
      port,
    },
  });

  console.log(`Bot started in webhook mode on port ${port}`);
  console.log(`Webhook URL: ${webhookUrl}`);
} else {
  bot.launch();
  console.log("Bot started in polling mode (no WEBHOOK_URL set)");
}

process.once("SIGINT", () => bot.stop("SIGINT"));
process.once("SIGTERM", () => bot.stop("SIGTERM"));
