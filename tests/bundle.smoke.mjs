// Smoke test for the minified Vercel bundle (api/telegram.mjs -> dist).
// Run with: node tests/bundle.smoke.mjs /path/to/telegram.mjs
import { createHash } from "node:crypto";

process.env.TELEGRAM_BOT_TOKEN = "111111:STORE_TOKEN";
process.env.ADMIN_BOT_TOKEN = "222222:CONTROL_TOKEN";
process.env.ADMIN_CHAT_ID = "8267678772";
process.env.USDT_BEP20_ADDRESS = "0xDEADBEEF";
delete process.env.TELEGRAM_WEBHOOK_SECRET;
delete process.env.ADMIN_WEBHOOK_SECRET;

const target = process.argv[2];
if (!target) {
  console.error("usage: node tests/bundle.smoke.mjs <bundle.mjs>");
  process.exit(2);
}

const calls = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const u = String(url);
  // The deployment loader fetches its bundle from GitHub; let that one through.
  if (u.includes("raw.githubusercontent.com")) return realFetch(url, init);
  let payload = {};
  try {
    payload = JSON.parse(init?.body || "{}");
  } catch {
    payload = {};
  }
  calls.push({ bot: u.includes("222222:") ? "admin" : "store", method: u.split("/").pop(), payload });
  return { ok: true, status: 200, json: async () => ({ ok: true, result: { message_id: calls.length } }) };
};

const webhook = (await import(target)).default;

function fakeRes() {
  return {
    code: 0,
    body: null,
    status(code) {
      this.code = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

const health = fakeRes();
await webhook({ method: "GET", headers: {} }, health);
if (health.code !== 200 || health.body.version !== "4.2.0") {
  throw new Error(`health: ${JSON.stringify(health.body)}`);
}
if (health.body.products !== 409) throw new Error("catalog size changed");

const storeSecret = createHash("sha256")
  .update("roth-digital-webhook:111111:STORE_TOKEN")
  .digest("hex")
  .slice(0, 32);
const adminSecret = createHash("sha256")
  .update("roth-admin-webhook:222222:CONTROL_TOKEN")
  .digest("hex")
  .slice(0, 32);

const bad = fakeRes();
await webhook({ method: "POST", headers: { "x-telegram-bot-api-secret-token": "nope" }, body: {} }, bad);
if (bad.code !== 401) throw new Error("bad secret accepted");

const buyer = 700000123;
const storeUpdate = {
  update_id: 1,
  message: {
    message_id: 1,
    date: 0,
    chat: { id: buyer, type: "private" },
    from: { id: buyer, first_name: "Smoke", username: "smoke" },
    text: "/wishlist",
  },
};
const storeRes = fakeRes();
await webhook({ method: "POST", headers: { "x-telegram-bot-api-secret-token": storeSecret }, body: storeUpdate }, storeRes);
if (storeRes.code !== 200) throw new Error("store webhook failed");
const wish = calls.find((c) => c.method === "sendMessage" && c.payload.chat_id === buyer);
if (!wish || !String(wish.payload.text).includes("Nothing saved yet")) {
  throw new Error(`wishlist reply missing: ${JSON.stringify(wish)}`);
}

const adminRes = fakeRes();
await webhook(
  {
    method: "POST",
    headers: { "x-telegram-bot-api-secret-token": adminSecret },
    body: {
      update_id: 2,
      message: {
        message_id: 2,
        date: 0,
        chat: { id: 8267678772, type: "private" },
        from: { id: 8267678772, first_name: "Owner" },
        text: "/today",
      },
    },
  },
  adminRes,
);
if (adminRes.code !== 200) throw new Error("admin webhook failed");
const today = calls.filter((c) => c.bot === "admin" && c.method === "sendMessage").pop();
if (!today || !String(today.payload.text).includes("Today (UTC)")) {
  throw new Error("admin /today missing");
}

console.log(`bundle smoke OK: health v${health.body.version}, ${health.body.products} products, wishlist + admin routing work`);
