// Telegram webhook for the private control bot (@rothsIlluminati_bot).
// GET is a health probe; POST is the webhook Telegram calls.
import { createHash } from "node:crypto";
import { handleAdminUpdate } from "../lib/admin-handler.mjs";
import { ADMIN_BOT_CHAT_ID, ADMIN_BOT_TOKEN, VERSION } from "../lib/config.mjs";
import { durable } from "../lib/store.mjs";

function derivedSecret() {
  if (!ADMIN_BOT_TOKEN) return "";
  return createHash("sha256")
    .update(`roth-admin-webhook:${ADMIN_BOT_TOKEN}`)
    .digest("hex")
    .slice(0, 32);
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(200).json({
      ok: true,
      service: "roth-control-bot",
      mode: "webhook",
      version: VERSION,
      tokenConfigured: Boolean(ADMIN_BOT_TOKEN),
      adminChatConfigured: Boolean(ADMIN_BOT_CHAT_ID),
      durableStore: durable,
      checkedAt: new Date().toISOString(),
    });
    return;
  }

  const secret = process.env.ADMIN_WEBHOOK_SECRET || derivedSecret();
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

  try {
    if (update && typeof update === "object") await handleAdminUpdate(update);
  } catch (error) {
    console.error("Admin handler error:", error?.stack || error);
  }

  res.status(200).json({ ok: true });
}
