// Telegram webhook endpoint for Vercel.
// Vercel functions are short-lived, so the bot must not long-poll here: Telegram
// pushes each update to this URL instead (set with setWebhook).
//
// GET /api/telegram is a health probe; POST is the webhook.
import { createHash } from "node:crypto";
import { handleUpdate } from "../lib/handler.mjs";
import {
  ADMIN_CHAT_ID,
  BOT_TOKEN,
  USDT_ADDRESS,
  VERSION,
} from "../lib/config.mjs";
import { catalogStats } from "../lib/catalog-utils.mjs";
import { durable } from "../lib/store.mjs";

function derivedSecret() {
  if (!BOT_TOKEN) return "";
  return createHash("sha256")
    .update(`roth-digital-webhook:${BOT_TOKEN}`)
    .digest("hex")
    .slice(0, 32);
}

export default async function handler(req, res) {
  // Health probe (browser / uptime checks)
  if (req.method !== "POST") {
    const stats = catalogStats();
    res.status(200).json({
      ok: true,
      service: "roth-digital-bot",
      mode: "webhook",
      version: VERSION,
      products: stats.products,
      categories: stats.categories,
      tokenConfigured: Boolean(BOT_TOKEN),
      depositAddressConfigured: Boolean(USDT_ADDRESS),
      adminChatConfigured: Boolean(ADMIN_CHAT_ID),
      durableStore: durable,
      checkedAt: new Date().toISOString(),
    });
    return;
  }

  // Telegram sends the secret set in setWebhook; reject anything else.
  // When TELEGRAM_WEBHOOK_SECRET is not set, it is derived from the bot token so
  // the header stays unforgeable without an extra plaintext secret to manage.
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET || derivedSecret();
  if (secret && req.headers["x-telegram-bot-api-secret-token"] !== secret) {
    res.status(401).json({ ok: false });
    return;
  }

  let update = req.body;
  if (typeof update === "string") {
    try {
      update = JSON.parse(update);
    } catch {
      update = null;
    }
  }

  // Always answer 200 so Telegram does not retry the same update forever.
  try {
    if (update && typeof update === "object") await handleUpdate(update);
  } catch (error) {
    console.error("Handler error:", error?.stack || error);
  }

  res.status(200).json({ ok: true });
}
