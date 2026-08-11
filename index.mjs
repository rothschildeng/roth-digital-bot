// ROTH DIGITAL Menu Bot v3 - FULL CATALOG + PREMIUM DESIGN
import { CATALOG, CATEGORY_KEYS } from "./catalog.mjs";

const TOKEN = "8765647499:AAH-pGc1CsL4x3umPhKlfrVeUQd5WqalYDM";
const API = `https://api.telegram.org/bot${TOKEN}`;

async function call(method, payload = {}) {
  const res = await fetch(`${API}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return res.json();
}

// ═══════════ DESIGN ═══════════
const HDR = "✦ ═════════════════════════════ ✦\n";
const DIV = "━━━━━━━━━━━━━━━━\n";
const SUB = "──────────────\n";

// ═══════════ KEYBOARDS ═══════════
const MAIN_MENU = {
  inline_keyboard: [
    [{ text: "🇮🇳 Indian Gift Cards", callback_data: "cat:gc_india" }, { text: "🌍 Intl Gift Cards", callback_data: "cat:gc_intl" }],
    [{ text: "🎮 Game Top-ups", callback_data: "cat:games" }, { text: "📺 Streaming", callback_data: "cat:streaming" }],
    [{ text: "🤖 Premium Subs & AI", callback_data: "cat:premium" }, { text: "💳 VCC Store", callback_data: "cat:vcc" }],
    [{ text: "🎨 Card Shop (BIN)", callback_data: "cat:cardshop" }, { text: "📱 Electronics", callback_data: "cat:electronics" }],
    [{ text: "📞 Contact", callback_data: "contact" }, { text: "❓ Help", callback_data: "help" }],
  ],
};

const BACK_MENU = { inline_keyboard: [[{ text: "🏠 Main Menu", callback_data: "main_menu" }]] };

function brandKeyboard(catKey, brand) {
  const rows = [];
  const brands = CATALOG[catKey].brands;
  const items = brands[brand];
  const prefix = catKey === "cardshop" ? "cs" : catKey === "electronics" ? "el" : "pd";
  if (catKey === "cardshop") {
    const b = items;
    if (b.monthly) rows.push([{ text: `🗓️ Monthly — $${b.monthly}`, callback_data: `buy:${prefix}:${brand}:monthly` }]);
    if (b.yearly) rows.push([{ text: `📅 Yearly — $${b.yearly}`, callback_data: `buy:${prefix}:${brand}:yearly` }]);
    if (b.lifetime) rows.push([{ text: `♾️ Lifetime — $${b.lifetime}`, callback_data: `buy:${prefix}:${brand}:lifetime` }]);
  } else if (catKey === "electronics") {
    items.forEach((p, i) => rows.push([{ text: `${p.label} — ${p.pay}`, callback_data: `buy:${prefix}:${brand}:${i}` }]));
  } else {
    items.forEach((p, i) => {
      const text = p.get ? `${p.get} → ${p.pay}` : `${p.label} — ${p.pay}`;
      rows.push([{ text: text, callback_data: `buy:${prefix}:${brand}:${i}` }]);
    });
  }
  rows.push([{ text: "🔙 Back", callback_data: `back:${catKey}` }]);
  rows.push([{ text: "🏠 Main Menu", callback_data: "main_menu" }]);
  return { inline_keyboard: rows };
}

function catKeyboard(catKey) {
  const rows = [];
  for (const [brand, items] of Object.entries(CATALOG[catKey].brands)) {
    const count = Array.isArray(items) ? items.length : 1;
    rows.push([{ text: `${brand} (${count})`, callback_data: `brand:${catKey}:${brand}` }]);
  }
  rows.push([{ text: "🏠 Main Menu", callback_data: "main_menu" }]);
  return { inline_keyboard: rows };
}

// ═══════════ MESSAGES ═══════════
function welcomeMsg() {
  return `<b>✦ ═══════════════════════ ✦</b>
<b>       🏦  ROTH DIGITAL</b>
<b>✦ ═══════════════════════ ✦</b>

<b>India's Premium Digital Store — Fast, Trusted, 24×7</b>

<i>🎯 Gift Cards • Game Top-Ups • Streaming • VCC • AI Subs • Electronics</i>

<b>✦ ═══════════════════════ ✦</b>
<b>         📂  CATEGORIES</b>

🛍️  <b>Indian Gift Cards</b>
🇺🇸  <b>International Gift Cards</b>
🎮  <b>Game Top-Ups</b>
🎬  <b>Streaming & OTT</b>
🤖  <b>Premium AI & Subs</b>
💳  <b>Virtual Cards (VCC)</b>
📱  <b>Electronics & Gadgets</b>

<b>✦ ═══════════════════════ ✦</b>
<b>       ⚡ WHY ROTH DIGITAL?</b>

✅  Instant Delivery
✅  Best Market Prices
✅  Secure Payment Options
✅  Real Support — No Bots, Humans
✅  10,000+ Happy Customers

<b>✦ ═══════════════════════ ✦</b>

👇  <b>Apni category select karo aur shuru karo!</b>

<i>Koi sawaal? Type /help anytime.</i>`;
}

function catMsg(catKey) {
  const c = CATALOG[catKey];
  let body = `${HDR}     ${c.title}\n${HDR}\n\n<b>🏷️ Choose a brand:</b>\n\n`;
  let n = 0;
  for (const [brand, items] of Object.entries(c.brands)) {
    n += Array.isArray(items) ? items.length : 1;
    body += `${brand}\n`;
  }
  body += `\n${SUB}<i>Total: ${n} products · All prices in original rates</i>\n<i>📲 Tap a brand to see options</i>`;
  return body;
}

function brandMsg(catKey, brand) {
  const c = CATALOG[catKey];
  const items = c.brands[brand];
  let body = `${HDR}     ${c.emoji} ${brand}\n${HDR}\n\n`;
  if (catKey === "cardshop") {
    const b = items;
    body += `🗓️ <b>Monthly:</b> $${b.monthly ?? "—"}\n📅 <b>Yearly:</b> $${b.yearly ?? "—"}\n♾️ <b>Lifetime:</b> $${b.lifetime ?? "—"}\n`;
  } else {
    items.forEach((p, i) => {
      if (p.get) body += `▸ ${p.get} → <b>${p.pay}</b>\n`;
      else body += `▸ ${p.label} → <b>${p.pay}</b>\n`;
    });
  }
  body += `\n${SUB}<i>Tap a button below to buy 👇</i>`;
  return body;
}

function buyMsg(catKey, brand, idx) {
  const c = CATALOG[catKey];
  const items = c.brands[brand];
  let name, price;
  if (catKey === "cardshop") {
    name = `${brand} (${idx})`;
    price = `$${items[idx]}`;
  } else {
    const p = items[idx];
    name = p.get ? `${brand} — ${p.get}` : `${brand} — ${p.label}`;
    price = p.pay;
  }
  return `✦ ═════════════════════════════ ✦\n       ✅ <b>ORDER PLACED</b>\n✦ ═════════════════════════════ ✦\n\n🧾 <b>Product:</b> ${name}\n▸ 💵 Price: <b>${price}</b>\n──────────────\n💳 Payment: <b>USDT (TRC20) / UPI</b>\n${DIV}⏳ <i>Order pending approval.\nAdmin will confirm shortly.</i>\n\n<i>📞 Support: @ROTH_SUPPORT</i>`;
}

const CONTACT_MSG = `${HDR}         📞 <b>CONTACT US</b>\n${HDR}\n\n💬 <b>Telegram:</b> @ROTH_SUPPORT\n📢 <b>Proof Channel:</b> @ROTH_PROOF\n⏰ <b>Hours:</b> 24/7\n\n${SUB}<i>⏱️ Avg. response: under 15 minutes</i>`;

const ABOUT_MSG = `${HDR}          👑 <b>ABOUT US</b>\n${HDR}\n\n<b>ROTH DIGITAL</b> is a premium digital goods store serving <b>10,000+</b> customers in <b>40+ countries</b>. 🌍\n\n${SUB}⭐ <b>Why choose us?</b>\n🔐 100% secure transactions\n⚡ Automated instant delivery\n🛡️ Verified official sources\n🎧 24/7 human support\n🏆 4.9/5 average rating\n\n${SUB}<i>"Premium quality. Zero hassle."</i>\n<i>— The ROTH DIGITAL Team</i>`;

const DEALS_MSG = `${HDR}         🔥 <b>HOT DEALS</b>\n${HDR}\n\n⚡ <b>Top selling right now:</b>\n\n🎮 Free Fire 1060 💎 — <b>\$3.00</b>\n🎬 Netflix 1M Premium 4K — <b>₹159</b>\n🤖 ChatGPT Plus FW — <b>\$5.00</b>\n🎵 Spotify Premium 3M — <b>\$6</b>\n🎁 Steam Wallet \$25 — <b>\$21.99</b>\n\n${SUB}<i>🔥 Limited stock — order fast!</i>\n<i>👇 Browse store to see all products</i>`;

const HELP_MSG = `${HDR}         ❓ <b>HELP CENTER</b>\n${HDR}\n\n<b>📖 How to order:</b>\n1️⃣ Tap a category\n2️⃣ Pick a brand\n3️⃣ Choose product\n4️⃣ Tap Buy → admin confirms\n5️⃣ Receive delivery ✅\n\n${SUB}<b>⚡ Delivery:</b>\n🎁 Gift Cards — instant\n🎮 Top-ups — 5–15 min\n📺 Streaming — instant\n💳 VCC — 10–30 min\n📱 Electronics — 24–48 h\n\n${SUB}<i>💬 Stuck? Tap 📞 Contact.</i>`;

// ═══════════ HANDLER ═══════════
let offset = 0;
const lastBrand = {};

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
    } else if (/^(hi|hello|hey|yo|namaste|hii+|hlo|hlw)\b/i.test(text.trim())) {
      await call("sendMessage", { chat_id: chatId, text: "👋 <b>Namaste!</b> Welcome to ROTH DIGITAL — India's premium digital store!\n\n👇 <i>Tap a button to explore:</i>", parse_mode: "HTML", reply_markup: MAIN_MENU });
    } else {
      await call("sendMessage", { chat_id: chatId, text: "❓ <b>Unknown command.</b> Use /menu.", parse_mode: "HTML", reply_markup: BACK_MENU });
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
    const send = async (text, kb) => {
      await call("sendMessage", { chat_id: chatId, text, parse_mode: "HTML", reply_markup: kb });
    };

    try { await call("answerCallbackQuery", { callback_query_id: q.id }); } catch {}

    if (data === "main_menu") { await edit(welcomeMsg(), MAIN_MENU); return; }
    if (data === "contact") { await edit(CONTACT_MSG, BACK_MENU); return; }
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
        lastBrand[chatId] = { catKey, brand };
        await edit(brandMsg(catKey, brand), brandKeyboard(catKey, brand));
      }
      return;
    }

    if (data.startsWith("buy:")) {
      const parts = data.split(":");
      const catKey = parts[1];
      const brand = parts.slice(2, -1).join(":");
      const idx = parts[parts.length - 1];
      if (CATALOG[catKey] && CATALOG[catKey].brands[brand]) {
        const num = catKey === "cardshop" ? idx : parseInt(idx, 10);
        await edit(buyMsg(catKey, brand, num), { inline_keyboard: [[{ text: "🏠 Main Menu", callback_data: "main_menu" }]] });
      }
      return;
    }

    await edit("🚀 <b>Coming soon!</b>", BACK_MENU);
  }
}

// ═══════════ SEQUENTIAL POLLING ═══════════
async function pollLoop() {
  while (true) {
    try {
      const res = await call("getUpdates", { offset, timeout: 25 });
      if (res.ok) {
        for (const u of res.result) {
          offset = u.update_id + 1;
          try { await handleUpdate(u); } catch (e) { console.error("Handler error:", e.message); }
        }
      } else {
        console.error("getUpdates error:", JSON.stringify(res));
      }
    } catch (e) {
      console.error("Poll error:", e.message);
    }
    await new Promise(r => setTimeout(r, 300));
  }
}

console.log("🤖 ROTH DIGITAL FULL CATALOG bot started!");
pollLoop().catch(e => { console.error("FATAL:", e); process.exit(1); });
