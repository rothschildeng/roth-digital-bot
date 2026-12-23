// Central configuration. Every value comes from the environment so the same
// code runs on Vercel (webhook), Render or a local long-polling process.
//
// Names kept for backwards compatibility with the existing project settings:
//   TELEGRAM_BOT_TOKEN | Bottoken
//   USDT_BEP20_ADDRESS | Usdtbep20 | USDT_ADDRESS

function pick(...keys) {
  for (const key of keys) {
    const value = process.env[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

export const BOT_TOKEN = pick("TELEGRAM_BOT_TOKEN", "Bottoken");

// Second, private bot that only the owner can use: it receives every order and
// controls them (deliver / reject / broadcast). @rothsIlluminati_bot.
export const ADMIN_BOT_TOKEN = pick("ADMIN_BOT_TOKEN", "ADMINBOT_TOKEN", "Admintoken");
export const ADMIN_BOT_API_BASE = ADMIN_BOT_TOKEN
  ? `https://api.telegram.org/bot${ADMIN_BOT_TOKEN}`
  : "";

export const ADMIN_USERNAME =
  pick("ADMIN_USERNAME", "SUPPORT_USERNAME").replace(/^@/, "") || "nyxarok";
export const SUPPORT_HANDLE = `@${ADMIN_USERNAME}`;

// Chat that receives order alerts and may use the admin bot. When it is missing
// the store bot remembers the admin chat the first time an admin talks to it.
export const ADMIN_CHAT_ID = pick("ADMIN_CHAT_ID", "ADMIN_CHAT");
export const ADMIN_BOT_CHAT_ID = pick("ADMIN_BOT_CHAT_ID", "ADMIN_CHAT_ID", "ADMIN_CHAT");

export const USDT_ADDRESS = pick("USDT_BEP20_ADDRESS", "Usdtbep20", "USDT_ADDRESS");
export const SOLANA_ADDRESS = pick("SOLANA_ADDRESS", "SOLANA_USDT_ADDRESS", "SOL_ADDRESS");
export const TON_ADDRESS = pick("TON_ADDRESS", "TON_USDT_ADDRESS");
export const FLIPKART_GIFTCARD = pick("FLIPKART_GIFTCARD", "FLIPKART_ADDRESS", "FLIPKART_CODE");
export const TELEGRAM_STARS_NFT = pick("TELEGRAM_STARS_NFT", "STARS_NFT", "STARS_NFT_HANDLE") || "@nyxarok";
export const MIN_DEPOSIT = pick("MIN_DEPOSIT") || "30";
export const PAYMENT_NETWORK = pick("PAYMENT_NETWORK") || "BEP20 (BSC)";
export const EXPLORER_TX = pick("PAYMENT_EXPLORER") || "https://bscscan.com/tx/";
export const PROOF_CHANNEL = pick("PROOF_CHANNEL") || "@ROTH_PROOF";

// Deposit QR is rendered by a public QR service; set QR_ENABLED=false to turn
// it off and keep the address as plain copyable text only.
export const QR_ENABLED = pick("QR_ENABLED").toLowerCase() !== "false";

export const VERSION = "4.6.2";
export const API_BASE = `https://api.telegram.org/bot${BOT_TOKEN}`;
