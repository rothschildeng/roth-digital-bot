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
const wallet = await import(`${ROOT}/lib/wallet.mjs`);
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
const addressSent = () =>
  calls.some(
    (c) =>
      c.bot === "store" &&
      c.payload?.chat_id === BUYER &&
      includes(c.payload?.text || "", "0xDEADBEEF"),
  );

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
check("health probe reports the current version", async () => {
  const res = fakeRes();
  await webhook({ method: "GET", headers: {} }, res);
  if (res.code !== 200 || res.body.version !== VERSION) throw new Error(JSON.stringify(res.body));
  if (res.body.version !== "4.6.1") throw new Error("version not bumped");
  if (!res.body.controlBotConfigured) throw new Error("control bot missing");
});

// ── 3. /start + menu ───────────────────────────────────────────────────
check("/start shows menu with wallet and wishlist", async () => {
  await handler.handleUpdate(msg(BUYER, "/start"));
  const text = lastText();
  if (!includes(text, "Digital goods")) throw new Error(text.slice(0, 80));
  const kb = JSON.stringify(lastCall("store", "sendMessage")?.payload?.reply_markup || {});
  if (!includes(kb, '"wishlist"')) throw new Error("no wishlist button");
  if (!includes(kb, '"balance"')) throw new Error("no wallet button");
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

// ── 9. buy without balance: top-up screen, no address, no order ─────────
check("buying without balance shows the wallet top-up option", async () => {
  const before = (await orders.userOrders(BUYER, 5)).length;
  await handler.handleUpdate(cb(BUYER, "o:0:0:0"));
  const text = lastText();
  if (!includes(text, "Wallet balance needed")) throw new Error(text);
  if (!includes(text, "Add at least")) throw new Error("no shortfall");
  const kb = JSON.stringify(lastCall("store", "sendMessage")?.payload?.reply_markup || {});
  if (!includes(kb, '"deposit"')) throw new Error("no deposit button");
  if (addressSent()) throw new Error("deposit address leaked into checkout");
  const after = (await orders.userOrders(BUYER, 5)).length;
  if (after !== before) throw new Error("order created without payment");
  if ((await wallet.balance(BUYER)) !== 0) throw new Error("balance moved");
});

// ── 10. /balance ───────────────────────────────────────────────────────
check("/balance shows an empty wallet", async () => {
  await handler.handleUpdate(msg(BUYER, "/balance"));
  if (!includes(lastText(), "$0.00")) throw new Error(lastText());
  if (!includes(lastText(), "Deposit")) throw new Error(lastText());
});

// ── 11. deposit → admin credit → wallet balance ────────────────────────
check("deposit proof is credited by the control bot", async () => {
  await handler.handleUpdate(cb(BUYER, "depamt:30"));
  if (!includes(lastCall("store", "editMessageText")?.payload?.text || "", "Deposit $30")) {
    throw new Error("amount screen missing");
  }
  await handler.handleUpdate(cb(BUYER, "depmeth:usdt:30"));
  const details = lastCall("store", "editMessageText");
  if (!includes(details?.payload?.text || "", "0xDEADBEEF")) {
    throw new Error("deposit address missing on the deposit screen");
  }
  const detailKb = JSON.stringify(details?.payload?.reply_markup || {});
  if (!includes(detailKb, "depay:30:usdt")) throw new Error(detailKb);

  await handler.handleUpdate(cb(BUYER, "depay:30:usdt"));
  if (!lastCall("store", "sendMessage")?.payload?.reply_markup?.force_reply) {
    throw new Error("no proof prompt");
  }

  await handler.handleUpdate(msg(BUYER, `0x${"b".repeat(64)}`));
  if (!includes(lastText(), "Deposit submitted")) throw new Error(lastText());

  const alert = lastCall("admin", "sendMessage");
  if (!includes(alert?.payload?.text || "", "Deposit DP-")) throw new Error(alert?.payload?.text);
  const depKb = JSON.stringify(alert?.payload?.reply_markup || {});
  const depId = depKb.match(/dep:ok:(DP-[A-Z0-9]+)/)?.[1];
  if (!depId) throw new Error(depKb);

  await adminHandler.handleAdminUpdate(cb(ADMIN, `dep:ok:${depId}`));
  // $30 deposit + $4 bonus = $34 credited, exactly what the screen promised.
  if ((await wallet.balance(BUYER)) !== 3400) throw new Error(`balance=${await wallet.balance(BUYER)}`);
  const credit = [...calls]
    .reverse()
    .find((c) => c.bot === "store" && c.payload?.chat_id === BUYER && includes(c.payload?.text || "", "Wallet credited"));
  if (!credit) throw new Error("buyer not told about the credit");
});

// ── 12. buy from wallet balance ────────────────────────────────────────
let orderA = null;
check("order is paid from the wallet and mirrored to the control bot", async () => {
  await wallet.credit(BUYER, 20000);
  await handler.handleUpdate(cb(BUYER, "o:0:0:0"));
  orderA = (await orders.userOrders(BUYER, 5))[0];
  if (!orderA) throw new Error("no order stored");
  if (orderA.status !== "paid" || orderA.payment !== "wallet") throw new Error(orderA.status);
  const card = lastCall("store", "sendMessage");
  if (!includes(card?.payload?.text || "", orderA.id)) throw new Error(card?.payload?.text);
  if (includes(card?.payload?.text || "", "0xDEADBEEF")) throw new Error("address on order card");
  if (!includes(card?.payload?.text || "", "wallet balance")) throw new Error(card?.payload?.text);
  const alert = lastCall("admin", "sendMessage");
  if (!alert || !includes(alert.payload.text, orderA.id)) throw new Error("no control-bot alert");
  if (!includes(JSON.stringify(alert.payload.reply_markup), `adm:ok:${orderA.id}`)) {
    throw new Error("no buttons");
  }
});

// ── 13. tracking views ─────────────────────────────────────────────────
check("/track and /orders show the order", async () => {
  await handler.handleUpdate(msg(BUYER, `/track ${orderA.id}`));
  if (!includes(lastText(), orderA.id)) throw new Error(lastText());
  await handler.handleUpdate(msg(BUYER, "/orders"));
  if (!includes(lastText(), orderA.id)) throw new Error(lastText());
});

// ── 14. paid orders cannot be cancelled ────────────────────────────────
check("a wallet-paid order cannot be cancelled", async () => {
  await handler.handleUpdate(msg(OTHER, `/cancel ${orderA.id}`));
  if (!includes(lastText(), "was not found")) throw new Error(lastText());
  await handler.handleUpdate(msg(BUYER, `/cancel ${orderA.id}`));
  if (!includes(lastText(), "can no longer be cancelled")) throw new Error(lastText());
});

// ── 15. deliver from the control bot ───────────────────────────────────
check("admin delivers a wallet order and the buyer is notified", async () => {
  await adminHandler.handleAdminUpdate(cb(ADMIN, `adm:ok:${orderA.id}:${BUYER}`));
  if ((await orders.get(orderA.id)).status !== "delivered") throw new Error("not delivered");
  const note = [...calls].reverse().find((c) => c.bot === "store" && c.payload?.chat_id === BUYER);
  if (!note || !includes(note.payload.text, "delivered")) throw new Error("buyer not notified");
  const stats = await orders.stats(ADMIN);
  if (stats.delivered < 1) throw new Error("delivered stat not counted");
});

// ── 16. legacy order: I've paid still reports to admin ─────────────────
check("I've paid on an unpaid order reports to the control bot", async () => {
  await handler.handleUpdate(cb(BUYER, "o:0:0:1"));
  const target = (await orders.userOrders(BUYER, 5))[0];
  await orders.patch(target.id, { status: "awaiting_payment", payment: "usdt" });
  await handler.handleUpdate(cb(BUYER, `pay:${target.id}`));
  const fresh = await orders.get(target.id);
  if (fresh.status !== "payment_reported") throw new Error(fresh.status);
  if (!includes(lastCall("admin")?.payload?.text || "", "Payment reported")) {
    throw new Error("no payment alert");
  }
});

// ── 17. reject + duplicate guard ───────────────────────────────────────
check("admin rejects a wallet order, the money is refunded once", async () => {
  await handler.handleUpdate(cb(BUYER, "o:0:0:2"));
  const target = (await orders.userOrders(BUYER, 5))[0];
  const beforeCents = await wallet.balance(BUYER);
  await adminHandler.handleAdminUpdate(cb(ADMIN, `adm:no:${target.id}:${BUYER}`));
  if ((await orders.get(target.id)).status !== "rejected") throw new Error("not rejected");

  const priceCents = Math.round(Number(target.amount) * 100);
  if ((await wallet.balance(BUYER)) !== beforeCents + priceCents) {
    throw new Error(`refund missing: ${await wallet.balance(BUYER)} vs ${beforeCents + priceCents}`);
  }
  const note = [...calls]
    .reverse()
    .find(
      (c) =>
        c.bot === "store" &&
        String(c.payload?.chat_id) === String(BUYER) &&
        includes(c.payload?.text || "", "refunded"),
    );
  if (!note) throw new Error("buyer not told about the refund");

  const clicks = calls.length;
  await adminHandler.handleAdminUpdate(cb(ADMIN, `adm:no:${target.id}:${BUYER}`));
  const answers = calls.slice(clicks).filter((c) => c.method === "answerCallbackQuery");
  if (!answers.some((c) => includes(c.payload.text, "Already marked"))) throw new Error("no guard");
  if ((await wallet.balance(BUYER)) !== beforeCents + priceCents) throw new Error("refunded twice");
});

// ── 18. control bot is private ─────────────────────────────────────────
check("control bot refuses strangers", async () => {
  await adminHandler.handleAdminUpdate(msg(555555, "/orders"));
  const text = lastText("admin");
  if (!includes(text, "Private bot")) throw new Error(text);
});

// ── 19. admin numbers + deposits ───────────────────────────────────────
check("/today, /top, /paid and /deposits answer", async () => {
  await adminHandler.handleAdminUpdate(msg(ADMIN, "/today"));
  if (!includes(lastText("admin"), "Today (UTC)")) throw new Error("today");
  await adminHandler.handleAdminUpdate(msg(ADMIN, "/top"));
  if (!includes(lastText("admin"), "Top products")) throw new Error("top");
  await adminHandler.handleAdminUpdate(msg(ADMIN, "/paid"));
  const paidText = lastText("admin");
  if (!includes(paidText, "Payments reported") && !includes(paidText, "No payments waiting")) {
    throw new Error(paidText);
  }
  await adminHandler.handleAdminUpdate(msg(ADMIN, "/deposits"));
  if (!includes(lastText("admin"), "No deposits waiting")) throw new Error(lastText("admin"));
});

// ── 20. /reply through the store bot ───────────────────────────────────
check("/reply DMs a buyer through the store bot", async () => {
  await adminHandler.handleAdminUpdate(msg(ADMIN, `/reply ${BUYER} hello <b>there</b>`));
  const dm = lastCall("store", "sendMessage");
  if (String(dm.payload.chat_id) !== String(BUYER)) throw new Error("wrong chat");
  if (!includes(dm.payload.text, "hello &lt;b&gt;there")) throw new Error(dm.payload.text);
  await adminHandler.handleAdminUpdate(msg(ADMIN, "/reply nope"));
  if (!includes(lastText("admin"), "Usage")) throw new Error("no usage hint");
});

// ── 21. ban / unban ────────────────────────────────────────────────────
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

// ── 22. /credit adds funds and notifies the buyer ──────────────────────
check("/credit tops up a wallet", async () => {
  const before = await wallet.balance(OTHER);
  await adminHandler.handleAdminUpdate(msg(ADMIN, `/credit ${OTHER} 25`));
  const after = await wallet.balance(OTHER);
  if (after !== before + 2500) throw new Error(`balance=${after}`);
  const note = [...calls]
    .reverse()
    .find(
      (c) =>
        c.bot === "store" &&
        String(c.payload?.chat_id) === String(OTHER) &&
        includes(c.payload?.text || "", "Wallet credited"),
    );
  if (!note) throw new Error("buyer not notified");
  await adminHandler.handleAdminUpdate(msg(ADMIN, "/credit nope"));
  if (!includes(lastText("admin"), "Usage")) throw new Error("no usage hint");
});

// ── 23. start-again broadcast ──────────────────────────────────────────
check("/startall broadcasts the restart message", async () => {
  const before = calls.length;
  await adminHandler.handleAdminUpdate(msg(ADMIN, "/startall"));
  const sent = calls
    .slice(before)
    .filter((c) => c.bot === "store" && c.method === "sendMessage" && includes(c.payload?.text || "", "start again"));
  if (!sent.length) throw new Error("no broadcast sent");
  if (!sent.some((c) => String(c.payload.chat_id) === String(BUYER))) throw new Error("buyer missed");
  const kb = JSON.stringify(sent[0].payload.reply_markup || {});
  if (!includes(kb, "Start again")) throw new Error(kb);
  if (!includes(lastText("admin"), "broadcast sent")) throw new Error(lastText("admin"));
});

// ── 24. webhook secrets + routing ──────────────────────────────────────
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

// ── 25. Telegram Premium: link or username delivery ─────────────────────
check("Telegram Premium offers link or username delivery", async () => {
  const [row] = utils.searchProducts("telegram premium", 1);
  if (!row) throw new Error("no Telegram Premium product");
  const item = utils.productAt(row.ci, row.bi, row.ref);
  if (item.info.text !== "11.00 USDT") throw new Error(item.info.text);
  if (!item.delivery.includes("username")) throw new Error("no delivery modes");

  await wallet.credit(BUYER, 5000);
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

// ── 26. game top-ups: game ID first, then payment ──────────────────────
check("game top-ups ask for a game ID first and remember it", async () => {
  const [row] = utils.searchProducts("free fire 1060", 1);
  if (!row) throw new Error("no game pack");
  await wallet.credit(BUYER, 20000);
  const before = (await orders.userOrders(BUYER, 5)).length;

  await handler.handleUpdate(cb(BUYER, `o:${row.ci}:${row.bi}:${row.ref}`));
  const prompt = lastCall("store", "sendMessage")?.payload || {};
  if (!prompt.reply_markup?.force_reply) throw new Error("no game id prompt");
  if (!includes(prompt.text, "Game ID")) throw new Error(prompt.text);
  if ((await orders.userOrders(BUYER, 5)).length !== before) {
    throw new Error("order created before the game id");
  }

  await handler.handleUpdate(msg(BUYER, "FF-987654321"));
  const first = (await orders.userOrders(BUYER, 5))[0];
  if (first.gameId !== "FF-987654321") throw new Error(`gameId=${first.gameId}`);
  if (!includes(lastCall("admin", "sendMessage")?.payload?.text || "", "FF-987654321")) {
    throw new Error("admin alert missing the game id");
  }

  await handler.handleUpdate(cb(BUYER, `o:${row.ci}:${row.bi}:${row.ref}`));
  const savedCard = lastCall("store", "sendMessage");
  if (!includes(savedCard?.payload?.text || "", "FF-987654321")) {
    throw new Error("saved game id not offered");
  }
  const kb = JSON.stringify(savedCard?.payload?.reply_markup || {});
  if (!includes(kb, "gok")) throw new Error(kb);

  await handler.handleUpdate(cb(BUYER, "gok"));
  const second = (await orders.userOrders(BUYER, 5))[0];
  if (second.gameId !== "FF-987654321") throw new Error("saved id not used");
  if (second.id === first.id) throw new Error("no new order");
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
