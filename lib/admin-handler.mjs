// Private control bot (@rothsIlluminati_bot).
// Every new order and every reported payment is mirrored here, and only
// ADMIN_BOT_CHAT_ID may use it. Buyers keep talking to the store bot.
import { ADMIN_BOT_CHAT_ID, ADMIN_BOT_TOKEN } from "./config.mjs";
import { call, callAdmin } from "./telegram.mjs";
import * as orders from "./orders.mjs";
import * as deposits from "./deposits.mjs";
import * as wallet from "./wallet.mjs";
import * as store from "./store.mjs";
import * as texts from "./texts.mjs";
import * as keyboards from "./keyboards.mjs";

const esc = texts.esc;

export function isAdminChat(chatId) {
  return Boolean(ADMIN_BOT_CHAT_ID) && String(chatId) === String(ADMIN_BOT_CHAT_ID);
}

function extractOrderId(text) {
  const match = String(text || "").match(/\bRD-[A-Z0-9]{5,8}\b/);
  return match ? match[0] : "";
}

async function send(chatId, text, keyboard) {
  return callAdmin("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    ...(keyboard ? { reply_markup: keyboard } : {}),
  });
}

async function edit(chatId, messageId, text, keyboard) {
  if (!messageId) return send(chatId, text, keyboard);
  const res = await callAdmin("editMessageText", {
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

export async function handleAdminUpdate(update) {
  try {
    if (!update || typeof update !== "object") return;
    if (update.message) return await onMessage(update.message);
    if (update.callback_query) return await onCallback(update.callback_query);
  } catch (error) {
    console.error("admin update failed:", error?.stack || error);
  }
}

// ───────────────────────────── messages ─────────────────────────────

async function onMessage(message) {
  const chatId = message.chat.id;
  const text = (message.text || message.caption || "").trim();

  if (!isAdminChat(chatId)) {
    return send(
      chatId,
      `⛔ <b>Private bot</b>\n\nThis control bot is only for the store owner.\nYour chat id: <code>${chatId}</code>`,
    );
  }

  if (!text.startsWith("/")) {
    const typedId = extractOrderId(text);
    if (typedId) return showOrder(chatId, typedId);
    if (text.length >= 2) return findOrders(chatId, text);
    return send(chatId, "Send /orders, /stats or /help.", keyboards.adminMenuKeyboard());
  }

  const [head, ...rest] = text.split(/\s+/);
  const command = head.replace(/@[\w_]+$/, "").toLowerCase();
  const argument = rest.join(" ").trim();

  switch (command) {
    case "/start":
    case "/admin":
    case "/menu":
    case "/panel":
      return panel(chatId);
    case "/stats":
      return stats(chatId);
    case "/today":
      return today(chatId);
    case "/top":
      return topProducts(chatId);
    case "/paid":
    case "/reported":
      return paidOrders(chatId);
    case "/deposits":
    case "/deps":
      return depositQueue(chatId);
    case "/credit":
      return creditWallet(chatId, argument);
    case "/startall":
      return startAll(chatId);
    case "/cancel":
      return cancelOrder(chatId, argument);
    case "/reply":
      return replyTo(chatId, argument);
    case "/ban":
      return setBan(chatId, argument, true);
    case "/unban":
      return setBan(chatId, argument, false);
    case "/bans":
      return listBans(chatId);
    case "/orders":
    case "/pending":
      return pendingOrders(chatId);
    case "/order":
      if (!argument) return send(chatId, "Usage: <code>/order RD-XXXXXX</code>", keyboards.adminMenuKeyboard());
      return showOrder(chatId, extractOrderId(argument) || argument.toUpperCase());
    case "/deliver":
    case "/reject":
      return decide(chatId, command === "/deliver", argument);
    case "/broadcast":
      return broadcast(chatId, argument);
    case "/users":
      return users(chatId);
    case "/find":
    case "/search":
      if (!argument) return send(chatId, "Usage: <code>/find netflix</code>", keyboards.adminMenuKeyboard());
      return findOrders(chatId, argument);
    case "/id":
      return send(chatId, `Chat id: <code>${chatId}</code>`, keyboards.adminMenuKeyboard());
    case "/help":
      return send(chatId, texts.adminBotHelp(), keyboards.adminMenuKeyboard());
    default:
      return send(chatId, "Unknown command. Try /orders, /stats or /help.", keyboards.adminMenuKeyboard());
  }
}

// ───────────────────────────── views ─────────────────────────────

async function panel(chatId) {
  const stats = await orders.stats(chatId);
  return send(chatId, texts.adminBotPanel(stats), keyboards.adminMenuKeyboard());
}

async function stats(chatId) {
  const data = await orders.stats(chatId);
  return send(chatId, texts.adminStats(data), keyboards.adminMenuKeyboard());
}

async function today(chatId) {
  const data = await orders.todayStats();
  return send(chatId, texts.adminToday(data), keyboards.adminMenuKeyboard());
}

async function topProducts(chatId) {
  const rows = await orders.topProducts(8);
  return send(chatId, texts.adminTop(rows), keyboards.adminMenuKeyboard());
}

async function paidOrders(chatId) {
  const list = await orders.reported(8);
  return send(chatId, texts.adminPaid(list), keyboards.adminMenuKeyboard());
}

async function depositQueue(chatId) {
  const list = await deposits.pending(8);
  if (!list.length) {
    return send(chatId, "✅ No deposits waiting to be credited.", keyboards.adminMenuKeyboard());
  }
  await send(chatId, texts.adminDeposits(list), keyboards.adminMenuKeyboard());
  for (const dep of list.reverse()) {
    await send(chatId, texts.adminDeposit(dep), keyboards.adminDepositKeyboard(dep));
  }
  return null;
}

async function creditWallet(chatId, argument) {
  const match = String(argument || "").match(/^(\d{5,})\s+\$?([\d.]+)$/);
  if (!match) {
    return send(
      chatId,
      "Usage: <code>/credit 12345678 25</code> — adds 25 USDT to that buyer's wallet.",
      keyboards.adminMenuKeyboard(),
    );
  }
  const [, userId, amountText] = match;
  const cents = wallet.toCents(Number(amountText));
  if (!cents) {
    return send(chatId, "Amount must be greater than zero.", keyboards.adminMenuKeyboard());
  }
  const balance = await wallet.credit(userId, cents);
  await call("sendMessage", {
    chat_id: userId,
    text: texts.walletCreditedAdmin(wallet.money(cents), wallet.money(balance)),
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: keyboards.walletKeyboard(),
  });
  return send(
    chatId,
    texts.adminCreditDone(userId, wallet.money(cents), wallet.money(balance)),
    keyboards.adminMenuKeyboard(),
  );
}

async function startAll(chatId) {
  const result = await orders.broadcastStart();
  return send(
    chatId,
    `🔄 Start-again broadcast sent to <b>${result.sent}</b> users (${result.failed} failed, ${result.total} known).`,
    keyboards.adminMenuKeyboard(),
  );
}

async function cancelOrder(chatId, argument) {
  const orderId = extractOrderId(argument) || String(argument || "").trim().toUpperCase();
  if (!orderId) {
    return send(chatId, "Usage: <code>/cancel RD-XXXXXX</code>", keyboards.adminMenuKeyboard());
  }
  const order = await orders.get(orderId);
  if (!order) return send(chatId, texts.orderMissing(orderId), keyboards.adminMenuKeyboard());
  if (order.status !== "awaiting_payment") {
    return send(chatId, texts.cancelNotAllowed(order), keyboards.adminMenuKeyboard());
  }
  const updated = (await orders.cancel(orderId)) || order;
  await orders.notifyCancelled(updated);
  return send(chatId, texts.adminCancelled(updated), keyboards.adminMenuKeyboard());
}

async function replyTo(chatId, argument) {
  const match = String(argument || "").match(/^(\d{5,})\s+([\s\S]+)$/);
  if (!match) {
    return send(
      chatId,
      "Usage: <code>/reply 12345678 your message</code>\n\nFind the id with /users or /find.",
      keyboards.adminMenuKeyboard(),
    );
  }
  const [, target, body] = match;
  const res = await call("sendMessage", {
    chat_id: target,
    text: `💬 <b>ROTH DIGITAL</b>\n\n${esc(body.trim())}`,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: keyboards.contactKeyboard(),
  });
  if (!res.ok) {
    return send(
      chatId,
      `⚠️ Could not message <code>${esc(target)}</code>: ${esc(res.description || "unknown error")}`,
      keyboards.adminMenuKeyboard(),
    );
  }
  return send(chatId, texts.adminReplySent(target), keyboards.adminMenuKeyboard());
}

async function setBan(chatId, argument, block) {
  const target = String(argument || "").trim().replace(/^@/, "");
  if (!/^\d{5,}$/.test(target)) {
    return send(
      chatId,
      `Usage: <code>/${block ? "ban" : "unban"} 12345678</code>`,
      keyboards.adminMenuKeyboard(),
    );
  }
  if (block) await store.addToSet("rd:bans", target);
  else await store.removeFromSet("rd:bans", target);
  return send(
    chatId,
    block
      ? `🚫 Blocked <code>${esc(target)}</code>. They can no longer use the store bot.`
      : `✅ Unblocked <code>${esc(target)}</code>.`,
    keyboards.adminMenuKeyboard(),
  );
}

async function listBans(chatId) {
  const ids = await store.members("rd:bans");
  return send(chatId, texts.adminBans(ids.slice(0, 50)), keyboards.adminMenuKeyboard());
}

async function pendingOrders(chatId) {
  const list = await orders.pending(8);
  if (!list.length) {
    return send(chatId, "✅ No pending orders right now.", keyboards.adminMenuKeyboard());
  }
  await send(
    chatId,
    `<b>🕓 Pending orders (${list.length})</b>\n<i>Oldest first · buttons act instantly</i>`,
    keyboards.adminMenuKeyboard(),
  );
  for (const order of list.reverse()) {
    await send(chatId, texts.adminOrderCard(order), keyboards.adminKeyboard(order));
  }
  return null;
}

async function showOrder(chatId, orderId) {
  const order = await orders.get(orderId);
  if (!order) {
    return send(chatId, texts.orderMissing(orderId), keyboards.adminMenuKeyboard());
  }
  const keyboard =
    order.status === "delivered" || order.status === "rejected"
      ? keyboards.adminMenuKeyboard()
      : keyboards.adminKeyboard(order);
  return send(chatId, texts.adminOrderCard(order), keyboard);
}

async function decide(chatId, approve, argument) {
  const orderId = extractOrderId(argument) || String(argument || "").trim().toUpperCase();
  if (!orderId) {
    return send(
      chatId,
      `Usage: <code>${approve ? "/deliver" : "/reject"} RD-XXXXXX</code>`,
      keyboards.adminMenuKeyboard(),
    );
  }

  const order = await orders.get(orderId);
  if (!order) {
    return send(chatId, texts.orderMissing(orderId), keyboards.adminMenuKeyboard());
  }
  if (order.status === "delivered" || order.status === "rejected") {
    return send(
      chatId,
      `Order <b>${esc(orderId)}</b> is already ${esc(order.status)}.`,
      keyboards.adminMenuKeyboard(),
    );
  }

  const updated = await orders.markStatus(orderId, approve);
  await orders.notifyBuyer(updated || order, approve);
  return send(
    chatId,
    texts.adminDecision(updated || order, approve),
    keyboards.adminMenuKeyboard(),
  );
}

async function broadcast(chatId, argument) {
  if (!argument) {
    return send(chatId, "Usage: <code>/broadcast your message</code>", keyboards.adminMenuKeyboard());
  }
  const result = await orders.broadcast(argument);
  return send(
    chatId,
    `📣 Broadcast sent to <b>${result.sent}</b> buyers (${result.failed} failed, ${result.total} known).`,
    keyboards.adminMenuKeyboard(),
  );
}

async function users(chatId) {
  const ids = await store.members("rd:users");
  const rows = [];
  for (const id of ids.slice(0, 10)) {
    const profile = await store.getJSON(`rd:user:${id}`);
    rows.push(profile || { id });
  }
  return send(chatId, texts.adminUsers(ids.length, rows), keyboards.adminMenuKeyboard());
}

async function findOrders(chatId, query) {
  const needle = String(query).toLowerCase();
  const ids = await store.range("rd:orders", 0, 199);
  const hits = [];
  for (const id of ids) {
    const order = await orders.get(id);
    if (!order) continue;
    const haystack = `${order.id} ${order.product} ${order.username} ${order.name} ${order.userId}`.toLowerCase();
    if (haystack.includes(needle) || order.id.toLowerCase().includes(needle)) hits.push(order);
    if (hits.length >= 8) break;
  }
  return send(chatId, texts.adminFind(query, hits), keyboards.adminMenuKeyboard());
}

// ───────────────────────────── buttons ─────────────────────────────

async function onCallback(query) {
  const chatId = query.message?.chat?.id ?? query.from?.id;
  const messageId = query.message?.message_id;
  const data = String(query.data || "");

  await callAdmin("answerCallbackQuery", { callback_query_id: query.id }).catch(() => {});

  if (!isAdminChat(chatId)) {
    return callAdmin("answerCallbackQuery", {
      callback_query_id: query.id,
      text: "Not allowed",
    }).catch(() => {});
  }

  if (data.startsWith("dep:")) {
    const [, action, depositId] = data.split(":");
    if (!depositId) return;
    const approve = action === "ok";
    const before = await deposits.get(depositId);
    if (before && before.status !== "awaiting_review") {
      return callAdmin("answerCallbackQuery", {
        callback_query_id: query.id,
        text: "Already handled",
      }).catch(() => {});
    }
    const dep = approve ? await deposits.approve(depositId) : await deposits.reject(depositId);
    const stamp = approve
      ? `\n\n✅ Wallet credited${dep?.balanceCents != null ? ` — new balance ${wallet.money(dep.balanceCents)}` : ""}. Buyer notified.`
      : "\n\n❌ Deposit rejected. Buyer notified.";
    return edit(
      chatId,
      messageId,
      `${query.message?.text || `Deposit ${esc(depositId)}`}${stamp}`,
      keyboards.adminMenuKeyboard(),
    );
  }

  if (data === "admin:deposits") {
    return depositQueue(chatId);
  }

  if (data === "admin:startall") {
    return startAll(chatId);
  }

  if (data.startsWith("adm:")) {
    const [, action, orderId, buyerId] = data.split(":");
    if (!orderId) return;

    if (action === "cancel") {
      const order = await orders.get(orderId);
      if (!order || order.status !== "awaiting_payment") {
        return callAdmin("answerCallbackQuery", {
          callback_query_id: query.id,
          text: "Cannot cancel",
        }).catch(() => {});
      }
      const updated = (await orders.cancel(orderId)) || order;
      await orders.notifyCancelled(updated);
      return edit(
        chatId,
        messageId,
        `${query.message?.text || `Order ${esc(orderId)}`}\n\n🚫 Cancelled — buyer notified.`,
        keyboards.adminMenuKeyboard(),
      );
    }

    const approve = action === "ok";

    const order = await orders.get(orderId);
    const already =
      order && (order.status === "delivered" || order.status === "rejected");
    if (already) {
      return callAdmin("answerCallbackQuery", {
        callback_query_id: query.id,
        text: "Already marked",
      }).catch(() => {});
    }

    let decided = order;
    if (order) {
      decided = (await orders.markStatus(orderId, approve)) || order;
      await orders.notifyBuyer(decided, approve);
    } else if (buyerId) {
      // Order expired but the buyer still deserves an answer.
      await callAdmin("sendMessage", {
        chat_id: buyerId,
        text: approve ? texts.buyerDelivered(orderId) : texts.buyerRejected(orderId),
        parse_mode: "HTML",
        reply_markup: approve ? keyboards.thankYouKeyboard() : keyboards.contactKeyboard(),
      });
    }

    const refunded = Number(decided?.refundCents) > 0
      ? ` $${(Number(decided.refundCents) / 100).toFixed(2)} refunded to the wallet.`
      : "";
    const stamp = approve
      ? "\n\n✅ Delivered — buyer notified."
      : `\n\n❌ Rejected — buyer notified.${refunded}`;
    return edit(
      chatId,
      messageId,
      `${query.message?.text || `Order ${esc(orderId)}`}${stamp}`,
      keyboards.adminMenuKeyboard(),
    );
  }

  if (data === "admin:pending") {
    await callAdmin("answerCallbackQuery", { callback_query_id: query.id }).catch(() => {});
    return pendingOrders(chatId);
  }

  if (data === "admin:stats") {
    return stats(chatId);
  }

  if (data === "admin:paid") {
    return paidOrders(chatId);
  }

  if (data === "admin:today") {
    return today(chatId);
  }

  if (data === "admin:top") {
    return topProducts(chatId);
  }

  if (data === "admin:users") {
    return users(chatId);
  }

  if (data === "admin:bans") {
    return listBans(chatId);
  }

  if (data === "admin:menu") {
    return panel(chatId);
  }

  return edit(
    chatId,
    messageId,
    "This button has expired.\nUse /orders to load pending orders again.",
    keyboards.adminMenuKeyboard(),
  );
}
