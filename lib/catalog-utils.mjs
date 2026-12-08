// Catalog helpers. Callback data is index based ("p:4:1:2") so it stays well
// under Telegram's 64-byte limit no matter how long a brand name is.
import { CATALOG } from "../catalog.mjs";
import { priceInfo } from "./pricing.mjs";

export const CATEGORY_KEYS = Object.keys(CATALOG);
export const PLAN_LABELS = { monthly: "Monthly", yearly: "Yearly", lifetime: "Lifetime" };

// Items that can be delivered in more than one way list the keys here; the bot
// turns each key into its own button on the product card.
export const DELIVERY_MODES = {
  link: { label: "🔗 Get link", text: "Redeem link" },
  username: { label: "👤 Send username", text: "Telegram username" },
};

export function deliveryModes(item) {
  const keys = Array.isArray(item?.delivery) ? item.delivery : [];
  return keys.filter((key) => DELIVERY_MODES[key]);
}

const DELIVERY = {
  gc_india: "instant",
  gc_intl: "instant",
  games: "5–15 min",
  streaming: "instant",
  premium: "instant – 30 min",
  vcc: "10–30 min",
  cardshop: "instant",
  electronics: "24–48 h",
};

export function deliveryFor(catKey) {
  return DELIVERY[catKey] || "instant – 30 min";
}

export function categoryAt(index) {
  const key = CATEGORY_KEYS[Number(index)];
  if (!key) return null;
  return { key, ...CATALOG[key] };
}

export function itemCount(items) {
  if (Array.isArray(items)) return items.length;
  return Object.keys(PLAN_LABELS).filter((plan) => items[plan] != null).length;
}

export function categoryCounts(cat) {
  const brands = Object.entries(cat.brands);
  // A plan-based brand (cardshop) counts as one product, matching the catalog's
  // published product count; its monthly/yearly options are shown inside.
  const products = brands.reduce(
    (total, [, items]) => total + (Array.isArray(items) ? items.length : 1),
    0,
  );
  return { brands: brands.length, products };
}

export function brandAt(ci, bi) {
  const cat = categoryAt(ci);
  if (!cat) return null;
  const entries = Object.entries(cat.brands);
  const entry = entries[Number(bi)];
  if (!entry) return null;
  const [name, items] = entry;
  return {
    ci: Number(ci),
    bi: Number(bi),
    name,
    items,
    isPlans: !Array.isArray(items),
    cat,
  };
}

export function productAt(ci, bi, ref) {
  const brand = brandAt(ci, bi);
  if (!brand) return null;

  if (brand.isPlans) {
    const plan = String(ref);
    const raw = brand.items[plan];
    if (raw == null) return null;
    const info = priceInfo(raw);
    const label = PLAN_LABELS[plan] || plan;
    return {
      ci: brand.ci,
      bi: brand.bi,
      ref: plan,
      brand: brand.name,
      category: brand.cat.title,
      catKey: brand.cat.key,
      detail: `${label} plan`,
      title: `${brand.name} · ${label}`,
      info,
      priceText: info.text,
      amount: info.amount,
    };
  }

  const index = Number.parseInt(ref, 10);
  const item = Number.isInteger(index) ? brand.items[index] : null;
  if (!item) return null;

  const info = priceInfo(item.pay);
  // Gift cards carry a `get` value (what the buyer receives); everything else
  // carries a `label` (what the buyer gets).
  const detail = item.label || (item.get ? `${item.get} gift card` : "Digital product");
  return {
    ci: brand.ci,
    bi: brand.bi,
    ref: String(index),
    delivery: deliveryModes(item),
    brand: brand.name,
    category: brand.cat.title,
    catKey: brand.cat.key,
    detail,
    title: `${brand.name} · ${detail}`,
    info,
    priceText: info.text,
    amount: info.amount,
  };
}

let indexCache = null;

export function searchIndex() {
  if (indexCache) return indexCache;
  indexCache = [];

  CATEGORY_KEYS.forEach((catKey, ci) => {
    const cat = CATALOG[catKey];
    Object.entries(cat.brands).forEach(([brand, items], bi) => {
      if (Array.isArray(items)) {
        items.forEach((item, ii) => {
          const info = priceInfo(item.pay);
          indexCache.push({
            ci,
            bi,
            ref: String(ii),
            catKey,
            catTitle: cat.title,
            brand,
            label: item.label || (item.get ? `${item.get} gift card` : "Digital product"),
            info,
          });
        });
      } else {
        for (const plan of Object.keys(PLAN_LABELS)) {
          if (items[plan] == null) continue;
          const info = priceInfo(items[plan]);
          indexCache.push({
            ci,
            bi,
            ref: plan,
            catKey,
            catTitle: cat.title,
            brand,
            label: `${PLAN_LABELS[plan]} plan`,
            info,
          });
        }
      }
    });
  });

  return indexCache;
}

function normalise(value) {
  return String(value ?? "").toLowerCase();
}

export function searchProducts(query, limit = 8) {
  const tokens = normalise(query)
    .split(/[\s,+/&|]+/)
    .filter(Boolean)
    .slice(0, 6);
  if (!tokens.length) return [];

  const scored = [];
  for (const row of searchIndex()) {
    const haystack = normalise(`${row.brand} ${row.label} ${row.catTitle}`);
    const brand = normalise(row.brand);
    let score = 0;
    for (const token of tokens) {
      if (haystack.includes(token)) score += token.length >= 3 ? 3 : 1;
      else if (brand.includes(token)) score += 2;
      else {
        score = -1;
        break;
      }
    }
    if (score > 0) scored.push({ row, score });
  }

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      (a.row.info.amount ?? Number.MAX_SAFE_INTEGER) -
        (b.row.info.amount ?? Number.MAX_SAFE_INTEGER),
  );

  const seen = new Set();
  const results = [];
  for (const { row } of scored) {
    const key = `${row.ci}:${row.bi}:${row.ref}`;
    if (seen.has(key)) continue;
    seen.add(key);
    results.push(row);
    if (results.length >= limit) break;
  }
  return results;
}

const DEAL_QUERIES = [
  "Free Fire 1060",
  "Netflix Premium 4K",
  "ChatGPT Plus FW",
  "Spotify 12 Months",
  "Claude Pro 1M",
  "YouTube Premium 12",
  "iPhone 16",
  "Steam 50",
];

export function deals(limit = 6) {
  const results = [];
  const seen = new Set();
  for (const query of DEAL_QUERIES) {
    const hit = searchProducts(query, 1)[0];
    if (!hit) continue;
    const key = `${hit.ci}:${hit.bi}:${hit.ref}`;
    if (seen.has(key)) continue;
    seen.add(key);
    results.push(hit);
    if (results.length >= limit) break;
  }
  return results;
}

export function catalogStats() {
  let products = 0;
  for (const key of CATEGORY_KEYS) {
    products += categoryCounts(CATALOG[key]).products;
  }
  return { categories: CATEGORY_KEYS.length, products };
}
