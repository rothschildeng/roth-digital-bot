// Telegram webhook endpoint for Vercel.
// Vercel functions are short-lived, so the bots must not long-poll here:
// Telegram pushes each update to this URL instead (set with setWebhook).
//
// One endpoint serves both bots and tells them apart by their webhook secret:
//   store bot    -> /api/telegram with the "roth-digital-webhook" secret
//   control bot  -> /api/telegram with the "roth-admin-webhook" secret
// GET /api/telegram is a health probe; POST is the webhook.
import { createHash } from "node:crypto";
import { handleUpdate } from "../lib/handler.mjs";
import { handleAdminUpdate } from "../lib/admin-handler.mjs";
import {
  ADMIN_BOT_CHAT_ID,
  ADMIN_BOT_TOKEN,
  ADMIN_CHAT_ID,
  BOT_TOKEN,
  USDT_ADDRESS,
  VERSION,
} from "../lib/config.mjs";
import { catalogStats } from "../lib/catalog-utils.mjs";
import { durable } from "../lib/store.mjs";

function secretFor(prefix, token) {
  if (!token) return "";
  return createHash("sha256")
    .update(`${prefix}:${token}`)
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
      controlBotConfigured: Boolean(ADMIN_BOT_TOKEN),
      controlBotChatConfigured: Boolean(ADMIN_BOT_CHAT_ID),
      durableStore: durable,
      checkedAt: new Date().toISOString(),
    });
    return;
  }

  // Telegram sends the secret set in setWebhook; reject anything else.
  // When TELEGRAM_WEBHOOK_SECRET is not set, it is derived from the bot token so
  // the header stays unforgeable without an extra plaintext secret to manage.
  const header = req.headers["x-telegram-bot-api-secret-token"];
  const storeSecret =
    process.env.TELEGRAM_WEBHOOK_SECRET || secretFor("roth-digital-webhook", BOT_TOKEN);
  const adminSecret = ADMIN_BOT_TOKEN
    ? process.env.ADMIN_WEBHOOK_SECRET || secretFor("roth-admin-webhook", ADMIN_BOT_TOKEN)
    : "";

  const fromControlBot = Boolean(adminSecret) && header === adminSecret;
  const fromStore = Boolean(storeSecret) && header === storeSecret;

  if (!fromControlBot && !fromStore) {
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
    if (update && typeof update === "object") {
      if (fromControlBot) await handleAdminUpdate(update);
      else await handleUpdate(update);
    }
  } catch (error) {
    console.error("Handler error:", error?.stack || error);
  }

  res.status(200).json({ ok: true });
}
