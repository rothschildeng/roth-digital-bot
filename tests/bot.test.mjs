// End-to-end checks over the real handlers with a mocked Telegram Bot API.
// Run with: npm test
import { createHash } from "node:crypto";

const ROOT = new URL("..", import.meta.url).pathname.replace(/\/$/, "");
process.env.TELEGRAM_BOT_TOKEN = "111111:STORE_TOKEN";
process.env.ADMIN_BOT_TOKEN = "222222:CONTROL_TOKEN";
process.env.ADMIN_CHAT_ID = "8267678772";
process.env.USDT_BEP20_ADDRESS = "0xDEADBEEF";
delete process.env.TELEGRAM_WEBHOOK_SECRET;
delete process.env.ADMIN_WEBHOOK_SECRET;
delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

const calls = [];
const reply = (data) => ({ ok: true, status: 200, json: async () => data });
globalThis.fetch = async (url, init) => {
  const u = String(url);
  const bot = u.includes("222222:") ? "admin" : "store";
  const method = u.split("/").pop();
  let payload = {};
  try {
    payload = JSON.parse(init?.body || "{}");
  } catch {
    payload = {};
  }
  calls.push({ bot, method, payload });
  return reply({ ok: true, result: { message_id: calls.length, date: 0 } });
};

const { CATALOG } = await import(`${ROOT}/catalog.mjs`);
const utils = await import(`${ROOT}/lib/catalog-utils.mjs`);
const orders = await import(`${ROOT}/lib/orders.mjs`);
const handler = await import(`${ROOT}/lib/handler.mjs`);
const adminHandler = await import(`${ROOT}/lib/admin-handler.mjs`);
const webhook = (await import(`${ROOT}/api/telegram.mjs`)).default;
const { VERSION } = await import(`${ROOT}/lib/config.mjs`);

const ADMIN = 8267678772;
const BUYER = 700000001;
const OTHER = 700000002;
let seq = 1;

const msg = (chatId, text, extra = {}) => ({
  message: {
    message_id: seq++,
    date: 0,
    chat: { id: chatId, type: "private" },
    from: { id: chatId, first_name: "Test", last_name: "User", username: `u${chatId}` },
    text,
    ...extra,
  },
});

const cb = (chatId, data) => ({
  callback_query: {
    id: `cb${seq++}`,
    from: { id: chatId, first_name: "Test", username: `u${chatId}` },
    message: { message_id: seq++, chat: { id: chatId, type: "private" }, text: "card" },
    data,
  },
});

const lastCall = (bot, method) =>
  [...calls]
    .reverse()
    .find((c) => (!bot || c.bot === bot) && (!method || c.method === method));
const lastText = (bot = "store", method = "sendMessage") => lastCall(bot, method)?.payload?.text || "";
const includes = (value, needle) => String(value).includes(needle);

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

const checks = [];
const check = (name, fn) => checks.push({ name, fn });

// ── 1. catalog is untouched ────────────────────────────────────────────
check("catalog unchanged (439 products)", () => {
  const stats = utils.catalogStats();
  if (stats.products !== 439) throw new Error(`products=${stats.products}`);
  if (stats.categories !== Object.keys(CATALOG).length) throw new Error("category mismatch");
});

// ── 2. health probe ────────────────────────────────────────────────────
check("health probe reports v4.2.0", async () => {
  const res = fakeRes();
  await webhook({ method: "GET", headers: {} }, res);
  if (res.code !== 200 || res.body.version !== VERSION) throw new Error(JSON.stringify(res.body));
  if (res.body.version !== "4.4.4") throw new Error("version not bumped");
  if (!res.body.controlBotConfigured) throw new Error("control bot missing");
});

// ── 3. /start + menu ───────────────────────────────────────────────────
check("/start shows menu with wishlist", async () => {
  await handler.handleUpdate(msg(BUYER, "/start"));
  const text = lastText();
  if (!includes(text, "Digital goods")) throw new Error(text.slice(0, 80));
  const kb = JSON.stringify(lastCall("store", "sendMessage")?.payload?.reply_markup || {});
  if (!includes(kb, '"wishlist"')) throw new Error("no wishlist button");
  if (!includes(kb, '"cat:0"')) throw new Error("no categories");
});

