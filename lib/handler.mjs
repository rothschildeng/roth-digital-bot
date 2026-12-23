// Update router: every message and button press lands here.
import { CATALOG } from "../catalog.mjs";
import {
  ADMIN_CHAT_ID,
  ADMIN_USERNAME,
  QR_ENABLED,
  USDT_ADDRESS,
} from "./config.mjs";
import { call } from "./telegram.mjs";
import {
  CATEGORY_KEYS,
  DELIVERY_MODES,
  brandAt,
  categoryAt,
  deals as topDeals,
  productAt,
  searchProducts,
} from "./catalog-utils.mjs";
import * as store from "./store.mjs";
import * as texts from "./texts.mjs";
import * as keyboards from "./keyboards.mjs";
import * as orders from "./orders.mjs";
import * as deposits from "./deposits.mjs";
import * as wallet from "./wallet.mjs";

const esc = texts.esc;
const MAX_UPDATES_PER_MINUTE = 40;
const buckets = new Map();

function rateLimited(chatId) {
  const now = Date.now();
  let bucket = buckets.get(chatId);
  if (!bucket || now - bucket.start > 60_000) {
    bucket = { start: now, count: 0 };
    buckets.set(chatId, bucket);
    if (buckets.size > 5_000) buckets.clear();
  }
  bucket.count += 1;
  return bucket.count > MAX_UPDATES_PER_MINUTE;
}

export function isAdmin(user, chatId) {
  if (ADMIN_CHAT_ID && String(chatId) === String(ADMIN_CHAT_ID)) return true;
  const username = String(user?.username || "").toLowerCase();
  return Boolean(username) && username === ADMIN_USERNAME.toLowerCase();
}

// Blocked buyers are checked on every message so /unban takes effect at once.
async function isBanned(userId) {
  return store.inSet("rd:bans", String(userId));
}

function isTxHash(text) {
  return /^0x[0-9a-fA-F]{64}$/.test(String(text || "").trim());
}

function extractOrderId(text) {
  const match = String(text || "").match(/\bRD-[A-Z0-9]{5,8}\b/);
  return match ? match[0] : "";
}

async function send(chatId, text, keyboard) {
  return call("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    ...(keyboard ? { reply_markup: keyboard } : {}),
  });
}

async function edit(chatId, messageId, text, keyboard) {
  if (!messageId) return send(chatId, text, keyboard);
  const res = await call("editMessageText", {
    chat_id: chatId,
    message_id: messageId,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    ...(keyboard ? { reply_markup: keyboard } : {}),
  });
  if (!res.ok) return send(chatId, text, keyboard);
  return res;
}

// ───────────────────────────── entry point ─────────────────────────────

export async function handleUpdate(update) {
  try {
    if (!update || typeof update !== "object") return;
    if (update.message) return await onMessage(update.message);
    if (update.callback_query) return await onCallback(update.callback_query);
  } catch (error) {
    console.error("handleUpdate failed:", error?.stack || error);
  }
}

// ───────────────────────────── messages ─────────────────────────────

async function onMessage(message) {
  const chatId = message.chat.id;
  const user = message.from || { id: chatId };
  if (rateLimited(chatId)) return;

  if (await isBanned(user.id)) return send(chatId, texts.banned());

  await store.trackUser(user);
  if (isAdmin(user, chatId)) {
    await orders.rememberAdmin(chatId);
    await orders.flushUnnotified();
  }

  const text = (message.text || message.caption || "").trim();

  if (text.startsWith("/")) return onCommand(message, user, text);

  // A buyer who tapped “I've paid” on a wallet top-up gets one shot to send
  // the transfer proof here.
  if (await captureDepositProof(message, user)) return;

  // Game top-ups ask for the in-game ID before anything is charged.
  if (await captureGameId(message, user)) return;

  if (message.photo || message.document) return onProof(message, user);

  if (!text) return;

  // A buyer who chose “send username” gets one shot to type it here.
  if (await captureDeliveryTarget(chatId, user, text)) return;

  if (isTxHash(text)) return onProof(message, user);

  if (message.reply_to_message && extractOrderId(message.reply_to_message.text)) {
    return onProof(message, user);
  }

  // Anything else is treated as a search query — friendlier than "unknown command".
  if (text.length >= 2) return searchReply(chatId, text);

  return send(chatId, texts.welcome(), keyboards.mainMenu());
}

