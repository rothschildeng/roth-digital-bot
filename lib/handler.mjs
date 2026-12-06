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

  await store.trackUser(user);
  if (isAdmin(user, chatId)) {
    await orders.rememberAdmin(chatId);
    await orders.flushUnnotified();
  }

  const text = (message.text || message.caption || "").trim();

  if (text.startsWith("/")) return onCommand(message, user, text);

  if (message.photo || message.document) return onProof(message, user);

  if (!text) return;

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
    case "/deposit":
    case "/pay":
      return sendDeposit(chatId);
    case "/search":
      if (!argument) return promptSearch(chatId);
      return searchReply(chatId, argument);
    case "/orders":
    case "/myorders":
      return showMyOrders(chatId, user.id);
    case "/order":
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
  return edit(chatId, messageId, texts.product(item), keyboards.productKeyboard(item));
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

async function sendDeposit(chatId) {
  const caption = texts.deposit();
  if (QR_ENABLED && USDT_ADDRESS) {
    const photo = `https://api.qrserver.com/v1/create-qr-code/?size=360x360&margin=10&data=${encodeURIComponent(USDT_ADDRESS)}`;
    const res = await call("sendPhoto", {
      chat_id: chatId,
      photo,
      caption,
      parse_mode: "HTML",
      reply_markup: keyboards.backOnly(),
    });
    if (res.ok) return res;
  }
  return send(chatId, caption, keyboards.backOnly());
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
  return send(chatId, texts.orderStatusCard(order), keyboards.orderKeyboard(order.id));
}

// ───────────────────────────── order flow ─────────────────────────────

async function placeOrder(chatId, user, ci, bi, ref) {
  const item = productAt(ci, bi, ref);
  if (!item) return send(chatId, "This product is no longer available.", keyboards.mainMenu());

  const order = await orders.create({ user, product: item });
  await send(chatId, texts.orderCard(order), keyboards.orderKeyboard(order.id));
  await orders.alertAdmin(order);
}

async function onPaid(chatId, messageId, orderId) {
  const order = await orders.get(orderId);
  if (!order) return send(chatId, texts.orderMissing(orderId), keyboards.mainMenu());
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

  await edit(chatId, messageId, texts.orderCard({ ...order, status: "payment_reported" }), keyboards.orderKeyboard(orderId));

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
  await orders.notifyBuyer(order, approve);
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

  try {
    if (data === "mm") {
      return await edit(chatId, messageId, texts.welcome(), keyboards.mainMenu());
    }
    if (data === "deals") return await showDeals(chatId, messageId);
    if (data === "search") return await promptSearch(chatId);
    if (data === "deposit") return await sendDeposit(chatId);
    if (data === "myorders") return await showMyOrders(chatId, user.id);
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
      const [, ci, bi, ...refParts] = data.split(":");
      return await placeOrder(chatId, user, Number(ci), Number(bi), refParts.join(":"));
    }

    if (data.startsWith("pay:")) {
      return await onPaid(chatId, messageId, data.slice(4));
    }

    if (data.startsWith("adm:")) {
      if (!isAdmin(user, chatId)) return await send(chatId, texts.notAdmin(), keyboards.backOnly());
      const [, action, orderId, buyerId] = data.split(":");
      if (!orderId) return;
      const approve = action === "ok";
      const before = await orders.get(orderId);
      if (before && (before.status === "delivered" || before.status === "rejected")) {
        return await call("answerCallbackQuery", {
          callback_query_id: query.id,
          text: "Already marked",
        });
      }
      await applyAdminDecision(orderId, approve, buyerId);
      const stamp = approve ? "\n\n✅ Delivered — buyer notified." : "\n\n❌ Rejected — buyer notified.";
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
