// All user-facing copy in one place. Every builder returns Telegram HTML.
import {
  EXPLORER_TX,
  FLIPKART_GIFTCARD,
  MIN_DEPOSIT,
  PAYMENT_NETWORK,
  PROOF_CHANNEL,
  SOLANA_ADDRESS,
  SUPPORT_HANDLE,
  TELEGRAM_STARS_NFT,
  TON_ADDRESS,
  USDT_ADDRESS,
} from "./config.mjs";
import { catalogStats, categoryCounts } from "./catalog-utils.mjs";
import { priceInfo } from "./pricing.mjs";
import { depositTotals } from "./bonus.mjs";

const esc = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

export { esc };

const STATUS = {
  awaiting_payment: { label: "Awaiting payment", icon: "🕓" },
  paid: { label: "Paid from wallet — preparing", icon: "💳" },
  payment_reported: { label: "Payment reported — verifying", icon: "💰" },
  delivered: { label: "Delivered", icon: "✅" },
  rejected: { label: "Rejected", icon: "❌" },
  cancelled: { label: "Cancelled", icon: "🚫" },
};

export function statusLabel(status) {
  return STATUS[status]?.label || status;
}

export function statusIcon(status) {
  return STATUS[status]?.icon || "•";
}

export function welcome() {
  const { products, categories } = catalogStats();
  return `<b>𝗥𝗢𝗧𝗛 𝗗𝗜𝗚𝗜𝗧𝗔𝗟</b>
<i>Digital goods. Delivered fast.</i>

Gift cards · Game top-ups · Streaming · AI & subscriptions · VCC · Electronics

📦 <b>${products}</b> products · <b>${categories}</b> categories
⚡ Instant to 48h delivery
🛡 Warranty on eligible items
💬 Support 24/7 → ${SUPPORT_HANDLE}

Prices are in USDT. Pick a category to start, or tap 🔍 Search.`;
}

export function category(cat) {
  const { brands, products } = categoryCounts(cat);
  return `<b>${esc(cat.title)}</b>

${products} products · ${brands} brands
All prices in USDT

Choose a brand below.`;
}

export function brand(brand) {
  const lines = [];
  if (brand.isPlans) {
    for (const plan of ["monthly", "yearly", "lifetime"]) {
      if (brand.items[plan] == null) continue;
      lines.push(`${plan[0].toUpperCase()}${plan.slice(1)} · <b>${priceInfo(brand.items[plan]).text}</b>`);
    }
  } else {
    brand.items.forEach((item) => {
      const label = item.label || (item.get ? `${item.get} gift card` : "Digital product");
      lines.push(`${esc(label)} · <b>${priceInfo(item.pay).text}</b>`);
    });
  }
  return `<b>${esc(brand.name)}</b>
<i>${esc(brand.cat.title)}</i>

${lines.join("\n")}

Tap an item to see details.`;
}

export function askGameId(item) {
  return `🎮 <b>Game ID needed</b>

Product: <b>${esc(item.title)}</b>
Price: <b>${esc(item.info.text)}</b>

Send your in-game ID or name for <b>${esc(item.brand)}</b> — for example <code>123456789</code> or <code>ShadowHunter</code>.

We save it for this chat, so next time you only confirm it.`;
}

export function askGameIdSaved(item, savedId) {
  return `🎮 <b>Game ID</b>

Product: <b>${esc(item.title)}</b>
Price: <b>${esc(item.info.text)}</b>
Saved ID for <b>${esc(item.brand)}</b>: <code>${esc(savedId)}</code>

Tap ✅ Use saved ID or send a new one.`;
}

export function gameIdSaved(item, gameId) {
  return `✅ Game ID saved for <b>${esc(item.brand)}</b>: <code>${esc(gameId)}</code>`;
}

export function askUsername(order) {
  return `👤 <b>Order ${esc(order.id)}</b>

Product: <b>${esc(order.product)}</b>
Amount: <b>${esc(order.price)}</b>

Send the Telegram username where you want this activated, for example <code>@yourname</code>.`;
}

export function usernameSaved(order, handle) {
  return `✅ <b>Saved for ${esc(order.id)}</b>

Activation username: <b>${esc(handle)}</b>
Product: <b>${esc(order.product)}</b>

We activate it there as soon as your payment is confirmed.`;
}

export function adminDeliveryTarget(order) {
  return `📨 <b>Activation username — ${esc(order.id)}</b>

Product: <b>${esc(order.product)}</b>
Amount: <b>${esc(order.price)}</b>
Activate on: <b>${esc(order.deliverTo)}</b>

Deliver there, then tap ✅ Delivered.`;
}