async function onCommand(message, user, text) {
  const chatId = message.chat.id;
  const [head, ...rest] = text.split(/\s+/);
  const command = head.replace(/@[\w_]+$/, "").toLowerCase();
  const argument = rest.join(" ").trim();

  switch (command) {
    case "/start":
      return startFlow(chatId, user, argument);
    case "/menu":
    case "/shop":
    case "/catalog":
      return send(chatId, texts.welcome(), keyboards.mainMenu());
    case "/deals":
      return showDeals(chatId);
    case "/wishlist":
    case "/saved":
      return wishlistReply(chatId, undefined);
    case "/cancel":
      return cancelOrder(chatId, undefined, argument);
    case "/deposit":
    case "/pay":
      return sendDeposit(chatId);
    case "/balance":
    case "/wallet":
      return showWallet(chatId, undefined, user.id);
    case "/search":
      if (!argument) return promptSearch(chatId);
      return searchReply(chatId, argument);
    case "/orders":
    case "/myorders":
      return showMyOrders(chatId, user.id);
    case "/order":
    case "/track":
      return showOrderStatus(chatId, user, argument);
    case "/help":
    case "/faq":
      return send(chatId, texts.help(), keyboards.backOnly());
    case "/contact":
      return send(chatId, texts.contact(), keyboards.contactKeyboard());
    case "/about":
      return send(chatId, texts.about(), keyboards.backOnly());
    case "/terms":
      return send(chatId, texts.terms(), keyboards.backOnly());
    case "/id":
      return send(
        chatId,
        `Your chat id: <code>${chatId}</code>\nTelegram id: <code>${user.id}</code>`,
        keyboards.backOnly(),
      );
    case "/admin":
    case "/stats":
    case "/pending":
    case "/deliver":
    case "/reject":
    case "/broadcast":
      if (!isAdmin(user, chatId)) return send(chatId, texts.notAdmin(), keyboards.backOnly());
      return adminCommand(chatId, command, argument);
    default:
      return send(chatId, "Unknown command.\nTry /menu or /help.", keyboards.mainMenu());
  }
}

async function startFlow(chatId, user, payload) {
  if (!payload) {
    return send(chatId, texts.welcome(), keyboards.mainMenu());
  }

  const [kind, ...parts] = payload.split("-");

  if (kind === "cat") {
    const index = CATEGORY_KEYS.indexOf(parts.join("-"));
    if (index >= 0) return showCategory(chatId, index);
    return send(chatId, texts.welcome(), keyboards.mainMenu());
  }
  if (kind === "br") {
    return showBrand(chatId, Number(parts[0]), Number(parts[1]));
  }
  if (kind === "p") {
    return showProduct(chatId, Number(parts[0]), Number(parts[1]), parts[2]);
  }
  if (kind === "q") {
    return searchReply(chatId, parts.join(" ").replace(/_/g, " "));
  }
  if (kind === "order") {
    return showOrderStatus(chatId, user, parts.join("-"));
  }
  if (payload === "deals") return showDeals(chatId);
  if (payload === "search") return promptSearch(chatId);
  if (payload === "deposit") return sendDeposit(chatId);

  return send(chatId, texts.welcome(), keyboards.mainMenu());
}

// ───────────────────────────── catalog views ─────────────────────────────

async function showCategory(chatId, index, messageId) {
  const cat = categoryAt(index);
  if (!cat) return send(chatId, "This category is no longer available.", keyboards.mainMenu());
  return edit(chatId, messageId, texts.category(cat), keyboards.categoryKeyboard(index));
}

