# Telegram Bot — Deployment Instructions

The bot is integrated into the API Server (`artifacts/api-server`).

---

## Environment Variables

| Variable | Required | Description |
|---|---|---|
| `BOT_TOKEN` | Yes | Telegram bot token from @BotFather |
| `WEBHOOK_URL` | Production only | Public HTTPS base URL (e.g. `https://yourapp.replit.app`) |

- Without `WEBHOOK_URL` → bot runs in **polling mode** (development)
- With `WEBHOOK_URL` → bot runs in **webhook mode** (production). Telegram will POST updates to `{WEBHOOK_URL}/api/bot/webhook`.

---

## Run locally (development)

The bot starts automatically with the API server in polling mode:

```bash
pnpm --filter @workspace/api-server run dev
```

---

## Deploy on Replit

1. Click **Publish** in the Replit toolbar.
2. After publishing, copy your `.replit.app` URL.
3. Open the **Secrets** tab and add:
   - `WEBHOOK_URL` = `https://yourapp.replit.app`
4. Redeploy (Publish again) — the bot will switch to webhook mode automatically.

---

## Deploy on a VPS / cloud server

1. Set environment variables:
   ```bash
   export BOT_TOKEN=your_token_here
   export WEBHOOK_URL=https://your-public-domain.com
   export PORT=8080
   ```
2. Build and start:
   ```bash
   pnpm --filter @workspace/api-server run build
   pnpm --filter @workspace/api-server run start
   ```

> Your server must be accessible over HTTPS. Use a reverse proxy (nginx, Caddy) or a platform like Railway, Fly.io, or Render.

---

## Bot commands

| Command | Response |
|---|---|
| `/start` | Greets the user by first name |
| `/showctx` | Replies with your Telegram user info as JSON |

---

## Verify it works

Open Telegram, find your bot, send `/start` — it should reply **"Welcome [your name]"**.
