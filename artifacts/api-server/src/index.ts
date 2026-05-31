import app from "./app";
import { bot, WEBHOOK_PATH } from "./bot";
import { logger } from "./lib/logger";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const webhookUrl =
  process.env["WEBHOOK_URL"] ||
  (process.env["REPLIT_DEPLOYMENT"]
    ? `https://${process.env["REPLIT_DOMAINS"]?.split(",")[0]}`
    : undefined);

app.listen(port, async (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");

  if (webhookUrl) {
    const fullWebhookUrl = `${webhookUrl}${WEBHOOK_PATH}`;
    await bot.telegram.setWebhook(fullWebhookUrl);
    logger.info({ webhookUrl: fullWebhookUrl }, "Bot started in webhook mode");
  } else {
    bot.launch();
    logger.info("Bot started in polling mode");
  }
});

process.once("SIGINT", () => bot.stop("SIGINT"));
process.once("SIGTERM", () => bot.stop("SIGTERM"));