async function showBrand(chatId, ci, bi, messageId) {
  const brand = brandAt(ci, bi);
  if (!brand) return send(chatId, "This brand is no longer available.", keyboards.mainMenu());
  return edit(chatId, messageId, texts.brand(brand), keyboards.brandKeyboard(ci, bi));
}

async function showProduct(chatId, ci, bi, ref, messageId) {
  const item = productAt(ci, bi, ref);
  if (!item) return send(chatId, "This product is no longer available.", keyboards.mainMenu());
  const saved = await isSaved(chatId, item);
  return edit(chatId, messageId, texts.product(item), keyboards.productKeyboard(item, saved));
}

// ───────────────────────── wishlist ─────────────────────────

const wishKey = (item) => `${item.ci}:${item.bi}:${item.ref}`;

async function wishIds(chatId) {
  return store.range(`rd:wish:${chatId}`, 0, 49);
}

async function isSaved(chatId, item) {
  return (await wishIds(chatId)).includes(wishKey(item));
}

async function setSaved(chatId, item, remove) {
  const key = wishKey(item);
  if (remove) {
    await store.remove(`rd:wish:${chatId}`, key);
    return false;
  }
  const ids = await wishIds(chatId);
  if (!ids.includes(key)) await store.push(`rd:wish:${chatId}`, key, 50);
  return true;
}

async function wishlistReply(chatId, messageId) {
  const ids = await wishIds(chatId);
  const items = [];
  for (const key of ids) {
    const [ci, bi, ...ref] = String(key).split(":");
    const item = productAt(Number(ci), Number(bi), ref.join(":"));
    if (item) items.push(item);
  }
  if (!items.length) {
    return edit(chatId, messageId, texts.wishlistEmpty(), keyboards.mainMenu());
  }
  return edit(chatId, messageId, texts.wishlist(items), keyboards.wishlistKeyboard(items));
}

async function toggleWish(chatId, messageId, ref, remove) {
  const [ci, bi, ...rest] = String(ref).split(":");
  const item = productAt(Number(ci), Number(bi), rest.join(":"));
  if (!item) return edit(chatId, messageId, "This product is no longer available.", keyboards.mainMenu());
  const saved = await setSaved(chatId, item, remove);
  return edit(chatId, messageId, texts.product(item), keyboards.productKeyboard(item, saved));
}

// ───────────────────────── cancel ─────────────────────────

async function cancelOrder(chatId, messageId, argument) {
  const orderId = extractOrderId(argument) || String(argument || "").trim().toUpperCase();
  if (!orderId) {
    return send(chatId, "Usage: <code>/cancel RD-XXXXXX</code>\n\nFind your order ids with /orders.", keyboards.mainMenu());
  }
  const order = await orders.get(orderId);
  if (!order || String(order.userId) !== String(chatId)) {
    return send(chatId, texts.orderMissing(orderId), keyboards.mainMenu());
  }
  if (order.status !== "awaiting_payment") {
    return send(chatId, texts.cancelNotAllowed(order), keyboards.mainMenu());
  }
  const updated = (await orders.cancel(orderId)) || order;
  await orders.reportCancel(updated);
  return edit(chatId, messageId, texts.cancelDone(updated), keyboards.mainMenu());
}

async function showDeals(chatId, messageId) {
  const rows = topDeals(6);
  if (!rows.length) return send(chatId, texts.welcome(), keyboards.mainMenu());
  return edit(chatId, messageId, texts.dealsMessage(rows), keyboards.resultsKeyboard(rows));
}

async function searchReply(chatId, query, messageId) {
  const rows = searchProducts(query, 8);
  if (!rows.length) {
    return edit(chatId, messageId, texts.noResults(query), keyboards.mainMenu());
  }
  return edit(chatId, messageId, texts.searchResults(query, rows), keyboards.resultsKeyboard(rows));
}