export function product(item) {
  const original =
    item.info.original && item.info.original !== item.info.text
      ? ` <i>(≈ ${esc(item.info.original)})</i>`
      : "";
  return `<b>${esc(item.brand)}</b>
${esc(item.detail)}

💰 You pay: <b>${item.info.text}</b>${original}
🏷 ${esc(item.category)}
📦 Delivery: ${deliveryHint(item.catKey)}
🛡 Warranty: as listed on the product${deliveryChoices(item)}${item.catKey === "games" ? "\n🎮 Game ID: asked before payment, saved for next time" : ""}

${item.delivery?.length ? "Pick <b>Get link</b> or <b>Send username</b> below to start the order." : "Tap <b>Order now</b> to get payment details."}`;
}

function deliveryChoices(item) {
  if (!item.delivery?.length) return "";
  const labels = item.delivery.map((mode) => (mode === "link" ? "redeem link" : "your Telegram username"));
  return `\n🔑 Delivery: choose ${labels.join(" or ")}`;
}

function deliveryHint(catKey) {
  return (
    {
      gc_india: "instant",
      gc_intl: "instant",
      games: "5–15 minutes",
      streaming: "instant",
      premium: "instant – 30 minutes",
      vcc: "10–30 minutes",
      cardshop: "instant",
      electronics: "24–48 hours",
    }[catKey] || "instant – 30 minutes"
  );
}

export function searchResults(query, rows) {
  const lines = rows
    .map((row) => `• <b>${esc(row.brand)}</b> · ${esc(row.label)} — ${row.info.text}`)
    .join("\n");
  return `<b>🔍 Results for “${esc(query)}”</b>

${lines}

Tap a result to open it.`;
}

export function noResults(query) {
  return `🔍 No match for “${esc(query)}”.

Try a brand, game or product name — for example <i>netflix</i>, <i>free fire 1060</i>, <i>chatgpt</i>.`;
}

export function dealsMessage(rows) {
  const lines = rows
    .map((row) => `• <b>${esc(row.brand)}</b> · ${esc(row.label)} — <b>${row.info.text}</b>`)
    .join("\n");
  return `<b>🔥 Top sellers</b>

${lines}

Tap one to open it instantly.`;
}

export function deposit() {
  const minDeposit = MIN_DEPOSIT || "30";
  const lines = [];
  lines.push(`<b>💳 Deposit / pay</b>`);
  lines.push("");
  lines.push(`Minimum deposit: <b>${esc(minDeposit)} USDT</b>`);
  lines.push("");

  // USDT BEP20
  if (USDT_ADDRESS) {
    lines.push(`<b>1. USDT — ${PAYMENT_NETWORK}</b>`);
    lines.push(`Address (tap to copy):`);
    lines.push(`<code>${esc(USDT_ADDRESS)}</code>`);
    lines.push(`⚠️ Send USDT on ${PAYMENT_NETWORK} only.`);
    lines.push("");
  } else {
    lines.push(`<b>1. USDT — ${PAYMENT_NETWORK}</b>`);
    lines.push(`Address being updated — contact ${SUPPORT_HANDLE}.`);
    lines.push("");
  }

  // Solana
  lines.push(`<b>2. Solana (SOL / USDT-SPL)</b>`);
  if (SOLANA_ADDRESS) {
    lines.push(`Address (tap to copy):`);
    lines.push(`<code>${esc(SOLANA_ADDRESS)}</code>`);
  } else {
    lines.push(`Address being updated — contact ${SUPPORT_HANDLE}.`);
  }
  lines.push("");

  // TON
  lines.push(`<b>3. TON (TON / USDT-Jetton)</b>`);
  if (TON_ADDRESS) {
    lines.push(`Address (tap to copy):`);
    lines.push(`<code>${esc(TON_ADDRESS)}</code>`);
  } else {
    lines.push(`Address being updated — contact ${SUPPORT_HANDLE}.`);
  }
  lines.push("");

  // Flipkart gift card
  lines.push(`<b>4. Flipkart gift card</b>`);
  lines.push(`Send the gift card code/value to ${SUPPORT_HANDLE}.`);
  lines.push(`$20 = 2000 (select amount directly). Minimum deposit ${esc(minDeposit)} USDT equivalent.`);
  if (FLIPKART_GIFTCARD) {
    lines.push(`Reference: <code>${esc(FLIPKART_GIFTCARD)}</code>`);
  }
  lines.push("");

  // Telegram Stars NFT
  lines.push(`<b>5. Telegram Stars NFT</b>`);
  lines.push(`Send the NFT to ${TELEGRAM_STARS_NFT}.`);
  lines.push("");

  lines.push(`After paying, tap ✅ I've paid on your order and paste the transaction hash or send a screenshot.`);
  lines.push(`Questions? ${SUPPORT_HANDLE}`);

  return lines.join("\n");
}

