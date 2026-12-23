// ROTH DIGITAL Menu Bot v3 - FULL CATALOG + PREMIUM DESIGN
import { CATALOG } from "./catalog.mjs";

// Canonical name is TELEGRAM_BOT_TOKEN; `Bottoken` is accepted as a fallback
// because that is how the secret is stored in the current project settings.
const TOKEN = process.env.TELEGRAM_BOT_TOKEN || process.env.Bottoken;
if (!TOKEN) {
  console.error("FATAL: TELEGRAM_BOT_TOKEN env var is not set.");
  process.exit(1);
}
if (!process.env.TELEGRAM_BOT_TOKEN) {
  console.warn("Using fallback env var Bottoken; prefer TELEGRAM_BOT_TOKEN.");
}
const API = `https://api.telegram.org/bot${TOKEN}`;

// ═══════════ ADMIN + PAYMENT ═══════════
// Secret is stored as `Usdtbep20` in project settings; canonical aliases also work.
const ADMIN_USERNAME = (process.env.ADMIN_USERNAME || "nyxarok").replace(/^@/, "");
const SUPPORT_HANDLE = `@${ADMIN_USERNAME}`;
const USDT_ADDRESS = (
  process.env.USDT_BEP20_ADDRESS ||
  process.env.Usdtbep20 ||
  process.env.USDT_ADDRESS ||
  ""
).trim();
const PAYMENT_NETWORK = "BEP20 (BSC)";
const ADMIN_CHAT_ID = (process.env.ADMIN_CHAT_ID || "").trim();
if (!USDT_ADDRESS) {
  console.warn("USDT deposit address not set; order messages will point buyers to support.");
}
const PAYMENT_LINES = USDT_ADDRESS
  ? `Deposit address (tap to copy):\n<code>${USDT_ADDRESS}</code>\n`
  : `Deposit address: contact ${SUPPORT_HANDLE}\n`;