async function promptSearch(chatId) {
  return call("sendMessage", {
    chat_id: chatId,
    text: "🔍 <b>Search the store</b>\n\nSend a brand, game or product name — for example <i>netflix</i>, <i>free fire 1060</i>, <i>amazon</i>.",
    parse_mode: "HTML",
    reply_markup: { force_reply: true, input_field_placeholder: "netflix, free fire, chatgpt…" },
  });
}

async function sendDeposit(chatId, userId) {
  const balance = await wallet.balance(userId ?? chatId);
  return send(chatId, texts.depositIntro(balance), keyboards.depositAmountKeyboard());
}

async function showWallet(chatId, messageId, userId) {
  const balance = await wallet.balance(userId ?? chatId);
  return edit(chatId, messageId, texts.wallet(balance), keyboards.walletKeyboard());
}

async function showMyOrders(chatId, userId) {
  const list = await orders.userOrders(userId, 8);
  if (!list.length) return send(chatId, texts.noOrders(), keyboards.mainMenu());
  return send(chatId, texts.myOrders(list), keyboards.mainMenu());
}

async function showOrderStatus(chatId, user, argument) {
  const orderId = extractOrderId(argument) || String(argument || "").trim().toUpperCase();
  if (!orderId) {
    return send(chatId, "Usage: <code>/order RD-XXXXXX</code>", keyboards.mainMenu());
  }
  const order = await orders.get(orderId);
  if (!order || String(order.userId) !== String(user.id)) {
    return send(chatId, texts.orderMissing(orderId), keyboards.mainMenu());
  }
  return send(chatId, texts.orderStatusCard(order), keyboards.orderKeyboard(order.id, order.status));
}

// ───────────────────────────── order flow ─────────────────────────────

const deliveryKey = (userId) => `rd:deliver:${userId}`;
const depositKey = (userId) => `rd:depintent:${userId}`;
const gameIntentKey = (userId) => `rd:gameorder:${userId}`;

const gameSlug = (brand) => String(brand || "").toLowerCase().replace(/[^a-z0-9]+/g, "-");
const gameIdKey = (userId, item) => `rd:gameid:${userId}:${gameSlug(item.brand)}`;

// Products with several delivery options ask the buyer for a username; this
// stashes it on the order and tells the admin where to activate.
async function captureDeliveryTarget(chatId, user, text) {
  const pending = await store.getJSON(deliveryKey(user.id));
  if (!pending?.orderId) return false;

  const handle = String(text || "").trim().replace(/^@/, "");
  if (!/^[A-Za-z0-9_]{4,32}$/.test(handle)) return false;

  await store.clear(deliveryKey(user.id));
  const order = await orders.get(pending.orderId);
  if (!order) return false;

  const updated = (await orders.patch(order.id, { deliverTo: `@${handle}` })) || order;
  await send(chatId, texts.usernameSaved(updated, `@${handle}`), keyboards.thankYouKeyboard());
  await orders.notifyDeliveryTarget(updated);
  return true;
}

// Game top-ups need the in-game ID first; the ID is remembered per chat and
// brand so repeat orders only ask for a confirmation.
async function askGameId(chatId, item) {
  return call("sendMessage", {
    chat_id: chatId,
    text: texts.askGameId(item),
    parse_mode: "HTML",
    reply_markup: { force_reply: true, input_field_placeholder: "game id or in-game name" },
  });
}

