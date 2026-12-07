// Thin Telegram Bot API client.
// - never throws on a single failed call: callers get { ok: false, description }
// - honours `parameters.retry_after` on 429 and retries server errors
// - treats "message is not modified" as success for edits
// `call` talks to the store bot, `callAdmin` to the private control bot.
import { ADMIN_BOT_API_BASE, API_BASE } from "./config.mjs";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function callWith(base, method, payload = {}, options = {}) {
  const attempts = options.attempts ?? 3;
  const timeout = options.timeout ?? 10_000;

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const res = await fetch(`${base}/${method}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeout),
      });

      let data = null;
      try {
        data = await res.json();
      } catch {
        data = { ok: false, description: `HTTP ${res.status}` };
      }

      if (res.ok && data && data.ok) return data;

      const description = data?.description || `HTTP ${res.status}`;
      if (description.includes("message is not modified")) {
        return { ok: true, result: null };
      }

      const retryAfter = data?.parameters?.retry_after;
      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable) return { ok: false, description };
      await sleep(retryAfter ? retryAfter * 1000 : 600 * (attempt + 1));
    } catch (error) {
      if (attempt === attempts - 1) {
        return { ok: false, description: error?.message || "network error" };
      }
      await sleep(400 * (attempt + 1));
    }
  }

  return { ok: false, description: "retries exhausted" };
}

export function call(method, payload = {}, options = {}) {
  return callWith(API_BASE, method, payload, options);
}

// Falls back to the store bot when no control bot token is configured, so the
// store keeps working with a single bot.
export function callAdmin(method, payload = {}, options = {}) {
  return callWith(ADMIN_BOT_API_BASE || API_BASE, method, payload, options);
}

export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