export function depositFallback() {
  return deposit();
}

export function depositIntro(balanceCents = 0) {
  const balance = ((Number(balanceCents) || 0) / 100).toFixed(2);
  return `<b>💳 Deposit / pay</b>

Wallet balance: <b>$${balance}</b>

Select a deposit amount below. Bonus credit is added to your wallet automatically.

Minimum deposit: <b>${esc(MIN_DEPOSIT || "30")} USDT</b>`;
}

export function depositMethodIntro(amount) {
  const { amount: a, bonus, total } = depositTotals(amount);
  return `<b>💳 Deposit $${esc(a)}</b>

You send: <b>$${esc(a)} USDT</b>
Bonus: <b>+$${esc(bonus)}</b>
Total credit: <b>$${esc(total)}</b>

Choose a payment method:`;
}

export function depositDetails(amount, method) {
  const { amount: a, bonus, total } = depositTotals(amount);
  const lines = [];
  lines.push(`<b>💳 Deposit $${esc(a)} — ${methodLabel(method)}</b>`);
  lines.push("");
  lines.push(`You send: <b>$${esc(a)} USDT</b>`);
  lines.push(`Bonus: <b>+$${esc(bonus)}</b>`);
  lines.push(`Total credit: <b>$${esc(total)}</b>`);
  lines.push("");

  if (method === "usdt") {
    if (USDT_ADDRESS) {
      lines.push(`<b>USDT — ${PAYMENT_NETWORK}</b>`);
      lines.push(`Send exactly $${esc(a)} USDT to:`);
      lines.push(`<code>${esc(USDT_ADDRESS)}</code>`);
      lines.push(`⚠️ Send USDT on ${PAYMENT_NETWORK} only.`);
    } else {
      lines.push(`<b>USDT — ${PAYMENT_NETWORK}</b>`);
      lines.push(`Address being updated — contact ${SUPPORT_HANDLE}.`);
    }
  } else if (method === "sol") {
    lines.push(`<b>Solana (SOL / USDT-SPL)</b>`);
    if (SOLANA_ADDRESS) {
      lines.push(`Send $${esc(a)} USDT (or SOL equivalent) to:`);
      lines.push(`<code>${esc(SOLANA_ADDRESS)}</code>`);
    } else {
      lines.push(`Address being updated — contact ${SUPPORT_HANDLE}.`);
    }
  } else if (method === "ton") {
    lines.push(`<b>TON (TON / USDT-Jetton)</b>`);
    if (TON_ADDRESS) {
      lines.push(`Send $${esc(a)} USDT (or TON equivalent) to:`);
      lines.push(`<code>${esc(TON_ADDRESS)}</code>`);
    } else {
      lines.push(`Address being updated — contact ${SUPPORT_HANDLE}.`);
    }
  } else if (method === "fk") {
    lines.push(`<b>Flipkart gift card</b>`);
    lines.push(`Send a Flipkart gift card worth $${esc(a)} to ${SUPPORT_HANDLE}.`);
    lines.push(`$20 = 2000 (select amount directly).`);
    if (FLIPKART_GIFTCARD) lines.push(`Reference: <code>${esc(FLIPKART_GIFTCARD)}</code>`);
  } else if (method === "stars") {
    lines.push(`<b>Telegram Stars NFT</b>`);
    lines.push(`Send an NFT worth $${esc(a)} to ${TELEGRAM_STARS_NFT}.`);
  }

  lines.push("");
  lines.push(`After paying, send your transaction hash or screenshot to ${SUPPORT_HANDLE} for credit.`);
  lines.push(`Questions? ${SUPPORT_HANDLE}`);
  return lines.join("\n");
}

function methodLabel(method) {
  return (
    {
      usdt: "USDT (BEP20)",
      sol: "Solana",
      ton: "TON",
      fk: "Flipkart gift card",
      stars: "Telegram Stars NFT",
    }[method] || method
  );
}

export function help() {
  return `<b>❓ How to order</b>

1. Pick a category
2. Choose a brand
3. Open a product → <b>Order now</b>
4. Low balance? Top up your wallet first with <b>💳 Deposit</b>
5. Tap <b>Order now</b> again — the price is taken from your wallet balance
6. Admin delivers and messages you here

<b>💳 Wallet</b>
Deposit once, then buy anything instantly from your balance. Check it any time with /balance.

<b>⏱ Delivery times</b>
Gift cards — instant
Game top-ups — 5–15 min
Streaming — instant
VCC — 10–30 min
Electronics — 24–48 h

<b>📦 My orders</b>
Tap “My orders” in the menu to track status any time.

Need help? ${SUPPORT_HANDLE}`;
}

