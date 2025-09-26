// index.js — Professional Solana Pay Telegram bot
import 'dotenv/config';
import { Telegraf, Markup } from 'telegraf';
import qrcode from 'qrcode';
import { Low } from 'lowdb';
import { JSONFile } from 'lowdb/node';
import { Connection, PublicKey, clusterApiUrl, Keypair } from '@solana/web3.js';
import { encodeURL, findReference, validateTransfer } from '@solana/pay';
import BigNumber from 'bignumber.js';
import fs from 'fs';
import path from 'path';

// --- Load .env config
const BOT_TOKEN = process.env.BOT_TOKEN;
const RECEIVER_ADDRESS = process.env.RECEIVER_ADDRESS;
const RPC_URL = process.env.RPC_URL || clusterApiUrl('mainnet-beta');
const ADMIN_CHAT_ID = process.env.ADMIN_CHAT_ID || null;

if (!BOT_TOKEN) throw new Error('❌ BOT_TOKEN missing in .env');
if (!RECEIVER_ADDRESS) throw new Error('❌ RECEIVER_ADDRESS missing in .env');

// --- Setup
const connection = new Connection(RPC_URL, 'confirmed');
const bot = new Telegraf(BOT_TOKEN);

// --- Database
const dbFile = path.join(process.cwd(), 'db.json');
const adapter = new JSONFile(dbFile);
const db = new Low(adapter);

async function initDb() {
  await db.read();
  db.data ||= { orders: [] };
  await db.write();
}

// --- Plans
const PLANS = [
  { id: 'basic', label: 'Basic — Small push', priceSOL: 0.1 },
  { id: 'pro', label: 'Pro — Medium push', priceSOL: 0.5 },
  { id: 'max', label: 'Max — Big push', priceSOL: 1.0 },
];

function formatSOL(sol) {
  return `${sol} SOL`;
}

function makePlanKeyboard() {
  return Markup.inlineKeyboard(
    PLANS.map((p) =>
      Markup.button.callback(`${p.label} — ${formatSOL(p.priceSOL)}`, `plan:${p.id}`)
    ),
    { columns: 1 }
  );
}

function generateOrderId() {
  return `ord_${Date.now()}_${Math.floor(Math.random() * 9000 + 1000)}`;
}

async function saveOrder(order) {
  await db.read();
  const idx = db.data.orders.findIndex((o) => o.id === order.id);
  if (idx === -1) db.data.orders.push(order);
  else db.data.orders[idx] = order;
  await db.write();
}

// --- Bot commands
bot.start(async (ctx) => {
  await ctx.reply('🚀 Welcome to Solana Trending Bot!\n\nChoose a promotion plan:', makePlanKeyboard());
});

bot.action(/plan:(.+)/, async (ctx) => {
  const planId = ctx.match[1];
  const plan = PLANS.find((p) => p.id === planId);
  if (!plan) return ctx.answerCbQuery('Invalid plan.');

  const orderId = generateOrderId();
  const reference = Keypair.generate().publicKey;

  const url = encodeURL({
    recipient: new PublicKey(RECEIVER_ADDRESS),
    amount: new BigNumber(plan.priceSOL),
    reference,
    label: 'Solana Trending Bot',
    message: `Payment for ${plan.label}`,
  });

  const qr = await qrcode.toBuffer(url.toString());

  const order = {
    id: orderId,
    userId: ctx.from.id,
    planId: plan.id,
    reference: reference.toBase58(),
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
  await saveOrder(order);

  await ctx.replyWithPhoto(
    { source: qr },
    {
      caption: `💳 *Payment Instructions*\n\n` +
        `🔹 Plan: *${plan.label}*\n` +
        `🔹 Amount: *${formatSOL(plan.priceSOL)}*\n` +
        `🔹 Wallet Address:\n\`${RECEIVER_ADDRESS}\`\n\n` +
        `✅ Send the payment and we’ll confirm it automatically.`,
      parse_mode: 'Markdown'
    }
  );

  await ctx.answerCbQuery();
});

// --- Launch bot
initDb().then(() => {
  bot.launch();
  console.log('🚀 Bot launched and ready.');
});

// Graceful stop
process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
