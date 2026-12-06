// Vercel build step: materialise the bot source from a pinned commit.
//
// The deploy in this project uploads only the small deploy files through the
// Vercel API, so this script pulls the exact committed source (catalog + bot
// modules) instead of a hand-copied bundle. Bump BOT_REF when deploying a new
// revision, or set the BOT_REF env var on the build.
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const REPO = "rothschildeng/roth-digital-bot";
const REF = process.env.BOT_REF || "e64f8da";
const BASE = `https://raw.githubusercontent.com/${REPO}/${REF}`;

const FILES = [
  "catalog.mjs",
  "api/telegram.mjs",
  "lib/config.mjs",
  "lib/telegram.mjs",
  "lib/pricing.mjs",
  "lib/store.mjs",
  "lib/catalog-utils.mjs",
  "lib/texts.mjs",
  "lib/keyboards.mjs",
  "lib/orders.mjs",
  "lib/handler.mjs",
];

for (const file of FILES) {
  const res = await fetch(`${BASE}/${file}`);
  if (!res.ok) throw new Error(`fetch ${file} failed: HTTP ${res.status}`);
  const body = await res.text();
  if (!body.includes("export")) throw new Error(`unexpected content in ${file}`);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, body);
  console.log(`prepared ${file} (${body.length} bytes)`);
}

console.log(`bot source ready at ${REF}`);