// ── 4. search prompt ───────────────────────────────────────────────────
check("/search asks for a query", async () => {
  await handler.handleUpdate(msg(BUYER, "/search"));
  const p = lastCall()?.payload || {};
  if (!p.reply_markup?.force_reply) throw new Error("no force_reply");
  if (!includes(p.text, "Search the store")) throw new Error(p.text);
});

// ── 5. search results ──────────────────────────────────────────────────
check("plain text search returns products", async () => {
  await handler.handleUpdate(msg(BUYER, "netflix"));
  const kb = JSON.stringify(lastCall()?.payload?.reply_markup || {});
  if (!includes(lastText(), "Results for")) throw new Error(lastText());
  if (!/"p:\d+:\d+:[^"]+"/.test(kb)) throw new Error(kb);
});

// ── 6. product page offers save ────────────────────────────────────────
check("product page has a Save button", async () => {
  await handler.handleUpdate(cb(BUYER, "p:0:0:0"));
  const view = lastCall("store", "editMessageText");
  const kb = JSON.stringify(view?.payload?.reply_markup || {});
  if (!/"w:0:0:0"/.test(kb)) throw new Error(kb);
  if (!includes(view?.payload?.text || "", "Order now")) throw new Error(view?.payload?.text);
});

// ── 7. wishlist save ───────────────────────────────────────────────────
check("wishlist saves an item", async () => {
  await handler.handleUpdate(cb(BUYER, "w:0:0:0"));
  const kb = JSON.stringify(lastCall()?.payload?.reply_markup || {});
  if (!/"wr:0:0:0"/.test(kb)) throw new Error("save did not flip to remove");
  await handler.handleUpdate(msg(BUYER, "/wishlist"));
  if (!includes(lastText(), "saved items")) throw new Error(lastText());
  if (!includes(JSON.stringify(lastCall()?.payload?.reply_markup), "p:0:0:0")) {
    throw new Error("no item button");
  }
});

// ── 8. wishlist remove ─────────────────────────────────────────────────
check("wishlist removes an item", async () => {
  await handler.handleUpdate(cb(BUYER, "wr:0:0:0"));
  await handler.handleUpdate(msg(BUYER, "/saved"));
  if (!includes(lastText(), "Nothing saved yet")) throw new Error(lastText());
});

// ── 9. order creation + admin alert ────────────────────────────────────
let orderA = null;
check("order created and mirrored to control bot", async () => {
  await handler.handleUpdate(cb(BUYER, "o:0:0:0"));
  const list = await orders.userOrders(BUYER, 5);
  orderA = list[0];
  if (!orderA) throw new Error("no order stored");
  const alert = lastCall("admin", "sendMessage");
  if (!alert || !includes(alert.payload.text, orderA.id)) throw new Error("no control-bot alert");
  if (!includes(JSON.stringify(alert.payload.reply_markup), `adm:ok:${orderA.id}`)) {
    throw new Error("no buttons");
  }
});

// ── 10. cancel button + /cancel ────────────────────────────────────────
check("buyer can cancel an unpaid order", async () => {
  const card = [...calls]
    .reverse()
    .find((c) => c.bot === "store" && includes(JSON.stringify(c.payload?.reply_markup || {}), orderA.id));
  if (!includes(JSON.stringify(card?.payload?.reply_markup || {}), `cx:${orderA.id}`)) {
    throw new Error("no cancel button");
  }
  await handler.handleUpdate(msg(BUYER, `/cancel ${orderA.id}`));
  const fresh = await orders.get(orderA.id);
  if (fresh.status !== "cancelled") throw new Error(`status=${fresh.status}`);
  if (!includes(lastText(), "Cancelled")) throw new Error(lastText());
  if (!includes(lastCall("admin")?.payload?.text || "", "cancelled")) throw new Error("admin not told");
});

// ── 11. cancel guards ──────────────────────────────────────────────────
check("cancel guards: other buyer and paid orders", async () => {
  await handler.handleUpdate(cb(BUYER, "o:0:0:0"));
  const second = (await orders.userOrders(BUYER, 5))[0];
  await handler.handleUpdate(msg(OTHER, `/cancel ${second.id}`));
  if (!includes(lastText(), "was not found")) throw new Error(lastText());
  await orders.patch(second.id, { status: "payment_reported" });
  await handler.handleUpdate(msg(BUYER, `/cancel ${second.id}`));
  if (!includes(lastText(), "can no longer be cancelled")) throw new Error(lastText());
});