async function call(method, payload = {}) {
  const res = await fetch(`${API}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return res.json();
}

// ═══════════ PRICES (all shown in USDT) ═══════════
// Catalog amounts are stored in their original currency; everything the bot
// prints is converted to USDT with these fixed reference rates.
const INR_PER_USDT = 88;
const GBP_USDT = 1.27;
const EUR_USDT = 1.08;
const IDR_PER_USDT = 16200;
const USDT_DECIMALS = 2;

function toUSDT(price) {
  if (typeof price === "number") return `${price.toFixed(USDT_DECIMALS)} USDT`;
  const raw = String(price).trim();
  const plus = raw.endsWith("+") ? "+" : "";
  const body = raw.replace(/\+$/, "").replace(/,/g, "").trim();
  const m = body.match(/^([₹£$€])?\s*([\d.]+)\s*([KM])?\s*([A-Z]{3})?$/);
  if (!m) return raw;
  const [, symbol, amountStr, mult, code] = m;
  let usdt = parseFloat(amountStr);
  if (!Number.isFinite(usdt)) return raw;
  if (mult === "K") usdt *= 1000;
  if (mult === "M") usdt *= 1e6;
  if (symbol === "₹") usdt /= INR_PER_USDT;
  else if (symbol === "£") usdt *= GBP_USDT;
  else if (symbol === "€") usdt *= EUR_USDT;
  else if (!symbol && code === "IDR") usdt /= IDR_PER_USDT;
  else if (!symbol && !code) return raw;
  return `${usdt.toFixed(USDT_DECIMALS)} USDT${plus}`;
}

// ═══════════ KEYBOARDS ═══════════
const MAIN_MENU = {
  inline_keyboard: [
    [{ text: "Indian gift cards", callback_data: "cat:gc_india" }, { text: "International cards", callback_data: "cat:gc_intl" }],
    [{ text: "Game top-ups", callback_data: "cat:games" }, { text: "Streaming", callback_data: "cat:streaming" }],
    [{ text: "AI & subscriptions", callback_data: "cat:premium" }, { text: "Virtual cards (VCC)", callback_data: "cat:vcc" }],
    [{ text: "Card shop (BIN)", callback_data: "cat:cardshop" }, { text: "Electronics", callback_data: "cat:electronics" }],
    [{ text: "💳 Deposit USDT", callback_data: "deposit" }],
    [{ text: "Contact", callback_data: "contact" }, { text: "Help", callback_data: "help" }],
  ],
};

const BACK_MENU = { inline_keyboard: [[{ text: "Main menu", callback_data: "main_menu" }]] };

function brandKeyboard(catKey, brand) {
  const rows = [];
  const brands = CATALOG[catKey].brands;
  const items = brands[brand];
  const prefix = catKey;
  if (catKey === "cardshop") {
    const b = items;
    if (b.monthly) rows.push([{ text: `Monthly · ${toUSDT(b.monthly)}`, callback_data: `buy:${prefix}:${brand}:monthly` }]);
    if (b.yearly) rows.push([{ text: `Yearly · ${toUSDT(b.yearly)}`, callback_data: `buy:${prefix}:${brand}:yearly` }]);
    if (b.lifetime) rows.push([{ text: `Lifetime · ${toUSDT(b.lifetime)}`, callback_data: `buy:${prefix}:${brand}:lifetime` }]);
  } else if (catKey === "electronics") {
    items.forEach((p, i) => rows.push([{ text: `${p.label} — ${toUSDT(p.pay)}`, callback_data: `buy:${prefix}:${brand}:${i}` }]));
  } else {
    items.forEach((p, i) => {
      const text = p.get ? `${toUSDT(p.get)} → ${toUSDT(p.pay)}` : `${p.label} — ${toUSDT(p.pay)}`;
      rows.push([{ text: text, callback_data: `buy:${prefix}:${brand}:${i}` }]);
    });
  }
  rows.push([{ text: "Back", callback_data: `back:${catKey}` }]);
  rows.push([{ text: "Main menu", callback_data: "main_menu" }]);
  return { inline_keyboard: rows };
}

function catKeyboard(catKey) {
  const rows = [];
  for (const [brand, items] of Object.entries(CATALOG[catKey].brands)) {
    const count = Array.isArray(items) ? items.length : 1;
    rows.push([{ text: `${brand} (${count})`, callback_data: `brand:${catKey}:${brand}` }]);
  }
  rows.push([{ text: "Main menu", callback_data: "main_menu" }]);
  return { inline_keyboard: rows };
}

// ═══════════ MESSAGES ═══════════
function welcomeMsg() {
  return `<b>ROTH DIGITAL</b>
Digital goods, delivered fast.

Gift cards · Game top-ups · Streaming · AI subscriptions · VCC · Electronics

All prices in USDT.
Choose a category to continue.

Support: ${SUPPORT_HANDLE}`;
}

function catMsg(catKey) {
  const c = CATALOG[catKey];
  let n = 0;
  for (const items of Object.values(c.brands)) n += Array.isArray(items) ? items.length : 1;
  return `<b>${c.title}</b>\n\n${n} products · All prices in USDT\nSelect a brand below.`;
}

function brandMsg(catKey, brand) {
  const c = CATALOG[catKey];
  const items = c.brands[brand];
  // brand names already carry their own emoji; adding the category emoji doubled it
  let body = `<b>${brand}</b>\n\n`;
  if (catKey === "cardshop") {
    const b = items;
    const plans = [
      ["Monthly", b.monthly],
      ["Yearly", b.yearly],
      ["Lifetime", b.lifetime],
    ].filter(([, v]) => v != null);
    for (const [label, v] of plans) body += `${label}: <b>${toUSDT(v)}</b>\n`;
  } else {
    items.forEach((p) => {
      if (p.get) body += `${toUSDT(p.get)} → <b>${toUSDT(p.pay)}</b>\n`;
      else body += `${p.label} → <b>${toUSDT(p.pay)}</b>\n`;
    });
  }
  body += `\nSelect an item to order.`;
  return body;
}

function orderInfo(catKey, brand, idx) {
  const items = CATALOG[catKey]?.brands?.[brand];
  if (!items) return null;
  if (catKey === "cardshop") {
    if (items[idx] === undefined || items[idx] === null) return null;
    return { name: `${brand} (${idx})`, price: toUSDT(items[idx]) };
  }
  const num = Number.parseInt(idx, 10);
  const p = Array.isArray(items) ? items[num] : undefined;
  if (!p) return null;
  return {
    name: p.get ? `${brand} — ${toUSDT(p.get)}` : `${brand} — ${p.label}`,
    price: toUSDT(p.pay),
  };
}

function buyMsg(catKey, brand, idx) {
  const o = orderInfo(catKey, brand, idx);
  if (!o) return null;
  return `<b>Order created</b>\n\nProduct: ${o.name}\nPrice: <b>${o.price}</b>\n\nPayment — USDT on ${PAYMENT_NETWORK}\n${PAYMENT_LINES}\nAdmin will confirm once payment is received.\nSupport: ${SUPPORT_HANDLE}`;
}

function paidPromptMsg(o) {
  return `<b>Payment check</b>\n\nOrder: ${o.name}\nAmount: <b>${o.price}</b>\n\nSend your transaction hash here. It starts with 0x and is 66 characters long.\nAdmin will check the payment and confirm your order.\n\nSupport: ${SUPPORT_HANDLE}`;
}

function depositMsg() {
  if (!USDT_ADDRESS) {
    return `<b>Deposit USDT</b>\n\nDeposit address is being updated.\nContact ${SUPPORT_HANDLE} to get the address.`;
  }
  return `<b>Deposit USDT</b>\n\nNetwork: <b>${PAYMENT_NETWORK}</b> only\nAddress (tap to copy):\n<code>${USDT_ADDRESS}</code>\n\nSend only USDT on ${PAYMENT_NETWORK}. Coins or networks other than this cannot be recovered.\n\nAfter sending, message ${SUPPORT_HANDLE} with the transaction hash and your Telegram username. Admin will check the payment and confirm your order.`;
}

const CONTACT_MSG = `<b>Contact</b>\n\nTelegram: ${SUPPORT_HANDLE}\nProof channel: @ROTH_PROOF\nHours: 24/7\n\nAverage reply time: under 15 minutes.`;

const ABOUT_MSG = `<b>About ROTH DIGITAL</b>\n\nDigital goods store serving 10,000+ customers in 40+ countries.\n\nSecure transactions\nInstant delivery\nVerified sources\nHuman support, 24/7\n\nPremium quality. Zero hassle.`;

const DEALS_MSG = `<b>Top sellers</b>\n\nFree Fire 1060 💎 — <b>3.00 USDT</b>\nNetflix 1M Premium 4K — <b>1.81 USDT</b>\nChatGPT Plus FW — <b>5.00 USDT</b>\nSpotify Premium 3M — <b>6.00 USDT</b>\nSteam Wallet 25 — <b>21.99 USDT</b>\n\nBrowse the store for all products.`;

const HELP_MSG = `<b>How to order</b>\n\n1. Choose a category\n2. Pick a brand\n3. Select a product\n4. Pay in USDT — tap Deposit for the address\n5. Tap I have paid and send your transaction hash\n6. Admin confirms and delivers\n\n<b>Delivery times</b>\nGift cards — instant\nGame top-ups — 5–15 min\nStreaming — instant\nVCC — 10–30 min\nElectronics — 24–48 h\n\nNeed help? Tap Contact.`;

// ═══════════ HANDLER ═══════════
let offset = 0;
const pendingOrders = new Map();
const TX_HASH_RE = /^0x[a-fA-F0-9]{64}$/;

async function handlePaymentProof(chatId, from, hash) {
  const o = pendingOrders.get(chatId);
  pendingOrders.delete(chatId);
  const buyer = from?.username ? `@${from.username}` : `id ${chatId}`;
  let sentToAdmin = false;
  if (ADMIN_CHAT_ID) {
    try {
      const r = await call("sendMessage", {
        chat_id: ADMIN_CHAT_ID,
        text: `<b>Payment proof</b>\n\nOrder: ${o ? o.name : "Not selected"}\nAmount: <b>${o ? o.price : "Unknown"}</b>\nBuyer: ${buyer}\nTX: <code>${hash}</code>`,
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: [[{ text: "Open buyer chat", url: `tg://user?id=${chatId}` }]] },
      });
      sentToAdmin = !!r.ok;
    } catch {}
  }
  const text = sentToAdmin
    ? "Payment proof sent to admin. Admin will check the payment and confirm your order."
    : `Transaction hash received. Send it to ${SUPPORT_HANDLE} to confirm your order.`;
  await call("sendMessage", { chat_id: chatId, text, parse_mode: "HTML", reply_markup: BACK_MENU });
}