export function contact() {
  return `<b>💬 Contact</b>

Telegram: ${SUPPORT_HANDLE}
Proof channel: ${PROOF_CHANNEL}
Hours: 24/7

Average reply time: under 15 minutes.`;
}

export function about() {
  const { products, categories } = catalogStats();
  return `<b>ℹ️ About ROTH DIGITAL</b>

Digital goods store serving 10,000+ customers in 40+ countries.

📦 ${products} products in ${categories} categories
🔒 Secure, verified sources
⚡ Instant delivery on most items
🛡 Warranty on eligible products
💬 Human support, 24/7

Premium quality. Zero hassle.`;
}

export function terms() {
  return `<b>📄 Terms</b>

• Digital goods are non-refundable once delivered
• Warranty (where listed) covers replacement, not a refund
• Send USDT on ${PAYMENT_NETWORK} only — wrong network or wrong address transfers cannot be recovered
• Prices are shown in USDT and can change without notice
• Orders are delivered after payment is verified
• Fraud or chargeback attempts result in a permanent ban

Placing an order means you accept these terms.`;
}

export function orderMissing(orderId) {
  return `Order <code>${esc(orderId)}</code> was not found.

Send the order ID to ${SUPPORT_HANDLE} and we will check it for you.`;
}

export function orderCard(order) {
  const fromWallet = order.payment === "wallet" || order.status === "paid";
  const reported =
    order.status === "payment_reported"
      ? "\n\n💰 Payment reported — waiting for admin verification."
      : "";
  const delivery = order.deliveryLabel
    ? `\nDelivery: <b>${esc(order.deliveryLabel)}</b>${order.deliverTo ? ` → ${esc(order.deliverTo)}` : ""}`
    : "";
  const game = order.gameId ? `\n🎮 Game ID: <code>${esc(order.gameId)}</code>` : "";
  const payBlock = fromWallet
    ? "💳 Paid from your wallet balance. No transfer needed."
    : "💳 Top up your wallet with /deposit, then tap “I've paid”.";
  return `<b>Order ${esc(order.id)}</b>
${statusIcon(order.status)} ${statusLabel(order.status)}

Product: <b>${esc(order.product)}</b>${delivery}${game}
Amount: <b>${esc(order.price)}</b>

${payBlock}${reported}

${fromWallet ? "Admin is preparing your order." : "After paying, tap <b>I've paid</b> and paste the transaction hash."}`;
}

export function proofPrompt(orderId) {
  return `🧾 <b>Payment for ${esc(orderId)}</b>

Paste the transaction hash (0x…) or send a screenshot of the transfer.

Admin verifies within minutes.`;
}

export function proofReceived(orderId) {
  return `✅ <b>Proof received for ${esc(orderId)}</b>

Admin is verifying your payment now. You will get a message here as soon as it is delivered.`;
}

export function buyerDelivered(orderId) {
  return `✅ <b>Order ${esc(orderId)} delivered</b>

Thank you for shopping with ROTH DIGITAL. If something is not working, message ${SUPPORT_HANDLE} and we will fix it.

⭐ Reviews and proof: ${PROOF_CHANNEL}`;
}

export function buyerRejected(order) {
  const id = typeof order === "string" ? order : order?.id;
  const refundCents = typeof order === "object" ? Number(order?.refundCents) || 0 : 0;
  const refundBalance = typeof order === "object" ? Number(order?.refundBalanceCents) : NaN;

  if (refundCents > 0) {
    const refund = (refundCents / 100).toFixed(2);
    const balanceLine = Number.isFinite(refundBalance)
      ? `\nNew balance: <b>$${(refundBalance / 100).toFixed(2)}</b>`
      : "";
    return `❌ <b>Order ${esc(id)} rejected — money refunded</b>

We could not complete this order, so <b>$${refund}</b> was credited back to your wallet.${balanceLine}

Use it on any other product, or check it with /balance. Anything unclear? Message ${SUPPORT_HANDLE}.`;
  }

  return `❌ <b>Order ${esc(id)} could not be completed</b>

We could not verify the payment for this order. Message ${SUPPORT_HANDLE} with your transaction hash and we will sort it out.`;
}

export function orderStatusCard(order) {
  return `<b>Order ${esc(order.id)}</b>
${statusIcon(order.status)} ${statusLabel(order.status)}

Product: ${esc(order.product)}
Amount: ${esc(order.price)}
Placed: ${esc(String(order.createdAt || "").slice(0, 16).replace("T", " "))} UTC${
    order.txHash ? `\nTx: <code>${esc(order.txHash)}</code>` : ""
  }`;
}

