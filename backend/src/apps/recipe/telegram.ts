import prisma from '../../library/prisma';
import { getState, setState } from './importer';
import { dayString } from './lib/day';
import { formatAlbum, formatDailyPost, GOODBYE_TEXT, WELCOME_TEXT } from './lib/telegram-format';
import { ensureDailyPicks } from './daily.service';

// Telegram bot: subscription via /start, /stop, /today, plus the morning
// broadcast. Uses long polling (getUpdates), not a webhook — no public
// endpoint needed. Only ONE process may poll a bot token at a time, so
// polling only runs where TELEGRAM_POLLING=true (prod). Local dev and the
// test suite point TELEGRAM_API_BASE at a fake server instead.

function token(): string | null {
  return process.env.TELEGRAM_BOT_TOKEN || null;
}

function apiBase(): string {
  return (process.env.TELEGRAM_API_BASE || 'https://api.telegram.org').replace(/\/$/, '');
}

export function siteUrl(): string {
  return process.env.SITE_URL || 'https://homehold.website';
}

export class TelegramError extends Error {
  constructor(message: string, public readonly code: number) {
    super(message);
  }
}

export async function tg<T = unknown>(method: string, payload: object, timeoutMs = 30_000): Promise<T> {
  const t = token();
  if (!t) throw new Error('TELEGRAM_BOT_TOKEN is not set');
  const res = await fetch(`${apiBase()}/bot${t}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: T; description?: string; error_code?: number };
  if (!data.ok) throw new TelegramError(data.description || `Telegram ${method} failed`, data.error_code ?? res.status);
  return data.result as T;
}

export async function sendDailyTo(chatId: string, day: string = dayString()): Promise<void> {
  const items = await ensureDailyPicks(day);
  if (items.length === 0) {
    await tg('sendMessage', { chat_id: chatId, text: 'The recipe catalog is still empty — check back tomorrow.' });
    return;
  }
  const album = formatAlbum(items, siteUrl());
  if (album.length >= 2) {
    try {
      await tg('sendMediaGroup', { chat_id: chatId, media: album, disable_notification: true }, 60_000);
    } catch (err) {
      // A dead image URL fails the whole album; the text post still goes out.
      if (err instanceof TelegramError && err.code === 403) throw err;
      console.warn(`[telegram] album failed for ${chatId}: ${(err as Error).message}`);
    }
  }
  await tg('sendMessage', {
    chat_id: chatId,
    text: formatDailyPost(day, items, siteUrl()),
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
  });
}

export async function broadcastDaily(day: string = dayString()): Promise<{ sent: number; failed: number; deactivated: number }> {
  const subscribers = await prisma.telegramSubscriber.findMany({ where: { active: true } });
  const report = { sent: 0, failed: 0, deactivated: 0 };
  for (const s of subscribers) {
    try {
      await sendDailyTo(s.chatId, day);
      report.sent++;
    } catch (err) {
      // 403 = user blocked the bot / chat gone: stop sending to it.
      if (err instanceof TelegramError && (err.code === 403 || /chat not found/i.test(err.message))) {
        await prisma.telegramSubscriber.update({ where: { chatId: s.chatId }, data: { active: false } });
        report.deactivated++;
      } else {
        report.failed++;
        console.error(`[telegram] send to ${s.chatId} failed: ${(err as Error).message}`);
      }
    }
    await new Promise((r) => setTimeout(r, 400)); // stay far below rate limits
  }
  await setState('lastBroadcast', `${day} ${JSON.stringify(report)}`);
  return report;
}

interface Update {
  update_id: number;
  message?: { chat: { id: number; username?: string; first_name?: string }; text?: string };
}

export async function handleUpdate(update: Update): Promise<void> {
  const msg = update.message;
  if (!msg?.text) return;
  const chatId = String(msg.chat.id);
  const command = msg.text.trim().split(/\s|@/)[0].toLowerCase();

  // Account link for shopping lists: the site shows t.me/<bot>?start=link-<code>
  const arg = msg.text.trim().split(/\s+/)[1] ?? '';
  if ((command === '/start' && arg.startsWith('link-')) || command === '/link') {
    const code = arg.replace(/^link-/, '');
    const user = code ? await prisma.user.findFirst({ where: { telegramLinkCode: code } }) : null;
    if (!user) {
      await tg('sendMessage', { chat_id: chatId, text: 'That link code is not valid any more. Open the Shopping page on the site and tap “Connect Telegram” again.' });
      return;
    }
    // one chat ↔ one account: unlink it from anyone else first
    await prisma.user.updateMany({ where: { telegramChatId: chatId, NOT: { id: user.id } }, data: { telegramChatId: null } });
    await prisma.user.update({ where: { id: user.id }, data: { telegramChatId: chatId, telegramLinkCode: null } });
    await tg('sendMessage', { chat_id: chatId, text: `Linked to ${user.username} on Homehold. Shopping lists you send from the site will arrive here.` });
    return;
  }

  if (command === '/start') {
    await prisma.telegramSubscriber.upsert({
      where: { chatId },
      create: { chatId, username: msg.chat.username ?? msg.chat.first_name ?? null },
      update: { active: true },
    });
    await tg('sendMessage', { chat_id: chatId, text: WELCOME_TEXT, parse_mode: 'HTML' });
    await sendDailyTo(chatId);
  } else if (command === '/stop') {
    await prisma.telegramSubscriber.updateMany({ where: { chatId }, data: { active: false } });
    await tg('sendMessage', { chat_id: chatId, text: GOODBYE_TEXT });
  } else if (command === '/today') {
    await sendDailyTo(chatId);
  }
}

let polling = false;

export function startPolling(): void {
  if (polling || !token()) return;
  polling = true;
  void (async () => {
    let offset = Number((await getState('telegram:offset').catch(() => null)) ?? 0);
    console.log('[telegram] polling started');
    while (polling) {
      try {
        const updates = await tg<Update[]>('getUpdates', { offset, timeout: 50, allowed_updates: ['message'] }, 65_000);
        for (const u of updates) {
          offset = u.update_id + 1;
          await handleUpdate(u).catch((err) => console.error(`[telegram] update ${u.update_id}: ${(err as Error).message}`));
        }
        if (updates.length) await setState('telegram:offset', String(offset));
      } catch (err) {
        console.error(`[telegram] poll error: ${(err as Error).message}`);
        await new Promise((r) => setTimeout(r, 5000));
      }
    }
  })();
}

export function stopPolling(): void {
  polling = false;
}
