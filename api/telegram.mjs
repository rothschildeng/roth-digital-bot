// Telegram webhook endpoint for Vercel.
// Vercel functions are short-lived, so the bot must not long-poll here: Telegram
// pushes each update to this URL instead (set with setWebhook).
import { createHash } from "node:crypto";

process.env.BOT_MODE = "webhook";

const { handleUpdate } = await import("../index.mjs");

function deriveSecret() {
  const token = process.env.TELEGRAM_BOT_TOKEN || process.env.Bottoken || "";
  if (!token) return "";
  return createHash("sha256").update(`roth-digital-webhook:${token}`).digest("hex").slice(0, 32);
}

export default async function handler(req, res) {
  // Health probe (browser / uptime checks)
  if (req.method !== "POST") {
    res.status(200).json({ ok: true, service: "roth-digital-bot", mode: "webhook" });
    return;
  }

  // Telegram sends the secret set in setWebhook; reject anything else.
  // When TELEGRAM_WEBHOOK_SECRET is not set, it is derived from the bot token so
  // the header stays unforgeable without an extra plaintext secret to manage.
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET || deriveSecret();
  if (secret && req.headers["x-telegram-bot-api-secret-token"] !== secret) {
    res.status(401).json({ ok: false });
    return;
  }

  let update = req.body;
  if (typeof update === "string") {
    try { update = JSON.parse(update); } catch { update = null; }
  }

  // Always answer 200 so Telegram does not retry the same update forever.
  try {
    if (update && typeof update === "object") await handleUpdate(update);
  } catch (e) {
    console.error("Handler error:", e && e.message);
  }
  res.status(200).json({ ok: true });
}
