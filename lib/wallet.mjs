// Buyer wallet. Balances are stored in USDT cents so money maths never drifts.
import * as store from "./store.mjs";

export function toCents(amount) {
  const value = Number(amount);
  return Number.isFinite(value) ? Math.round(value * 100) : 0;
}

export function money(cents) {
  return `$${((Number(cents) || 0) / 100).toFixed(2)}`;
}

const key = (userId) => `rd:wallet:${userId}`;

export async function balance(userId) {
  return Number(await store.counter(key(userId))) || 0;
}

export async function credit(userId, cents) {
  const amount = Math.round(Number(cents) || 0);
  if (!userId || !amount) return balance(userId);
  return store.incr(key(userId), amount);
}

// Returns { ok, balance }. Nothing is deducted unless the full amount is there.
export async function charge(userId, cents) {
  const amount = Math.round(Number(cents) || 0);
  const available = await balance(userId);
  if (amount <= 0 || available < amount) return { ok: false, balance: available };
  const next = await store.incr(key(userId), -amount);
  return { ok: true, balance: next };
}