async function captureGameId(message, user) {
  const pending = await store.getJSON(gameIntentKey(user.id));
  if (!pending) return false;

  const chatId = message.chat.id;
  const text = (message.text || message.caption || "").trim();
  // IDs and in-game names: letters, digits, spaces and a few separators.
  if (!/^[A-Za-z0-9][A-Za-z0-9 _.\-#@:]{1,63}$/.test(text)) return false;

  const item = productAt(pending.ci, pending.bi, pending.ref);
  if (!item) {
    await store.clear(gameIntentKey(user.id));
    return false;
  }

  await store.setJSON(gameIdKey(user.id, item), { id: text, at: new Date().toISOString() });
  await store.clear(gameIntentKey(user.id));
  await send(chatId, texts.gameIdSaved(item, text), keyboards.backOnly());
  await completeOrder(chatId, user, item, pending.mode || "", text);
  return true;
}

async function startOrder(chatId, user, ci, bi, ref, mode) {
  const item = productAt(ci, bi, ref);
  if (!item) return send(chatId, "This product is no longer available.", keyboards.mainMenu());

  const modes = item.delivery || [];
  if (modes.length && !modes.includes(mode)) {
    const saved = await isSaved(chatId, item);
    return send(chatId, texts.product(item), keyboards.productKeyboard(item, saved));
  }

  if (item.catKey === "games") {
    await store.setJSON(gameIntentKey(user.id), { ci, bi, ref, mode: mode || "" }, 60 * 30);
    const saved = await store.getJSON(gameIdKey(user.id, item));
    if (saved?.id) return send(chatId, texts.askGameIdSaved(item, saved.id), keyboards.gameIdKeyboard());
    return askGameId(chatId, item);
  }

  return completeOrder(chatId, user, item, mode, "");
}

// Buying always goes through the wallet: no deposit address is shown at
// checkout, and nothing is charged unless the full price is available.
async function completeOrder(chatId, user, item, mode, gameId) {
  const modes = item.delivery || [];
  const priceCents = wallet.toCents(item.amount);
  const available = await wallet.balance(user.id);
  if (!priceCents) {
    return send(chatId, `This product has no online price yet.\n\nMessage ${ADMIN_USERNAME} to order it.`, keyboards.mainMenu());
  }
  if (available < priceCents) {
    return send(chatId, texts.topUp(item, available), keyboards.topUpKeyboard(item));
  }

  const charged = await wallet.charge(user.id, priceCents);
  if (!charged.ok) {
    return send(chatId, texts.topUp(item, charged.balance), keyboards.topUpKeyboard(item));
  }

  const delivery = modes.includes(mode)
    ? { mode, label: DELIVERY_MODES[mode].text }
    : null;

  const order = await orders.create({ user, product: item, delivery, walletPaid: true, gameId });
  await send(chatId, texts.orderCard(order), keyboards.orderKeyboard(order.id, order.status));
  await orders.alertAdmin(order);

  if (delivery?.mode === "username") {
    await store.setJSON(deliveryKey(user.id), { orderId: order.id }, 60 * 30);
    return call("sendMessage", {
      chat_id: chatId,
      text: texts.askUsername(order),
      parse_mode: "HTML",
      reply_markup: { force_reply: true, input_field_placeholder: "@yourusername" },
    });
  }
  return null;
}

// ───────────────────────── wallet top-ups ─────────────────────────

async function beginDepositProof(chatId, user, amount, method) {
  await store.setJSON(depositKey(user.id), { amount: Number(amount) || 0, method }, 60 * 30);
  return call("sendMessage", {
    chat_id: chatId,
    text: texts.depositProofPrompt(amount, method),
    parse_mode: "HTML",
    reply_markup: { force_reply: true, input_field_placeholder: "0x tx hash or screenshot" },
  });
}

async function captureDepositProof(message, user) {
  const pending = await store.getJSON(depositKey(user.id));
  if (!pending) return false;

  const chatId = message.chat.id;
  const text = (message.text || message.caption || "").trim();
  const isShot = Boolean(message.photo || message.document);
  if (!isShot && !/^[A-Za-z0-9:_-]{8,140}$/.test(text)) return false;

  await store.clear(depositKey(user.id));
  const dep = await deposits.create({
    user,
    amount: pending.amount,
    method: pending.method,
    proof: isShot ? "screenshot" : text,
  });
  await deposits.alertAdmin(dep);
  await send(chatId, texts.depositSubmitted(dep), keyboards.walletKeyboard());
  return true;
}

async function onPaid(chatId, messageId, orderId) {
  const order = await orders.get(orderId);
  if (!order) return send(chatId, texts.orderMissing(orderId), keyboards.mainMenu());
  if (order.payment === "wallet" || order.status === "paid") {
    return send(chatId, `💳 Order <b>${esc(order.id)}</b> is already paid from your wallet balance.`, keyboards.thankYouKeyboard());
  }
  if (order.status === "delivered") {
    return send(chatId, `✅ Order <b>${esc(orderId)}</b> is already delivered.`, keyboards.thankYouKeyboard());
  }

  const alreadyReported = order.status === "payment_reported";
  if (!alreadyReported) {
    await orders.patch(orderId, {
      status: "payment_reported",
      reportedAt: new Date().toISOString(),
    });
    await store.incr("rd:stat:paid");
  }

  await edit(chatId, messageId, texts.orderCard({ ...order, status: "payment_reported" }), keyboards.orderKeyboard(orderId, "payment_reported"));

  const notified = await orders.alertPayment({ ...order, status: "payment_reported" });
  if (!notified) await orders.patch(orderId, { notified: false });

  return call("sendMessage", {
    chat_id: chatId,
    text: texts.proofPrompt(orderId),
    parse_mode: "HTML",
    reply_markup: { force_reply: true, input_field_placeholder: "0x tx hash or screenshot" },
  });
}

async function onProof(message, user) {
  const chatId = message.chat.id;
  const text = (message.text || message.caption || "").trim();

  let orderId = extractOrderId(message.reply_to_message?.text);
  if (!orderId) {
    const last = await orders.latest(user.id);
    orderId = last?.id || "";
  }
  if (!orderId) {
    return send(
      chatId,
      "Send your order ID with the proof, for example <code>RD-AB12CD</code>.\n\nOr tap “My orders” to see your order IDs.",
      keyboards.mainMenu(),
    );
  }

  const order = await orders.get(orderId);
  if (!order) return send(chatId, texts.orderMissing(orderId), keyboards.mainMenu());
  if (String(order.userId) !== String(user.id)) {
    return send(chatId, "That order belongs to another account.", keyboards.mainMenu());
  }

  const changes = { status: "payment_reported", reportedAt: new Date().toISOString() };
  if (isTxHash(text)) changes.txHash = text;
  else if (text && !message.photo) changes.note = text.slice(0, 200);
  if (message.photo || message.document) changes.screenshot = true;

  const updated = (await orders.patch(orderId, changes)) || order;

  const notified = await orders.alertPayment(updated, {
    chatId,
    messageId: message.photo || message.document ? message.message_id : undefined,
  });
  if (!notified) await orders.patch(orderId, { notified: false });

  return send(chatId, texts.proofReceived(orderId), keyboards.mainMenu());
}

async function applyAdminDecision(orderId, approve, fallbackBuyerId) {
  const order = await orders.get(orderId);
  if (!order) {
    if (!fallbackBuyerId) return null;
    await call("sendMessage", {
      chat_id: fallbackBuyerId,
      text: approve ? texts.buyerDelivered(orderId) : texts.buyerRejected(orderId),
      parse_mode: "HTML",
      reply_markup: approve ? keyboards.thankYouKeyboard() : keyboards.contactKeyboard(),
    });
    return null;
  }
  if (order.status === "delivered" || order.status === "rejected") return order;

  const updated = await orders.markStatus(orderId, approve);
  await orders.notifyBuyer(updated || order, approve);
  return updated;
}

// ───────────────────────────── admin ─────────────────────────────

async function adminCommand(chatId, command, argument) {
  if (command === "/admin") {
    const stats = await orders.stats(chatId);
    return send(chatId, texts.adminPanel(stats), keyboards.adminPanelKeyboard());
  }

  if (command === "/stats") {
    const stats = await orders.stats(chatId);
    return send(chatId, texts.adminStats(stats), keyboards.backOnly());
  }

  if (command === "/pending") {
    const list = await orders.pending(10);
    return send(chatId, texts.adminPending(list), keyboards.backOnly());
  }

  if (command === "/deliver" || command === "/reject") {
    const orderId = extractOrderId(argument) || argument.trim().toUpperCase();
    if (!orderId) {
      return send(chatId, `Usage: <code>${command} RD-XXXXXX</code>`, keyboards.backOnly());
    }
    const updated = await applyAdminDecision(orderId, command === "/deliver", "");
    if (!updated && !extractOrderId(argument)) {
      return send(chatId, texts.orderMissing(orderId), keyboards.backOnly());
    }
    return send(
      chatId,
      `${command === "/deliver" ? "✅ Marked delivered" : "❌ Marked rejected"} — <b>${esc(orderId)}</b>\nBuyer notified.`,
      keyboards.backOnly(),
    );
  }

  if (command === "/broadcast") {
    if (!argument) {
      return send(chatId, "Usage: <code>/broadcast your message</code>", keyboards.backOnly());
    }
    const result = await orders.broadcast(argument);
    return send(
      chatId,
      `📣 Broadcast sent to <b>${result.sent}</b> users (${result.failed} failed, ${result.total} known).`,
      keyboards.backOnly(),
    );
  }

  return send(chatId, texts.notAdmin(), keyboards.backOnly());
}

// ───────────────────────────── buttons ─────────────────────────────

async function onCallback(query) {
  const chatId = query.message?.chat?.id ?? query.from?.id;
  const messageId = query.message?.message_id;
  const user = query.from || { id: chatId };
  const data = String(query.data || "");

  await call("answerCallbackQuery", { callback_query_id: query.id }).catch(() => {});

  if (isAdmin(user, chatId)) await orders.rememberAdmin(chatId);

  if (data === "balance") return await showWallet(chatId, messageId, user.id);

  // Navigating away drops a half-finished game order so the next typed text is
  // not swallowed as a game ID.
  if (
    data === "mm" ||
    data === "search" ||
    data === "deals" ||
    data === "deposit" ||
    data.startsWith("p:") ||
    data.startsWith("cat:") ||
    data.startsWith("br:")
  ) {
    await store.clear(gameIntentKey(user.id));
  }

  try {
    if (data === "mm") {
      return await edit(chatId, messageId, texts.welcome(), keyboards.mainMenu());
    }
    if (data === "deals") return await showDeals(chatId, messageId);
    if (data === "search") return await promptSearch(chatId);
    if (data === "deposit") {
      const balance = await wallet.balance(user.id);
      return await edit(chatId, messageId, texts.depositIntro(balance), keyboards.depositAmountKeyboard());
    }
  if (data.startsWith("depay:")) {
    const [, amount, method] = data.split(":");
    return await beginDepositProof(chatId, user, amount, method);
  }
  if (data.startsWith("depamt:")) {
    const amount = data.slice(7);
    return await edit(
      chatId,
      messageId,
      texts.depositMethodIntro(amount),
      keyboards.depositMethodKeyboard(amount),
    );
  }
  if (data.startsWith("depmeth:")) {
    const [, method, amount] = data.split(":");
    return await edit(
      chatId,
      messageId,
      texts.depositDetails(amount, method),
      keyboards.depositDetailKeyboard(amount, method),
    );
  }
    if (data === "myorders") return await showMyOrders(chatId, user.id);
    if (data === "wishlist") return await wishlistReply(chatId, messageId);
    if (data === "help") {
      return await edit(chatId, messageId, texts.help(), keyboards.backOnly());
    }
    if (data === "contact") {
      return await edit(chatId, messageId, texts.contact(), keyboards.contactKeyboard());
    }
    if (data === "about") {
      return await edit(chatId, messageId, texts.about(), keyboards.backOnly());
    }
    if (data === "terms") {
      return await edit(chatId, messageId, texts.terms(), keyboards.backOnly());
    }

    if (data.startsWith("cat:")) {
      return await showCategory(chatId, Number(data.slice(4)), messageId);
    }

    if (data.startsWith("br:")) {
      const [, ci, bi] = data.split(":");
      return await showBrand(chatId, Number(ci), Number(bi), messageId);
    }

    if (data.startsWith("p:")) {
      const [, ci, bi, ...refParts] = data.split(":");
      return await showProduct(chatId, Number(ci), Number(bi), refParts.join(":"), messageId);
    }

    if (data.startsWith("o:")) {
      const [, ci, bi, ref, mode] = data.split(":");
      return await startOrder(chatId, user, Number(ci), Number(bi), ref, mode);
    }

    if (data === "gok" || data === "gnew") {
      const pending = await store.getJSON(gameIntentKey(user.id));
      if (!pending) {
        return await edit(chatId, messageId, "This button has expired.\nOpen the product again.", keyboards.mainMenu());
      }
      const item = productAt(pending.ci, pending.bi, pending.ref);
      if (!item) {
        await store.clear(gameIntentKey(user.id));
        return await edit(chatId, messageId, "This product is no longer available.", keyboards.mainMenu());
      }
      if (data === "gnew") return await askGameId(chatId, item);
      const saved = await store.getJSON(gameIdKey(user.id, item));
      if (!saved?.id) return await askGameId(chatId, item);
      await store.clear(gameIntentKey(user.id));
      return await completeOrder(chatId, user, item, pending.mode || "", saved.id);
    }

    if (data.startsWith("pay:")) {
      return await onPaid(chatId, messageId, data.slice(4));
    }

    if (data.startsWith("cx:")) {
      return await cancelOrder(chatId, messageId, data.slice(3));
    }

    if (data.startsWith("wr:")) {
      return await toggleWish(chatId, messageId, data.slice(3), true);
    }

    if (data.startsWith("w:")) {
      return await toggleWish(chatId, messageId, data.slice(2), false);
    }

    if (data.startsWith("adm:")) {
      if (!isAdmin(user, chatId)) return await send(chatId, texts.notAdmin(), keyboards.backOnly());
      const [, action, orderId, buyerId] = data.split(":");
      if (!orderId) return;

      if (action === "cancel") {
        const order = await orders.get(orderId);
        if (!order || order.status !== "awaiting_payment") {
          return await call("answerCallbackQuery", { callback_query_id: query.id, text: "Cannot cancel" });
        }
        const updated = (await orders.cancel(orderId)) || order;
        await orders.reportCancel(updated);
        return await edit(chatId, messageId, `${query.message?.text || `Order ${esc(orderId)}`}\n\n🚫 Cancelled — buyer notified.`, keyboards.backOnly());
      }

      const approve = action === "ok";
      const before = await orders.get(orderId);
      if (before && (before.status === "delivered" || before.status === "rejected")) {
        return await call("answerCallbackQuery", {
          callback_query_id: query.id,
          text: "Already marked",
        });
      }
      const decided = await applyAdminDecision(orderId, approve, buyerId);
      const refunded = Number(decided?.refundCents) > 0
        ? ` $${(Number(decided.refundCents) / 100).toFixed(2)} refunded to the wallet.`
        : "";
      const stamp = approve
        ? "\n\n✅ Delivered — buyer notified."
        : `\n\n❌ Rejected — buyer notified.${refunded}`;
      return await edit(
        chatId,
        messageId,
        `${query.message?.text || `Order ${esc(orderId)}`}${stamp}`,
        keyboards.backOnly(),
      );
    }

    if (data === "admin:pending") {
      if (!isAdmin(user, chatId)) return await send(chatId, texts.notAdmin(), keyboards.backOnly());
      const list = await orders.pending(10);
      return await edit(chatId, messageId, texts.adminPending(list), keyboards.backOnly());
    }

    if (data === "admin:stats") {
      if (!isAdmin(user, chatId)) return await send(chatId, texts.notAdmin(), keyboards.backOnly());
      const stats = await orders.stats(chatId);
      return await edit(chatId, messageId, texts.adminStats(stats), keyboards.backOnly());
    }

    return await edit(chatId, messageId, "This button has expired.\nUse /menu to start again.", keyboards.mainMenu());
  } catch (error) {
    console.error("callback failed:", error?.stack || error);
  }
}

export { CATALOG };