async function handleUpdate(update) {
  if (update.message) {
    const chatId = update.message.chat.id;
    const text = update.message.text || "";
    if (text.startsWith("/start") || text.startsWith("/menu")) {
      await call("sendMessage", { chat_id: chatId, text: welcomeMsg(), parse_mode: "HTML", reply_markup: MAIN_MENU });
    } else if (text.startsWith("/help")) {
      await call("sendMessage", { chat_id: chatId, text: HELP_MSG, parse_mode: "HTML", reply_markup: BACK_MENU });
    } else if (text.startsWith("/contact")) {
      await call("sendMessage", { chat_id: chatId, text: CONTACT_MSG, parse_mode: "HTML", reply_markup: BACK_MENU });
    } else if (text.startsWith("/about")) {
      await call("sendMessage", { chat_id: chatId, text: ABOUT_MSG, parse_mode: "HTML", reply_markup: BACK_MENU });
    } else if (text.startsWith("/deals")) {
      await call("sendMessage", { chat_id: chatId, text: DEALS_MSG, parse_mode: "HTML", reply_markup: BACK_MENU });
    } else if (text.startsWith("/deposit")) {
      await call("sendMessage", { chat_id: chatId, text: depositMsg(), parse_mode: "HTML", reply_markup: BACK_MENU });
    } else if (TX_HASH_RE.test(text.trim())) {
      await handlePaymentProof(chatId, update.message.from, text.trim());
    } else if (/^(hi|hello|hey|yo|namaste|hii+|hlo|hlw)\b/i.test(text.trim())) {
      await call("sendMessage", { chat_id: chatId, text: welcomeMsg(), parse_mode: "HTML", reply_markup: MAIN_MENU });
    } else {
      await call("sendMessage", { chat_id: chatId, text: "Unknown command. Use /menu.", parse_mode: "HTML", reply_markup: BACK_MENU });
    }
    return;
  }

  if (update.callback_query) {
    const q = update.callback_query;
    const chatId = q.message.chat.id;
    const msgId = q.message.message_id;
    const data = q.data;
    const edit = async (text, kb) => {
      await call("editMessageText", { chat_id: chatId, message_id: msgId, text, parse_mode: "HTML", reply_markup: kb });
    };
    try { await call("answerCallbackQuery", { callback_query_id: q.id }); } catch {}

    if (data === "main_menu") { await edit(welcomeMsg(), MAIN_MENU); return; }
    if (data === "contact") { await edit(CONTACT_MSG, BACK_MENU); return; }
    if (data === "deposit") { await edit(depositMsg(), BACK_MENU); return; }
    if (data === "help") { await edit(HELP_MSG, BACK_MENU); return; }

    if (data.startsWith("cat:")) {
      const catKey = data.slice(4);
      if (CATALOG[catKey]) await edit(catMsg(catKey), catKeyboard(catKey));
      return;
    }

    if (data.startsWith("back:")) {
      const catKey = data.slice(5);
      if (CATALOG[catKey]) await edit(catMsg(catKey), catKeyboard(catKey));
      return;
    }

    if (data.startsWith("brand:")) {
      const parts = data.split(":");
      const catKey = parts[1];
      const brand = parts.slice(2).join(":");
      if (CATALOG[catKey] && CATALOG[catKey].brands[brand]) {
        await edit(brandMsg(catKey, brand), brandKeyboard(catKey, brand));
      }
      return;
    }

    if (data.startsWith("buy:")) {
      const parts = data.split(":");
      const catKey = parts[1];
      const brand = parts.slice(2, -1).join(":");
      const idx = parts[parts.length - 1];
      if (orderInfo(catKey, brand, idx)) {
        await edit(buyMsg(catKey, brand, idx), {
          inline_keyboard: [
            [{ text: "✅ I have paid", callback_data: `paid:${catKey}:${brand}:${idx}` }],
            [{ text: "🏠 Main Menu", callback_data: "main_menu" }],
          ],
        });
      } else {
        await edit("This option is no longer available.\nOpen the menu again.", BACK_MENU);
      }
      return;
    }

    if (data.startsWith("paid:")) {
      const parts = data.split(":");
      const catKey = parts[1];
      const brand = parts.slice(2, -1).join(":");
      const idx = parts[parts.length - 1];
      const o = orderInfo(catKey, brand, idx);
      if (o) {
        pendingOrders.set(chatId, o);
        await edit(paidPromptMsg(o), BACK_MENU);
      } else {
        await edit("This option is no longer available.\nOpen the menu again.", BACK_MENU);
      }
      return;
    }

    await edit("Not available yet.", BACK_MENU);
  }
}

