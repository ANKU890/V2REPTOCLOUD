# Telegram Bot — Deployment Instructions

## Prerequisites

- Node.js 18+
- A Telegram bot token from [@BotFather](https://t.me/BotFather)

---

## 1. Install dependencies

```bash
cd telegram-bot
npm install
```

---

## 2. Set environment variables

### Required

| Variable | Description |
|---|---|
| `BOT_TOKEN` | Your Telegram bot token from @BotFather |

### Optional (webhook mode)

| Variable | Default | Description |
|---|---|---|
| `WEBHOOK_URL` | — | Public HTTPS URL of your server (e.g. `https://yourapp.replit.app`) |
| `PORT` | `3000` | Port the webhook server listens on |

If `WEBHOOK_URL` is **not set**, the bot runs in **long-polling mode** (good for development).  
If `WEBHOOK_URL` **is set**, the bot runs in **webhook mode** (recommended for production).

---

## 3. Run locally (polling mode)

```bash
BOT_TOKEN=your_token_here node index.js
```

---

## 4. Deploy on Replit

1. Open the **Secrets** tab (lock icon in the sidebar).
2. Add a secret: key = `BOT_TOKEN`, value = your token from @BotFather.
3. (Optional) Add `WEBHOOK_URL` = your Replit app URL (e.g. `https://yourapp.replit.app`).
4. Start the bot:

```bash
cd telegram-bot && npm install && node index.js
```

---

## 5. Deploy on a VPS / cloud server (webhook mode)

1. Copy the `telegram-bot/` folder to your server.
2. Run `npm install`.
3. Set environment variables:

```bash
export BOT_TOKEN=your_token_here
export WEBHOOK_URL=https://your-public-domain.com
export PORT=3000
```

4. Start the bot:

```bash
node index.js
```

> **Note:** Your server must be reachable over HTTPS. Use a reverse proxy (nginx, Caddy) or a platform like Railway, Fly.io, or Render that provides HTTPS automatically.

---

## 6. Deploy on Railway / Render / Fly.io

1. Push the `telegram-bot/` folder to a GitHub repo.
2. Connect the repo to your platform of choice.
3. Set `BOT_TOKEN` and `WEBHOOK_URL` as environment variables in the platform dashboard.
4. Set the start command to `node index.js`.

---

## Verify it works

Open Telegram, find your bot, and send `/start`. It should reply **"Bot is working"**.
