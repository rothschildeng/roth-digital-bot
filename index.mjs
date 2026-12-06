// Long-polling entry point (local development, Render, any long-running host).
// On Vercel the webhook in api/telegram.mjs is used instead.
import { BOT_TOKEN } from "./lib/config.mjs";
import { handleUpdate } from "./lib/handler.mjs";
import { call } from "./lib/telegram.mjs";

if (!BOT_TOKEN) {
  console.error("FATAL: TELEGRAM_BOT_TOKEN env var is not set.");
  process.exit(1);
}

if (!process.env.TELEGRAM_BOT_TOKEN) {
  console.warn("Using fallback env var Bottoken; prefer TELEGRAM_BOT_TOKEN.");
}

let offset = 0;

// Telegram keeps updates for 24h. Starting at offset 0 replays every one of them
// after a restart (duplicate replies), so drain the backlog before serving.
async function skipBacklog() {
  try {
    for (let i = 0; i < 50; i += 1) {
      const res = await call("getUpdates", { offset, timeout: 0, limit: 100 });
      if (!res.ok || !res.result?.length) return;
      offset = res.result[res.result.length - 1].update_id + 1;
    }
  } catch (error) {
    console.error("Backlog skip error:", error.message);
  }
}

async function pollLoop() {
  await skipBacklog();
  let errors = 0;

  while (true) {
    try {
      const res = await call("getUpdates", { offset, timeout: 25 }, { timeout: 35_000 });
      if (res.ok) {
        errors = 0;
        for (const update of res.result || []) {
          offset = update.update_id + 1;
          await handleUpdate(update);
        }
      } else {
        errors += 1;
        console.error("getUpdates error:", res.description);
      }
    } catch (error) {
      errors += 1;
      console.error("Poll error:", error.message);
    }

    const delay = errors === 0 ? 300 : Math.min(30_000, 1_000 * 2 ** Math.min(errors, 5));
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
}

console.log("🤖 ROTH DIGITAL bot started (polling mode)");
pollLoop().catch((error) => {
  console.error("FATAL:", error);
  process.exit(1);
});

export { handleUpdate };
