// Catalog amounts are stored in their original currency. Everything the bot
// shows is converted to USDT with these reference rates (override with env).
const RATE = {
  INR_PER_USDT: positive(process.env.INR_PER_USDT, 88),
  GBP_USDT: positive(process.env.GBP_USDT, 1.27),
  EUR_USDT: positive(process.env.EUR_USDT, 1.08),
  IDR_PER_USDT: positive(process.env.IDR_PER_USDT, 16_200),
};

function positive(value, fallback) {
  const parsed = Number.parseFloat(value ?? "");
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function format(amount) {
  return amount >= 1000
    ? amount.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",")
    : amount.toFixed(2);
}

/**
 * priceInfo("₹1,549") -> { amount: 17.6, text: "17.60 USDT", original: "₹1,549" }
 * priceInfo(15)        -> { amount: 15,   text: "15.00 USDT", original: "" }
 */
export function priceInfo(price) {
  if (typeof price === "number" && Number.isFinite(price)) {
    return { amount: price, text: `${format(price)} USDT`, original: "" };
  }

  const raw = String(price ?? "").trim();
  if (!raw) return { amount: null, text: "—", original: "" };

  const plus = raw.endsWith("+");
  const body = raw.replace(/\+$/, "").replace(/,/g, "").trim();
  const match = body.match(/^([₹£$€])?\s*([\d.]+)\s*([KM])?\s*([A-Z]{3})?$/i);
  if (!match) return { amount: null, text: raw, original: "" };

  const [, symbol, amountText, multiplier, code] = match;
  let usdt = Number.parseFloat(amountText);
  if (!Number.isFinite(usdt)) return { amount: null, text: raw, original: "" };

  if (multiplier === "K" || multiplier === "k") usdt *= 1_000;
  if (multiplier === "M" || multiplier === "m") usdt *= 1_000_000;

  if (symbol === "₹") usdt /= RATE.INR_PER_USDT;
  else if (symbol === "£") usdt *= RATE.GBP_USDT;
  else if (symbol === "€") usdt *= RATE.EUR_USDT;
  else if (!symbol && String(code || "").toUpperCase() === "IDR") usdt /= RATE.IDR_PER_USDT;
  else if (!symbol) return { amount: usdt, text: `${format(usdt)} USDT${plus ? "+" : ""}`, original: "" };

  usdt = Math.round(usdt * 100) / 100;
  return {
    amount: usdt,
    text: `${format(usdt)} USDT${plus ? "+" : ""}`,
    original: raw,
  };
}

export function toUSDT(price) {
  return priceInfo(price).text;
}
