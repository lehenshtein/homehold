import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { describeDb, makeRecipe, prisma, resetData } from '../helpers/db';
import { startFakeTelegram, TgCall } from '../helpers/fakes';

describeDb('Telegram bot (against a fake Bot API)', () => {
  let tg: Awaited<ReturnType<typeof startFakeTelegram>>;
  let blocked = new Set<string>();
  let mod: typeof import('../../src/apps/recipe/telegram');

  beforeAll(async () => {
    tg = await startFakeTelegram((call: TgCall) =>
      blocked.has(String(call.body.chat_id))
        ? { ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' }
        : { ok: true, result: true },
    );
    process.env.TELEGRAM_API_BASE = tg.base;
    process.env.TELEGRAM_BOT_TOKEN = 'TEST:TOKEN';
    mod = await import('../../src/apps/recipe/telegram');
  });
  afterAll(() => tg.close());

  beforeEach(async () => {
    await resetData();
    tg.calls.length = 0;
    blocked = new Set();
    for (let i = 0; i < 12; i++) {
      await makeRecipe({ title: `Dish ${i}`, difficulty: (['easy', 'medium', 'hard'] as const)[i % 3], cuisine: i % 2 ? 'Thai' : 'Italian' });
    }
  });

  const msg = (text: string, id = 42) => ({ update_id: 1, message: { chat: { id, username: 'me' }, text } });

  it('/start subscribes, welcomes, and sends today’s menu', async () => {
    await mod.handleUpdate(msg('/start'));
    expect(await prisma.telegramSubscriber.findUnique({ where: { chatId: '42' } })).toMatchObject({ active: true });
    expect(tg.calls.map((c) => c.method)).toEqual(['sendMessage', 'sendMediaGroup', 'sendMessage']);
    const post = tg.calls[2].body;
    expect(post.parse_mode).toBe('HTML');
    expect(String(post.text)).toContain('https://homehold.test/recipes?r=');
    expect((tg.calls[1].body.media as unknown[]).length).toBe(9);
  });

  it('/stop unsubscribes; /start again resubscribes', async () => {
    await mod.handleUpdate(msg('/start'));
    await mod.handleUpdate(msg('/stop'));
    expect((await prisma.telegramSubscriber.findUnique({ where: { chatId: '42' } }))!.active).toBe(false);
    await mod.handleUpdate(msg('/start@HomeholdBot'));
    expect((await prisma.telegramSubscriber.findUnique({ where: { chatId: '42' } }))!.active).toBe(true);
  });

  it('broadcast sends the same post to everyone and drops blocked chats', async () => {
    await prisma.telegramSubscriber.createMany({ data: [{ chatId: '1' }, { chatId: '2' }, { chatId: '3', active: false }] });
    blocked.add('2');
    const report = await mod.broadcastDaily('2026-12-17');
    expect(report).toEqual({ sent: 1, failed: 0, deactivated: 1 });
    expect((await prisma.telegramSubscriber.findUnique({ where: { chatId: '2' } }))!.active).toBe(false);
    expect(tg.calls.some((c) => c.body.chat_id === '3')).toBe(false);

    // Re-sending the same day produces byte-identical text.
    const first = tg.calls.find((c) => c.method === 'sendMessage' && c.body.chat_id === '1')!.body.text;
    tg.calls.length = 0;
    await mod.sendDailyTo('1', '2026-12-17');
    expect(tg.calls.find((c) => c.method === 'sendMessage')!.body.text).toBe(first);
  });
});
