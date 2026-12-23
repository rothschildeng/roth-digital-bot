// Inline keyboards. Callback data stays short: index refs for categories and
// products, order ids for the order flow.
import { CATALOG } from "../catalog.mjs";
import { ADMIN_USERNAME } from "./config.mjs";
import {
  CATEGORY_KEYS,
  DELIVERY_MODES,
  brandAt,
  itemCount,
  PLAN_LABELS,
} from "./catalog-utils.mjs";
import { priceInfo } from "./pricing.mjs";
import { DEPOSIT_TIERS } from "./bonus.mjs";

export function cut(text, max = 60) {
  const value = String(text ?? "");
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

const menuRow = (label) => [{ text: label, callback_data: "mm" }];

export function mainMenu() {
  const rows = [];
  CATEGORY_KEYS.forEach((key, index) => {
    const button = { text: cut(CATALOG[key].title, 30), callback_data: `cat:${index}` };
    if (index % 2 === 0) rows.push([button]);
    else rows[rows.length - 1].push(button);
  });
  rows.push([
    { text: "🔍 Search", callback_data: "search" },
    { text: "🔥 Top sellers", callback_data: "deals" },
  ]);
  rows.push([
    { text: "💳 Deposit USDT", callback_data: "deposit" },
    { text: "💰 Balance", callback_data: "balance" },
  ]);
  rows.push([
    { text: "📦 My orders", callback_data: "myorders" },
    { text: "❤️ Wishlist", callback_data: "wishlist" },
  ]);
  rows.push([{ text: "💬 Support", callback_data: "contact" }]);
  rows.push([
    { text: "❓ How to order", callback_data: "help" },
    { text: "ℹ️ About", callback_data: "about" },
  ]);
  rows.push([{ text: "📄 Terms", callback_data: "terms" }]);
  return { inline_keyboard: rows };
}

export function categoryKeyboard(ci) {
  const cat = CATALOG[CATEGORY_KEYS[Number(ci)]];
  if (!cat) return mainMenu();
  const rows = Object.entries(cat.brands).map(([name, items], bi) => [
    { text: cut(`${name} · ${itemCount(items)}`), callback_data: `br:${ci}:${bi}` },
  ]);
  rows.push([
    { text: "⬅️ Back", callback_data: "mm" },
    { text: "🏠 Menu", callback_data: "mm" },
  ]);
  return { inline_keyboard: rows };
}

export function brandKeyboard(ci, bi) {
  const brand = brandAt(ci, bi);
  if (!brand) return mainMenu();
  const rows = [];

  if (brand.isPlans) {
    for (const plan of Object.keys(PLAN_LABELS)) {
      if (brand.items[plan] == null) continue;
      rows.push([
        {
          text: `${PLAN_LABELS[plan]} · ${priceInfo(brand.items[plan]).text}`,
          callback_data: `p:${ci}:${bi}:${plan}`,
        },
      ]);
    }
  } else {
    brand.items.forEach((item, ii) => {
      const info = priceInfo(item.pay);
      const label = item.label || (item.get ? `${item.get} gift card` : "Digital product");
      rows.push([
        {
          text: cut(`${label} · ${info.text}`, 60),
          callback_data: `p:${ci}:${bi}:${ii}`,
        },
      ]);
    });
  }

  rows.push([
    { text: "⬅️ Back", callback_data: `cat:${ci}` },
    { text: "🏠 Menu", callback_data: "mm" },
  ]);
  return { inline_keyboard: rows };
}

export function productKeyboard(item, saved = false) {
  const delivery = item.delivery || [];
  const orderRows = delivery.length
    ? delivery.map((mode) => [
        {
          text: DELIVERY_MODES[mode].label,
          callback_data: `o:${item.ci}:${item.bi}:${item.ref}:${mode}`,
        },
      ])
    : [[{ text: "🛒 Order now", callback_data: `o:${item.ci}:${item.bi}:${item.ref}` }]];
  return {
    inline_keyboard: [
      ...orderRows,
      [
        saved
          ? { text: "💔 Remove", callback_data: `wr:${item.ci}:${item.bi}:${item.ref}` }
          : { text: "❤️ Save", callback_data: `w:${item.ci}:${item.bi}:${item.ref}` },
        { text: "📦 My orders", callback_data: "myorders" },
      ],
      [
        { text: "⬅️ Back", callback_data: `br:${item.ci}:${item.bi}` },
        { text: "🏠 Menu", callback_data: "mm" },
      ],
    ],
  };
}

export function wishlistKeyboard(items) {
  const buttons = items.map((item) => [
    {
      text: cut(`${item.info.text} · ${item.brand} ${item.detail}`, 60),
      callback_data: `p:${item.ci}:${item.bi}:${item.ref}`,
    },
  ]);
  buttons.push([
    { text: "🔍 Search", callback_data: "search" },
    { text: "🏠 Menu", callback_data: "mm" },
  ]);
  return { inline_keyboard: buttons };
}

export function orderKeyboard(orderId, status) {
  const rows = [[{ text: "✅ I've paid", callback_data: `pay:${orderId}` }]];
  if (!status || status === "awaiting_payment") {
    rows.push([{ text: "🚫 Cancel order", callback_data: `cx:${orderId}` }]);
  }
  rows.push([
    { text: "📦 My orders", callback_data: "myorders" },
    { text: "🏠 Menu", callback_data: "mm" },
  ]);
  return { inline_keyboard: rows };
}

export function adminKeyboard(order) {
  const buyerButton = order.username
    ? { text: "👤 Buyer", url: `https://t.me/${order.username}` }
    : { text: "👤 Buyer", url: `tg://user?id=${order.userId}` };
  const rows = [
    [
      { text: "✅ Delivered", callback_data: `adm:ok:${order.id}:${order.userId}` },
      { text: "❌ Reject", callback_data: `adm:no:${order.id}:${order.userId}` },
    ],
  ];
  if (order.status === "awaiting_payment") {
    rows.push([
      { text: "🚫 Cancel", callback_data: `adm:cancel:${order.id}:${order.userId}` },
    ]);
  }
  rows.push([buyerButton]);
  return { inline_keyboard: rows };
}

export function resultsKeyboard(rows) {
  const buttons = rows.map((row) => [
    {
      text: cut(`${row.info.text} · ${row.brand} ${row.label}`, 60),
      callback_data: `p:${row.ci}:${row.bi}:${row.ref}`,
    },
  ]);
  buttons.push([
    { text: "🔍 Search again", callback_data: "search" },
    { text: "🏠 Menu", callback_data: "mm" },
  ]);
  return { inline_keyboard: buttons };
}

const DEPOSIT_AMOUNTS = DEPOSIT_TIERS;

export function depositAmountKeyboard() {
  const rows = DEPOSIT_AMOUNTS.map((o) => [
    {
      text: `$${o.amount} → $${o.amount + o.bonus} (+$${o.bonus} bonus)`,
      callback_data: `depamt:${o.amount}`,
    },
  ]);
  rows.push([
    { text: "⬅️ Back", callback_data: "mm" },
    { text: "🏠 Menu", callback_data: "mm" },
  ]);
  return { inline_keyboard: rows };
}

export function depositMethodKeyboard(amount) {
  return {
    inline_keyboard: [
      [{ text: "USDT (BEP20)", callback_data: `depmeth:usdt:${amount}` }],
      [{ text: "Solana", callback_data: `depmeth:sol:${amount}` }],
      [{ text: "TON", callback_data: `depmeth:ton:${amount}` }],
      [{ text: "Flipkart Gift Card", callback_data: `depmeth:fk:${amount}` }],
      [{ text: "Telegram Stars NFT", callback_data: `depmeth:stars:${amount}` }],
      [
        { text: "⬅️ Back to amounts", callback_data: "deposit" },
        { text: "🏠 Menu", callback_data: "mm" },
      ],
    ],
  };
}

export function depositDetailKeyboard(amount, method) {
  const rows = [];
  if (method) {
    rows.push([{ text: "✅ I've paid", callback_data: `depay:${amount}:${method}` }]);
  }
  rows.push([{ text: "⬅️ Back to methods", callback_data: `depamt:${amount}` }]);
  rows.push([{ text: "🏠 Menu", callback_data: "mm" }]);
  return { inline_keyboard: rows };
}

// Shown on the wallet screen and after a top-up is credited.
export function walletKeyboard() {
  return {
    inline_keyboard: [
      [{ text: "💳 Deposit to wallet", callback_data: "deposit" }],
      [
        { text: "📦 My orders", callback_data: "myorders" },
        { text: "🏠 Menu", callback_data: "mm" },
      ],
    ],
  };
}

// Shown when a buyer opens a product without enough balance.
export function topUpKeyboard(item) {
  return {
    inline_keyboard: [
      [{ text: "💳 Add funds to wallet", callback_data: "deposit" }],
      [
        { text: "⬅️ Back to product", callback_data: `p:${item.ci}:${item.bi}:${item.ref}` },
        { text: "🏠 Menu", callback_data: "mm" },
      ],
    ],
  };
}

export function gameIdKeyboard() {
  return {
    inline_keyboard: [
      [{ text: "✅ Use saved ID", callback_data: "gok" }],
      [{ text: "✏️ Change ID", callback_data: "gnew" }],
      [{ text: "🏠 Menu", callback_data: "mm" }],
    ],
  };
}

export function adminDepositKeyboard(dep) {
  return {
    inline_keyboard: [
      [
        { text: "✅ Credit wallet", callback_data: `dep:ok:${dep.id}` },
        { text: "❌ Reject", callback_data: `dep:no:${dep.id}` },
      ],
    ],
  };
}

export function restartKeyboard() {
  return { inline_keyboard: [[{ text: "🔄 Start again", callback_data: "mm" }]] };
}

export function backOnly() {
  return { inline_keyboard: [menuRow("🏠 Main menu")] };
}

export function contactKeyboard() {
  return {
    inline_keyboard: [
      [{ text: "💬 Message support", url: `https://t.me/${ADMIN_USERNAME}` }],
      menuRow("🏠 Main menu"),
    ],
  };
}

export function thankYouKeyboard() {
  return {
    inline_keyboard: [
      [{ text: "🛍 Browse more", callback_data: "mm" }],
      [
        { text: "📦 My orders", callback_data: "myorders" },
        { text: "💬 Support", callback_data: "contact" },
      ],
    ],
  };
}

export function adminMenuKeyboard() {
  return {
    inline_keyboard: [
      [
        { text: "🕓 Pending", callback_data: "admin:pending" },
        { text: "💰 Reported", callback_data: "admin:paid" },
      ],
      [
        { text: "📊 Stats", callback_data: "admin:stats" },
        { text: "📅 Today", callback_data: "admin:today" },
      ],
      [
        { text: "🏆 Top products", callback_data: "admin:top" },
        { text: "👥 Users", callback_data: "admin:users" },
      ],
      [{ text: "💳 Deposits", callback_data: "admin:deposits" }],
      [{ text: "🚫 Bans", callback_data: "admin:bans" }],
      [{ text: "🔄 Start-again broadcast", callback_data: "admin:startall" }],
      [{ text: "🏠 Panel", callback_data: "admin:menu" }],
    ],
  };
}

export function adminPanelKeyboard() {
  return {
    inline_keyboard: [
      [
        { text: "🕓 Pending orders", callback_data: "admin:pending" },
        { text: "📊 Stats", callback_data: "admin:stats" },
      ],
      menuRow("🏠 Main menu"),
    ],
  };
}