// ═══════════ SEQUENTIAL POLLING ═══════════
// Telegram keeps updates for 24h. Starting at offset 0 replays every one of them
// after a restart (duplicate replies), so drain the backlog before serving.
async function skipBacklog() {
  try {
    for (let i = 0; i < 50; i++) {
      const res = await call("getUpdates", { offset, timeout: 0, limit: 100 });
      if (!res.ok || !res.result.length) return;
      offset = res.result[res.result.length - 1].update_id + 1;
    }
  } catch (e) {
    console.error("Backlog skip error:", e.message);
  }
}

async function pollLoop() {
  await skipBacklog();
  let errors = 0;
  while (true) {
    try {
      const res = await call("getUpdates", { offset, timeout: 25 });
      if (res.ok) {
        errors = 0;
        for (const u of res.result) {
          offset = u.update_id + 1;
          try { await handleUpdate(u); } catch (e) { console.error("Handler error:", e.message); }
        }
      } else {
        errors++;
        console.error("getUpdates error:", JSON.stringify(res));
      }
    } catch (e) {
      errors++;
      console.error("Poll error:", e.message);
    }
    // back off on repeated failures (409s, network) instead of hammering the API
    const delay = errors === 0 ? 300 : Math.min(30000, 1000 * 2 ** Math.min(errors, 5));
    await new Promise(r => setTimeout(r, delay));
  }
}

export { handleUpdate, CATALOG, toUSDT, catMsg, brandMsg, buyMsg, orderInfo, depositMsg, paidPromptMsg, brandKeyboard, catKeyboard };

// Serverless hosts (Vercel) import this module to serve a webhook; only a
// long-running process should poll.
if (process.env.BOT_MODE === "webhook") {
  console.log("🤖 ROTH DIGITAL bot loaded (webhook mode)");
} else {
  console.log("🤖 ROTH DIGITAL FULL CATALOG bot started!");
  pollLoop().catch(e => { console.error("FATAL:", e); process.exit(1); });
}