export function myOrders(orders) {
  const blocks = orders.map(
    (order) => `${statusIcon(order.status)} <b>${esc(order.id)}</b> · ${esc(order.product)}
   ${esc(order.price)} · ${statusLabel(order.status)} · ${esc(String(order.createdAt || "").slice(0, 10))}`,
  );
  return `<b>📦 Your orders</b>

${blocks.join("\n\n")}

Tap Support if anything looks wrong.`;
}

export function noOrders() {
  return `<b>📦 No orders yet</b>

Pick a product from the menu and your order will appear here.`;
}

export function adminOrder(order) {
  const buyer = order.username
    ? `@${esc(order.username)}`
    : esc(order.name || "no username");
  const delivery = order.deliveryLabel
    ? `\nDelivery: <b>${esc(order.deliveryLabel)}</b>${order.deliverTo ? ` → ${esc(order.deliverTo)}` : ""}`
    : "";
  const payment = order.payment === "wallet" || order.status === "paid"
    ? "\nPayment: <b>💳 wallet balance — already paid</b>"
    : "";
  const game = order.gameId ? `\n🎮 Game ID: <code>${esc(order.gameId)}</code>` : "";
  return `🆕 <b>New order ${esc(order.id)}</b>

Product: <b>${esc(order.product)}</b>${delivery}${game}
Amount: <b>${esc(order.price)}</b>${payment}
Buyer: ${buyer}
ID: <code>${esc(order.userId)}</code>
Time: ${esc(String(order.createdAt || "").slice(0, 16).replace("T", " "))} UTC

Confirm the payment, then tap ✅ Delivered.`;
}

export function adminPayment(order) {
  const buyer = order.username
    ? `@${esc(order.username)}`
    : esc(order.name || "no username");
  const tx = order.txHash
    ? `\nTx: <code>${esc(order.txHash)}</code>\nVerify: ${EXPLORER_TX}${esc(order.txHash)}`
    : "";
  const shot = order.screenshot ? "\nScreenshot: sent above." : "";
  const delivery = order.deliveryLabel
    ? `\nDelivery: <b>${esc(order.deliveryLabel)}</b>${order.deliverTo ? ` → ${esc(order.deliverTo)}` : ""}`
    : "";
  const payment = order.payment === "wallet" || order.status === "paid"
    ? "\nPayment: <b>💳 wallet balance — already paid</b>"
    : "";
  const game = order.gameId ? `\n🎮 Game ID: <code>${esc(order.gameId)}</code>` : "";
  return `💰 <b>Payment reported — ${esc(order.id)}</b>

Product: <b>${esc(order.product)}</b>${delivery}${game}
Amount: <b>${esc(order.price)}</b>${payment}
Buyer: ${buyer}
ID: <code>${esc(order.userId)}</code>${tx}${shot}

Check the transfer, then deliver or reject.`;
}

export function adminPanel(stats) {
  return `<b>🛠 Admin panel</b>

👥 Users: <b>${stats.users}</b>
📦 Orders: <b>${stats.ordersTotal}</b>
🕓 Pending: <b>${stats.pending}</b>
💰 Payments reported: <b>${stats.paid}</b>
✅ Delivered: <b>${stats.delivered}</b>
💵 Revenue: <b>${stats.revenue.toFixed(2)} USDT</b>

<b>Commands</b>
<code>/orders</code> — pending orders
<code>/deliver RD-XXXXXX</code> — mark delivered
<code>/reject RD-XXXXXX</code> — reject order
<code>/stats</code> — this summary
<code>/broadcast text</code> — message all users

Your chat id: <code>${stats.chatId}</code>`;
}

export function adminStats(stats) {
  return `<b>📊 Stats</b>

👥 Users: ${stats.users}
📦 Orders: ${stats.ordersTotal}
🕓 Pending: ${stats.pending}
💰 Payments reported: ${stats.paid}
✅ Delivered: ${stats.delivered}
💵 Revenue: ${stats.revenue.toFixed(2)} USDT`;
}

export function adminPending(orders) {
  if (!orders.length) return "✅ No pending orders right now.";
  const blocks = orders.map(
    (order) => `${statusIcon(order.status)} <b>${esc(order.id)}</b>
${esc(order.product)} · ${esc(order.price)}
Buyer: ${order.username ? `@${esc(order.username)}` : esc(order.name || order.userId)} · <code>${esc(order.userId)}</code>`,
  );
  return `<b>🕓 Pending orders (${orders.length})</b>

${blocks.join("\n\n")}`;
}

export function notAdmin() {
  return "This command is for store admins only.";
}

// ───────────────────────── control bot (admin) ─────────────────────────