// ── 12. tracking views ─────────────────────────────────────────────────
check("/track and /orders show the order", async () => {
  await handler.handleUpdate(msg(BUYER, `/track ${orderA.id}`));
  if (!includes(lastText(), orderA.id)) throw new Error(lastText());
  await handler.handleUpdate(msg(BUYER, "/orders"));
  if (!includes(lastText(), orderA.id)) throw new Error(lastText());
});

// ── 13. payment report ─────────────────────────────────────────────────
check("I've paid marks the order and alerts admin", async () => {
  const newest = (await orders.userOrders(BUYER, 5)).find((o) => o.status === "payment_reported");
  await handler.handleUpdate(
    msg(BUYER, `0x${"a".repeat(64)}`, { reply_to_message: { text: newest.id } }),
  );
  const fresh = await orders.get(newest.id);
  if (fresh.status !== "payment_reported" || !fresh.txHash) throw new Error(JSON.stringify(fresh));
  if (!includes(lastCall("admin")?.payload?.text || "", "Payment reported")) {
    throw new Error("no payment alert");
  }
});

// ── 14. deliver from the control bot ───────────────────────────────────
check("admin delivers and the buyer is notified", async () => {
  const priced = (await orders.userOrders(BUYER, 5)).find((o) => o.status === "payment_reported");
  await adminHandler.handleAdminUpdate(cb(ADMIN, `adm:ok:${priced.id}:${BUYER}`));
  const fresh = await orders.get(priced.id);
  if (fresh.status !== "delivered") throw new Error(fresh.status);
  const note = [...calls].reverse().find((c) => c.bot === "store" && c.payload?.chat_id === BUYER);
  if (!note || !includes(note.payload.text, "delivered")) throw new Error("buyer not notified");
  const stats = await orders.stats(ADMIN);
  if (stats.delivered < 1) throw new Error("delivered stat not counted");
});

// ── 15. reject + duplicate guard ───────────────────────────────────────
check("admin rejects, duplicate click is blocked", async () => {
  await handler.handleUpdate(cb(BUYER, "o:0:0:1"));
  const target = (await orders.userOrders(BUYER, 5))[0];
  await adminHandler.handleAdminUpdate(cb(ADMIN, `adm:no:${target.id}:${BUYER}`));
  if ((await orders.get(target.id)).status !== "rejected") throw new Error("not rejected");
  const before = calls.length;
  await adminHandler.handleAdminUpdate(cb(ADMIN, `adm:no:${target.id}:${BUYER}`));
  const answers = calls.slice(before).filter((c) => c.method === "answerCallbackQuery");
  if (!answers.some((c) => includes(c.payload.text, "Already marked"))) throw new Error("no guard");
});

// ── 16. control bot is private ─────────────────────────────────────────
check("control bot refuses strangers", async () => {
  await adminHandler.handleAdminUpdate(msg(555555, "/orders"));
  const text = lastText("admin");
  if (!includes(text, "Private bot")) throw new Error(text);
});

// ── 17. admin numbers ──────────────────────────────────────────────────
check("/today, /top and /paid answer", async () => {
  await adminHandler.handleAdminUpdate(msg(ADMIN, "/today"));
  if (!includes(lastText("admin"), "Today (UTC)")) throw new Error("today");
  await adminHandler.handleAdminUpdate(msg(ADMIN, "/top"));
  if (!includes(lastText("admin"), "Top products")) throw new Error("top");
  await adminHandler.handleAdminUpdate(msg(ADMIN, "/paid"));
  const paidText = lastText("admin");
  if (!includes(paidText, "Payments reported") && !includes(paidText, "No payments waiting")) {
    throw new Error(paidText);
  }
});

// ── 18. /reply through the store bot ───────────────────────────────────
check("/reply DMs a buyer through the store bot", async () => {
  await adminHandler.handleAdminUpdate(msg(ADMIN, `/reply ${BUYER} hello <b>there</b>`));
  const dm = lastCall("store", "sendMessage");
  if (String(dm.payload.chat_id) !== String(BUYER)) throw new Error("wrong chat");
  if (!includes(dm.payload.text, "hello &lt;b&gt;there")) throw new Error(dm.payload.text);
  await adminHandler.handleAdminUpdate(msg(ADMIN, "/reply nope"));
  if (!includes(lastText("admin"), "Usage")) throw new Error("no usage hint");
});

