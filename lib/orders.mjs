// Order lifecycle: creation, persistence, admin alerts and buyer updates.
import { randomBytes } from "node:crypto";
import { ADMIN_CHAT_ID } from "./config.mjs";
import { call, callAdmin } from "./telegram.mjs";
import * as store from "./store.mjs";
import * as texts from "./texts.mjs";
import * as keyboards from "./keyboards.mjs";
import * as wallet from "./wallet.mjs";

const ORDER_TTL = 60 * 60 * 24 * 120; // 120 days
const ID_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function newOrderId() {
  const bytes = randomBytes(6);
  let suffix = "";
  for (const byte of bytes) suffix += ID_ALPHABET[byte % ID_ALPHABET.length];
  return `RD-${suffix}`;
}

export async function create({ user, product, delivery, walletPaid = false, gameId = "" }) {
  const order = {
    id: newOrderId(),
    userId: String(user.id),
    chatId: user.id,
    username: user.username || "",
    name: [user.first_name, user.last_name].filter(Boolean).join(" ") || "",
    product: product.title,
    category: product.category,
    price: product.priceText,
    amount: product.amount,
    deliveryMode: delivery?.mode || "",
    deliveryLabel: delivery?.label || "",
    deliverTo: "",
    gameId: String(gameId || ""),
    payment: walletPaid ? "wallet" : "usdt",
    status: walletPaid ? "paid" : "awaiting_payment",
    createdAt: new Date().toISOString(),
    notified: false,
  };

  await store.setJSON(`rd:order:${order.id}`, order, ORDER_TTL);
  await store.push("rd:orders", order.id, 500);
  await store.push("rd:pending", order.id, 200);
  await store.push(`rd:user:${order.userId}:orders`, order.id, 20);
  await store.incr("rd:stat:orders");
  await store.addToSet("rd:users", order.userId);
  return order;
}

export async function get(id) {
  if (!id) return null;
  return store.getJSON(`rd:order:${String(id).toUpperCase()}`);
}

export async function patch(id, changes) {
  const order = await get(id);
  if (!order) return null;
  const next = { ...order, ...changes, updatedAt: new Date().toISOString() };
  await store.setJSON(`rd:order:${order.id}`, next, ORDER_TTL);
  return next;
}

export async function userOrders(userId, limit = 8) {
  const ids = await store.range(`rd:user:${userId}:orders`, 0, limit - 1);
  const orders = [];
  for (const id of ids) {
    const order = await get(id);
    if (order) orders.push(order);
  }
  return orders;
}

export async function latest(userId) {
  const [id] = await store.range(`rd:user:${userId}:orders`, 0, 0);
  return id ? get(id) : null;
}

export async function pending(limit = 10) {
  const ids = await store.range("rd:pending", 0, limit - 1);
  const orders = [];
  for (const id of ids) {
    const order = await get(id);
    if (
      order &&
      (order.status === "awaiting_payment" || order.status === "paid" || order.status === "payment_reported")
    ) {
      orders.push(order);
    }
  }
  return orders;
}

export async function reported(limit = 8) {
  const ids = await store.range("rd:orders", 0, 199);
  const list = [];
  for (const id of ids) {
    const order = await get(id);
    if (order && order.status === "payment_reported") list.push(order);
    if (list.length >= limit) break;
  }
  return list;
}

// Numbers for the current UTC day, built from the recent order index so it works
// with or without a durable store.
export async function todayStats() {
  const day = new Date().toISOString().slice(0, 10);
  const ids = await store.range("rd:orders", 0, 199);
  const buyers = new Set();
  let ordersTotal = 0;
  let delivered = 0;
  let pendingCount = 0;
  let reportedCount = 0;
  let revenue = 0;

  for (const id of ids) {
    const order = await get(id);
    if (!order || String(order.createdAt || "").slice(0, 10) !== day) continue;
    ordersTotal += 1;
    buyers.add(order.userId);
    if (order.status === "delivered") {
      delivered += 1;
      revenue += Number(order.amount) || 0;
    } else if (order.status === "payment_reported") {
      reportedCount += 1;
      pendingCount += 1;
    } else if (order.status === "awaiting_payment") {
      pendingCount += 1;
    }
  }

  return {
    orders: ordersTotal,
    users: buyers.size,
    delivered,
    pending: pendingCount,
    reported: reportedCount,
    revenue,
  };
}