export function adminBotPanel(stats) {
  return `<b>🛠 ROTH CONTROL</b>
<i>Private control bot — only you can use it.</i>

👥 Users: <b>${stats.users}</b>
📦 Orders: <b>${stats.ordersTotal}</b>
🕓 Pending: <b>${stats.pending}</b>
💰 Payments reported: <b>${stats.paid}</b>
✅ Delivered: <b>${stats.delivered}</b>
💵 Revenue: <b>${stats.revenue.toFixed(2)} USDT</b>

<b>Commands</b>
<code>/orders</code> — live pending orders
<code>/paid</code> — payments waiting for review
<code>/order RD-XXXXXX</code> — open one order
<code>/deliver RD-XXXXXX</code> — deliver + notify buyer
<code>/reject RD-XXXXXX</code> — reject + notify buyer
<code>/cancel RD-XXXXXX</code> — cancel an unpaid order
<code>/today</code> — today's numbers
<code>/top</code> — best selling products
<code>/broadcast text</code> — message every buyer
<code>/startall</code> — “start again” broadcast after an update
<code>/deposits</code> — wallet top-ups to review
<code>/credit id 25</code> — add 25 USDT to a wallet
<code>/reply id text</code> — DM one buyer
<code>/ban id</code> · <code>/unban id</code> · <code>/bans</code>
<code>/users</code> — recent buyers
<code>/find text</code> — search orders
<code>/stats</code> — numbers

New orders land here automatically.`;
}

export function adminBotHelp() {
  return `<b>🛠 ROTH CONTROL — help</b>

Everything the store bot gets is mirrored here:
• every new order
• every “I've paid” with tx hash or screenshot

<b>Order actions</b>
<code>/deliver RD-XXXXXX</code>
<code>/reject RD-XXXXXX</code>
<code>/cancel RD-XXXXXX</code> — unpaid only
Buttons on each order do the same thing.

<b>Talking to buyers</b>
<code>/reply 12345678 your text</code> — delivered through the store bot.

<b>Blocking</b>
<code>/ban 12345678</code> · <code>/unban 12345678</code> · <code>/bans</code>

<b>Broadcast</b>
<code>/broadcast Your text here</code> — HTML allowed, sent to every known buyer.
<code>/startall</code> — sends “bot updated, tap Start again” to every buyer.

<b>Wallets</b>
<code>/deposits</code> — top-ups waiting for review (buttons credit or reject).
<code>/credit 12345678 25</code> — add 25 USDT to a buyer's wallet.
Buyers can check their own balance with /balance.

<b>Numbers</b>
<code>/today</code> · <code>/top</code> · <code>/paid</code> · <code>/stats</code>

<b>Lookups</b>
<code>/order RD-XXXXXX</code> · <code>/find netflix</code> · <code>/users</code>

Your chat id: this chat.`;
}

export function adminOrderCard(order) {
  const buyer = order.username
    ? `@${esc(order.username)}`
    : esc(order.name || "no username");
  const lines = [
    `<b>${statusIcon(order.status)} ${esc(order.id)}</b> · ${statusLabel(order.status)}`,
    `${esc(order.product)} · <b>${esc(order.price)}</b>`,
    `Buyer: ${buyer} · <code>${esc(order.userId)}</code>`,
  ];
  if (order.payment === "wallet" || order.status === "paid") {
    lines.push("Payment: 💳 wallet balance — already paid");
  }
  if (order.gameId) lines.push(`🎮 Game ID: <code>${esc(order.gameId)}</code>`);
  if (order.txHash) {
    lines.push(`Tx: <code>${esc(order.txHash)}</code>`);
    lines.push(`Verify: ${EXPLORER_TX}${esc(order.txHash)}`);
  }
  if (order.note) lines.push(`Note: ${esc(order.note)}`);
  if (order.screenshot) lines.push("Screenshot: sent in the store bot chat");
  if (order.createdAt) {
    lines.push(`Placed: ${esc(String(order.createdAt).slice(0, 16).replace("T", " "))} UTC`);
  }
  return lines.join("\n");
}

export function adminDecision(order, approve) {
  const refund = !approve && Number(order?.refundCents) > 0
    ? `\n$${(Number(order.refundCents) / 100).toFixed(2)} credited back to the buyer's wallet.`
    : "";
  return `${approve ? "✅ Delivered" : "❌ Rejected"} — <b>${esc(order.id)}</b>
${esc(order.product)} · ${esc(order.price)}
Buyer notified${approve ? " · revenue counted" : ""}.${refund}`;
}

export function adminUsers(total, rows) {
  const lines = rows.length
    ? rows
        .map(
          (row) =>
            `• ${esc(row.name || row.username || row.id)} — <code>${esc(row.id)}</code>`,
        )
        .join("\n")
    : "No buyers yet.";
  return `<b>👥 Buyers</b>\n\nTotal: <b>${total}</b>\n\n${lines}`;
}

