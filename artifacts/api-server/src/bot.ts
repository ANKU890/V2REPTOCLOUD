import { Telegraf } from "telegraf";
import { logger } from "./lib/logger";

if (!process.env.BOT_TOKEN) {
  throw new Error("BOT_TOKEN environment variable is required");
}

export const WEBHOOK_PATH = "/api/bot/webhook";

export const bot = new Telegraf(process.env.BOT_TOKEN);

bot.start((ctx) => {
  const username = ctx.from.first_name || "User";
  ctx.reply(`Welcome ${username}\n\nGreat to see you here 😊`);
});

bot.command("showctx", (ctx) => {
  ctx.reply(JSON.stringify(ctx.from, null, 2));
});

bot.catch((err, ctx) => {
  logger.error({ err, update: ctx.update }, "Bot error");
});
