// Wallet top-ups. The buyer pays to a deposit address, admin reviews the proof
// and taps "Credit wallet"; only then does the balance become spendable.
import { randomBytes } from "node:crypto";
import { call, callAdmin } from "./telegram.mjs";
import * as orders from "./orders.mjs";
import * as store from "./store.mjs";
import * as texts from "./texts.mjs";
import * as wallet from "./wallet.mjs";
import * as keyboards from "./keyboards.mjs";
import { depositTotals } from "./bonus.mjs";

const DEPOSIT_TTL = 60 * 60 * 24 * 120; // 120 days
const ID_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function newDepositId() {
  const bytes = randomBytes(5);
  let suffix = "";
  for (const byte of bytes) suffix += ID_ALPHABET[byte % ID_ALPHABET.length];
  return `DP-${suffix}`;
}

export async function create({ user, amount, method, proof }) {
  const totals = depositTotals(amount);
  const dep = {
    id: newDepositId(),
    userId: String(user.id),
    chatId: user.id,
    username: user.username || "",
    name: [user.first_name, user.last_name].filter(Boolean).join(" ") || "",
    amount: totals.amount,
    bonus: totals.bonus,
    credit: totals.total,
    method: method || "usdt",
    proof: String(proof || "").slice(0, 140),
    status: "awaiting_review",
    createdAt: new Date().toISOString(),
    notified: false,
  };
  await store.setJSON(`rd:dep:${dep.id}`, dep, DEPOSIT_TTL);
  await store.push("rd:deps", dep.id, 300);
  await store.addToSet("rd:users", dep.userId);
  await store.incr("rd:stat:deposits");
  return dep;
}

export async function get(id) {
  if (!id) return null;
  return store.getJSON(`rd:dep:${String(id).toUpperCase()}`);
}

export async function patch(id, changes) {
  const dep = await get(id);
  if (!dep) return null;
  const next = { ...dep, ...changes, updatedAt: new Date().toISOString() };
  await store.setJSON(`rd:dep:${dep.id}`, next, DEPOSIT_TTL);
  return next;
}

export async function pending(limit = 8) {
  const ids = await store.range("rd:deps", 0, 199);
  const list = [];
  for (const id of ids) {
    const dep = await get(id);
    if (dep && dep.status === "awaiting_review") list.push(dep);
    if (list.length >= limit) break;
  }
  return list;
}

export async function alertAdmin(dep) {
  const chat = await orders.adminChat();
  if (!chat) return false;
  const res = await callAdmin("sendMessage", {
    chat_id: chat,
    text: texts.adminDeposit(dep),
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: keyboards.adminDepositKeyboard(dep),
  });
  if (res.ok) await patch(dep.id, { notified: true });
  return Boolean(res.ok);
}

export async function approve(id) {
  const dep = await get(id);
  if (!dep) return null;
  if (dep.status === "credited") return dep;

  // The screen promises amount + bonus, so the wallet gets exactly that.
  const totals = depositTotals(dep.amount);
  const bonus = Number.isFinite(Number(dep.bonus)) && dep.bonus != null ? Number(dep.bonus) : totals.bonus;
  const credit = bonus + (Number(dep.amount) || 0);

  const next = await patch(id, {
    status: "credited",
    bonus,
    credit,
    creditedAt: new Date().toISOString(),
  });
  const total = await wallet.credit(dep.userId, wallet.toCents(credit));
  await store.incr("rd:stat:deposit_total", wallet.toCents(credit));

  await call("sendMessage", {
    chat_id: dep.chatId || dep.userId,
    text: texts.depositCredited(next, wallet.money(total)),
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: keyboards.walletKeyboard(),
  });
  return { ...next, balanceCents: total };
}

export async function reject(id) {
  const dep = await get(id);
  if (!dep) return null;
  if (dep.status !== "awaiting_review") return dep;
  const next = await patch(id, { status: "rejected", rejectedAt: new Date().toISOString() });
  await call("sendMessage", {
    chat_id: dep.chatId || dep.userId,
    text: texts.depositRejected(next),
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: keyboards.contactKeyboard(),
  });
  return next;
}