// ── 19. ban / unban ────────────────────────────────────────────────────
check("ban blocks a buyer, unban restores access", async () => {
  await adminHandler.handleAdminUpdate(msg(ADMIN, `/ban ${OTHER}`));
  await handler.handleUpdate(msg(OTHER, "/start"));
  if (!includes(lastText(), "Access blocked")) throw new Error(lastText());
  await adminHandler.handleAdminUpdate(msg(ADMIN, "/bans"));
  if (!includes(lastText("admin"), String(OTHER))) throw new Error("ban list");
  await adminHandler.handleAdminUpdate(msg(ADMIN, `/unban ${OTHER}`));
  await handler.handleUpdate(msg(OTHER, "/start"));
  if (includes(lastText(), "Access blocked")) throw new Error("still banned");
});

// ── 20. webhook secrets + routing ──────────────────────────────────────
check("webhook rejects bad secrets and routes the control bot", async () => {
  const bad = fakeRes();
  await webhook(
    { method: "POST", headers: { "x-telegram-bot-api-secret-token": "nope" }, body: {} },
    bad,
  );
  if (bad.code !== 401) throw new Error(`code=${bad.code}`);
  const adminSecret = createHash("sha256")
    .update("roth-admin-webhook:222222:CONTROL_TOKEN")
    .digest("hex")
    .slice(0, 32);
  const good = fakeRes();
  await webhook(
    {
      method: "POST",
      headers: { "x-telegram-bot-api-secret-token": adminSecret },
      body: msg(ADMIN, "/id"),
    },
    good,
  );
  if (good.code !== 200) throw new Error(`code=${good.code}`);
  if (!includes(lastText("admin"), `Chat id: <code>${ADMIN}</code>`)) {
    throw new Error(lastText("admin"));
  }
});

// ── 21. Telegram Premium: link or username delivery ─────────────────────
check("Telegram Premium offers link or username delivery", async () => {
  const [row] = utils.searchProducts("telegram premium", 1);
  if (!row) throw new Error("no Telegram Premium product");
  const item = utils.productAt(row.ci, row.bi, row.ref);
  if (item.info.text !== "11.00 USDT") throw new Error(item.info.text);
  if (!item.delivery.includes("username")) throw new Error("no delivery modes");

  await handler.handleUpdate(cb(BUYER, `p:${row.ci}:${row.bi}:${row.ref}`));
  const card = JSON.stringify(lastCall("store", "editMessageText")?.payload?.reply_markup || {});
  if (!includes(card, `o:${row.ci}:${row.bi}:${row.ref}:link`)) throw new Error(card);
  if (!includes(card, `o:${row.ci}:${row.bi}:${row.ref}:username`)) throw new Error(card);

  await handler.handleUpdate(cb(BUYER, `o:${row.ci}:${row.bi}:${row.ref}:username`));
  const prompt = lastCall("store", "sendMessage")?.payload || {};
  if (!prompt.reply_markup?.force_reply) throw new Error("no username prompt");
  if (!includes(prompt.text, "Telegram username")) throw new Error(prompt.text);

  await handler.handleUpdate(msg(BUYER, "@buyerhandle"));
  if (!includes(lastText(), "@buyerhandle")) throw new Error(lastText());
  if (!includes(lastText("admin"), "@buyerhandle")) throw new Error("admin not told");
});

let failed = 0;
for (const [index, item] of checks.entries()) {
  try {
    await item.fn();
    console.log(`${String(index + 1).padStart(2, "0")}/${checks.length} PASS  ${item.name}`);
  } catch (error) {
    failed += 1;
    console.log(
      `${String(index + 1).padStart(2, "0")}/${checks.length} FAIL  ${item.name}\n        ${error?.message || error}`,
    );
  }
}
console.log(`\n${checks.length - failed}/${checks.length} checks passed (${calls.length} Telegram calls mocked)`);
process.exit(failed ? 1 : 0);