export function adminFind(query, rows) {
  if (!rows.length) return `🔍 No orders matching “${esc(query)}”.`;
  const lines = rows
    .map(
      (order) =>
        `${statusIcon(order.status)} <b>${esc(order.id)}</b> · ${esc(order.product)} · ${esc(order.price)}\n   ${order.username ? `@${esc(order.username)}` : esc(order.name || order.userId)} · ${statusLabel(order.status)}`,
    )
    .join("\n\n");
  return `<b>🔍 Orders matching “${esc(query)}”</b>\n\n${lines}`;
}

// ───────────────────────── wishlist ─────────────────────────

export function wishlist(items) {
  const lines = items
    .map((item) => `• <b>${esc(item.brand)}</b> · ${esc(item.detail)} — ${item.info.text}`)
    .join("\n");
  return `<b>❤️ Your saved items</b>\n\n${lines}\n\nOpen a product to remove it from your saved list.`;
}

export function wishlistEmpty() {
  return `<b>❤️ Nothing saved yet</b>\n\nOpen any product and tap <b>❤️ Save</b> to keep it here for later.`;
}

export function banned() {
  return `🚫 <b>Access blocked</b>\n\nThis account cannot use the shop right now. If you think this is a mistake, contact ${SUPPORT_HANDLE}.`;
}

// ───────────────────────── cancel ─────────────────────────

export function cancelDone(order) {
  return `<b>Order ${esc(order.id)}</b>\n🚫 Cancelled\n\nNo payment is expected for this order. You can order again any time.`;
}

export function cancelNotAllowed(order) {
  return `Order <b>${esc(order?.id || "")}</b> is ${statusLabel(order?.status)} — it can no longer be cancelled.\n\nNeed help? ${SUPPORT_HANDLE}`;
}

// ───────────────────────── control bot extras ─────────────────────────

export function adminCancelled(order) {
  const buyer = order.username
    ? `@${esc(order.username)}`
    : esc(order.name || order.userId);
  return `🚫 <b>Order cancelled</b> — ${esc(order.id)}\n${esc(order.product)} · ${esc(order.price)}\nBuyer: ${buyer}`;
}

export function adminToday(data) {
  return `<b>📅 Today (UTC)</b>\n\n🧾 Orders: <b>${data.orders}</b>\n👥 Buyers: <b>${data.users}</b>\n🕓 Pending: <b>${data.pending}</b>\n💰 Reported: <b>${data.reported}</b>\n✅ Delivered: <b>${data.delivered}</b>\n💵 Revenue: <b>${data.revenue.toFixed(2)} USDT</b>`;
}

export function adminTop(rows) {
  if (!rows.length) return "No orders yet — nothing to rank.";
  const lines = rows
    .map(
      (row, index) =>
        `${index + 1}. ${esc(row.product)} — <b>${row.count}</b>× · ${row.revenue.toFixed(2)} USDT`,
    )
    .join("\n");
  return `<b>🏆 Top products</b>\n\n${lines}`;
}

export function adminPaid(rows) {
  if (!rows.length) return "✅ No payments waiting for verification.";
  const lines = rows
    .map(
      (order) =>
        `💰 <b>${esc(order.id)}</b> · ${esc(order.product)} · ${esc(order.price)}\n   ${order.username ? `@${esc(order.username)}` : esc(order.name || order.userId)}${order.txHash ? ` · <code>${esc(order.txHash)}</code>` : ""}`,
    )
    .join("\n\n");
  return `<b>💰 Payments reported (${rows.length})</b>\n\n${lines}\n\nUse /deliver or /reject with the order id.`;
}

export function adminBans(ids) {
  if (!ids.length) return "🙂 No one is blocked.";
  return `<b>🚫 Blocked buyers (${ids.length})</b>\n\n${ids.map((id) => `• <code>${esc(id)}</code>`).join("\n")}`;
}

export function adminReplySent(chatId) {
  return `✉️ Message delivered to <code>${esc(chatId)}</code> through the store bot.`;
}

// ───────────────────────── wallet ─────────────────────────

const money = (cents) => `$${((Number(cents) || 0) / 100).toFixed(2)}`;

export function wallet(balanceCents) {
  return `<b>💳 Your wallet</b>

Balance: <b>${money(balanceCents)}</b>

Deposit once and then every order is paid instantly from this balance — no address to copy at checkout.

Top up below, then order any product.`;
}

export function topUp(item, balanceCents) {
  const price = Number(item.amount) || 0;
  const have = (Number(balanceCents) || 0) / 100;
  const shortfall = Math.max(0, price - have);
  return `<b>💳 Wallet balance needed</b>

Product: <b>${esc(item.title)}</b>
Price: <b>${esc(item.priceText)}</b>
Your balance: <b>$${have.toFixed(2)}</b>
Add at least: <b>$${shortfall.toFixed(2)}</b>

Top up your wallet first, then tap <b>Order now</b> again — the price is taken from your balance instantly.`;
}