export async function topProducts(limit = 8) {
  const ids = await store.range("rd:orders", 0, 299);
  const map = new Map();
  for (const id of ids) {
    const order = await get(id);
    if (!order || order.status === "cancelled") continue;
    const row = map.get(order.product) || { product: order.product, count: 0, revenue: 0 };
    row.count += 1;
    if (order.status === "delivered") row.revenue += Number(order.amount) || 0;
    map.set(order.product, row);
  }
  return [...map.values()]
    .sort((a, b) => b.count - a.count || b.revenue - a.revenue)
    .slice(0, limit);
}

export async function stats(chatId) {
  const [ordersTotal, paid, delivered, rejected, revenueCents, users] = await Promise.all([
    store.counter("rd:stat:orders"),
    store.counter("rd:stat:paid"),
    store.counter("rd:stat:delivered"),
    store.counter("rd:stat:rejected"),
    store.counter("rd:stat:revenue"),
    store.members("rd:users"),
  ]);

  return {
    ordersTotal,
    paid,
    delivered,
    pending: Math.max(0, ordersTotal - delivered - rejected),
    revenue: revenueCents / 100,
    users: users.length,
    chatId: String(chatId ?? ""),
  };
}

export async function adminChat() {
  if (ADMIN_CHAT_ID) return String(ADMIN_CHAT_ID);
  const saved = await store.getJSON("rd:admin:chat");
  return saved?.id ? String(saved.id) : "";
}

export async function rememberAdmin(chatId) {
  if (!chatId) return;
  await store.setJSON("rd:admin:chat", { id: String(chatId) });
}

export async function alertAdmin(order) {
  const chat = await adminChat();
  if (!chat) return false;
  const res = await callAdmin("sendMessage", {
    chat_id: chat,
    text: texts.adminOrder(order),
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: keyboards.adminKeyboard(order),
  });
  if (!res.ok) {
    console.error("admin alert failed:", res.description);
    return false;
  }
  await patch(order.id, { notified: true });
  return true;
}

// Sent when the buyer hands over the username the product should be activated on.
export async function notifyDeliveryTarget(order) {
  const chat = await adminChat();
  if (!chat) return false;
  const res = await callAdmin("sendMessage", {
    chat_id: chat,
    text: texts.adminDeliveryTarget(order),
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: keyboards.adminKeyboard(order),
  });
  return Boolean(res.ok);
}

export async function alertPayment(order, forward) {
  const chat = await adminChat();
  if (!chat) return false;
  if (forward?.messageId) {
    await call("forwardMessage", {
      chat_id: chat,
      from_chat_id: forward.chatId,
      message_id: forward.messageId,
    });
  }
  const res = await callAdmin("sendMessage", {
    chat_id: chat,
    text: texts.adminPayment(order),
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: keyboards.adminKeyboard(order),
  });
  return Boolean(res.ok);
}

// Orders created while no admin chat was known are delivered the moment an
// admin talks to the bot.
export async function flushUnnotified() {
  const chat = await adminChat();
  if (!chat) return 0;
  const ids = await store.range("rd:orders", 0, 49);
  let sent = 0;
  for (const id of ids) {
    const order = await get(id);
    if (!order || order.notified) continue;
    const res = await callAdmin("sendMessage", {
      chat_id: chat,
      text: order.status === "payment_reported" ? texts.adminPayment(order) : texts.adminOrder(order),
      parse_mode: "HTML",
      disable_web_page_preview: true,
      reply_markup: keyboards.adminKeyboard(order),
    });
    if (res.ok) {
      await patch(order.id, { notified: true });
      sent += 1;
    }
  }
  return sent;
}

export async function markStatus(orderId, approve) {
  const order = await get(orderId);
  if (!order) return null;
  if (order.status === "delivered" || order.status === "rejected") return order;

  const status = approve ? "delivered" : "rejected";
  const resolvedAt = new Date().toISOString();

  // An order paid from the wallet is never delivered when it is rejected, so
  // the money goes back into the buyer's balance instead of being kept.
  const refundCents =
    !approve && order.payment === "wallet" && !order.refundCents
      ? wallet.toCents(order.amount)
      : 0;

  const updated = await patch(orderId, {
    status,
    resolvedAt,
    ...(refundCents > 0 ? { refundCents, refundedAt: resolvedAt } : {}),
  });
  await store.remove("rd:pending", order.id);

  if (approve) {
    await store.incr("rd:stat:delivered");
    if (Number.isFinite(order.amount)) {
      await store.incr("rd:stat:revenue", Math.round(order.amount * 100));
    }
  } else {
    await store.incr("rd:stat:rejected");
  }

  if (refundCents > 0) {
    const balanceCents = await wallet.credit(order.userId, refundCents);
    await store.incr("rd:stat:refunded", refundCents);
    await patch(orderId, { refundedAt: new Date().toISOString(), refundBalanceCents: balanceCents });
    return { ...updated, refundBalanceCents: balanceCents };
  }

  return updated;
}

export async function cancel(orderId) {
  const order = await get(orderId);
  if (!order) return null;
  if (order.status !== "awaiting_payment") return order;

  const updated = await patch(orderId, {
    status: "cancelled",
    cancelledAt: new Date().toISOString(),
  });
  await store.remove("rd:pending", order.id);
  await store.incr("rd:stat:cancelled");
  return updated;
}

export async function reportCancel(order) {
  if (!order) return false;
  const chat = await adminChat();
  if (!chat) return false;
  const res = await callAdmin("sendMessage", {
    chat_id: chat,
    text: texts.adminCancelled(order),
    parse_mode: "HTML",
    disable_web_page_preview: true,
  });
  return Boolean(res.ok);
}

export async function notifyCancelled(order) {
  const chatId = order?.chatId || order?.userId;
  if (!chatId) return false;
  const res = await call("sendMessage", {
    chat_id: chatId,
    text: texts.cancelDone(order),
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: keyboards.mainMenu(),
  });
  return Boolean(res.ok);
}

export async function notifyBuyer(order, approve) {
  const chatId = order?.chatId || order?.userId;
  if (!chatId) return false;
  const res = await call("sendMessage", {
    chat_id: chatId,
    text: approve ? texts.buyerDelivered(order.id) : texts.buyerRejected(order),
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: approve ? keyboards.thankYouKeyboard() : keyboards.contactKeyboard(),
  });
  return Boolean(res.ok);
}

// Sent once after an update: asks every known buyer to press /start again.
export async function broadcastStart() {
  const users = await store.members("rd:users");
  let sent = 0;
  let failed = 0;
  const startedAt = Date.now();
  for (const chatId of users) {
    // Vercel functions are short-lived; stop well inside the time budget.
    if (Date.now() - startedAt > 20_000) break;
    const res = await call("sendMessage", {
      chat_id: chatId,
      text: texts.restartBroadcast(),
      parse_mode: "HTML",
      disable_web_page_preview: true,
      reply_markup: keyboards.restartKeyboard(),
    });
    if (res.ok) sent += 1;
    else failed += 1;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return { sent, failed, total: users.length };
}

export async function broadcast(message) {
  const users = await store.members("rd:users");
  let sent = 0;
  let failed = 0;
  for (const chatId of users.slice(0, 120)) {
    const res = await call("sendMessage", {
      chat_id: chatId,
      text: message,
      parse_mode: "HTML",
      disable_web_page_preview: true,
    });
    if (res.ok) sent += 1;
    else failed += 1;
    await new Promise((resolve) => setTimeout(resolve, 60));
  }
  return { sent, failed, total: users.length };
}