export function depositMethodName(method) {
  return (
    {
      usdt: "USDT (BEP20)",
      sol: "Solana",
      ton: "TON",
      fk: "Flipkart gift card",
      stars: "Telegram Stars NFT",
    }[method] || method
  );
}

export function depositProofPrompt(amount, method) {
  return `<b>🧾 Deposit ${esc(amount)} USDT — ${esc(depositMethodName(method))}</b>

After sending the payment, paste the transaction hash here or send a screenshot.

Admin credits your wallet after checking the transfer.`;
}

// Total shown on the deposit screens = what actually gets credited.
function depositCreditOf(dep) {
  const paid = Number(dep.amount) || 0;
  const bonus = Number(dep.bonus) || 0;
  const total = Number(dep.credit) || paid + bonus;
  return { paid, bonus, total };
}

export function depositSubmitted(dep) {
  const { paid, bonus, total } = depositCreditOf(dep);
  const bonusLine = bonus > 0 ? `\nBonus: <b>+$${bonus.toFixed(2)}</b>` : "";
  return `<b>🕓 Deposit submitted — ${esc(dep.id)}</b>

Amount: <b>$${paid.toFixed(2)} USDT</b>${bonusLine}
Total credit: <b>$${total.toFixed(2)}</b>
Method: <b>${esc(depositMethodName(dep.method))}</b>

Admin is checking it now. Your wallet balance updates here as soon as it is credited.`;
}

export function depositCredited(dep, balanceText) {
  const { paid, bonus, total } = depositCreditOf(dep);
  const bonusLine = bonus > 0 ? `\nBonus: <b>+$${bonus.toFixed(2)}</b>` : "";
  return `✅ <b>Wallet credited — ${esc(dep.id)}</b>

You sent: <b>$${paid.toFixed(2)}</b>${bonusLine}
Added: <b>+$${total.toFixed(2)}</b>
New balance: <b>${esc(balanceText)}</b>

You can order any product now — the price is taken from your balance.`;
}

export function depositRejected(dep) {
  return `❌ <b>Deposit ${esc(dep.id)} could not be verified</b>

We could not match the transfer. Send the transaction hash to ${SUPPORT_HANDLE} and we will fix it.`;
}

export function walletCreditedAdmin(amountText, balanceText) {
  return `✅ <b>Wallet credited</b>

Added: <b>${esc(amountText)}</b>
New balance: <b>${esc(balanceText)}</b>

You can order right away.`;
}

export function adminDeposit(dep) {
  const buyer = dep.username ? `@${esc(dep.username)}` : esc(dep.name || dep.userId);
  const { paid, bonus, total } = depositCreditOf(dep);
  const creditLine =
    bonus > 0
      ? `\nTotal credit: <b>$${total.toFixed(2)}</b> ($${paid.toFixed(2)} + $${bonus.toFixed(2)} bonus)`
      : `\nTotal credit: <b>$${total.toFixed(2)}</b>`;
  return `💳 <b>Deposit ${esc(dep.id)}</b>

Amount: <b>${paid.toFixed(2)} USDT</b>${creditLine}
Method: <b>${esc(depositMethodName(dep.method))}</b>
Buyer: ${buyer} · <code>${esc(dep.userId)}</code>
Proof: <code>${esc(dep.proof || "not provided")}</code>
Status: ${esc(dep.status)}

Check the transfer, then tap ✅ Credit wallet.`;
}

export function adminDeposits(rows) {
  const lines = rows
    .map(
      (dep) =>
        `• <b>${esc(dep.id)}</b> · $${depositCreditOf(dep).paid.toFixed(2)} → $${depositCreditOf(dep).total.toFixed(2)} credit · ${esc(depositMethodName(dep.method))}\n   ${dep.username ? `@${esc(dep.username)}` : esc(dep.name || dep.userId)} · <code>${esc(dep.userId)}</code>`,
    )
    .join("\n\n");
  return `<b>💳 Deposits waiting (${rows.length})</b>\n\n${lines}\n\nCredit or reject below.`;
}

export function adminCreditDone(userId, amountText, balanceText) {
  return `✅ Credited <b>${esc(amountText)}</b> to <code>${esc(userId)}</code>.\nNew balance: <b>${esc(balanceText)}</b>. Buyer notified.`;
}

export function restartBroadcast() {
  return `<b>🔄 Bot updated — start again</b>

💳 Wallet balance is live: deposit once, then buy any product instantly from your balance.

Tap <b>Start again</b> or send /start to load the new menu.`;
}
