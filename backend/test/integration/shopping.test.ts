import request from 'supertest';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { describeDb, makeRecipe, makeUser, prisma, resetData } from '../helpers/db';
import { startFakeTelegram, TgCall } from '../helpers/fakes';

const app = createApp();
const ing = (name: string, quantity: number | null, unit: string | null) => ({ name, quantity, unit, note: null });

describeDb('Kitchen shopping lists', () => {
  let tgApi: Awaited<ReturnType<typeof startFakeTelegram>>;
  let mod: typeof import('../../src/apps/recipe/telegram');
  let me = '', wife = '', cook = '', plain = '';
  let tomYum = '', goulash = '';

  beforeAll(async () => {
    tgApi = await startFakeTelegram((call: TgCall) => (call.method === 'getMe' ? { ok: true, result: { username: 'homehold_test_bot' } } : { ok: true, result: true }));
    process.env.TELEGRAM_API_BASE = tgApi.base;
    process.env.TELEGRAM_BOT_TOKEN = 'TEST:TOKEN';
    mod = await import('../../src/apps/recipe/telegram');
  });
  afterAll(() => tgApi.close());

  beforeEach(async () => {
    await resetData();
    tgApi.calls.length = 0;
    me = (await makeUser('me', { permissions: ['recipes', 'kitchen-ai'] })).token;
    wife = (await makeUser('wife', { permissions: ['recipes', 'kitchen-ai'] })).token;
    cook = (await makeUser('cook', { permissions: ['recipes'] })).token;
    plain = (await makeUser('plain')).token;
    tomYum = (await makeRecipe({ title: 'Tom Yum', servings: 2, ingredients: [ing('Prawns', 200, 'g'), ing('Onion', 1, null), ing('Lime', 1, null)] })).id;
    goulash = (await makeRecipe({ title: 'Goulash', servings: 4, ingredients: [ing('Beef', 0.8, 'kg'), ing('Onions', 2, null)] })).id;
  });

  const item = (list: { items: Array<{ name: string }> }, n: string) => list.items.find((i) => i.name.toLowerCase().startsWith(n))!;

  it('builds one merged list from recipes × servings; tick, remove, re-portion, custom items', async () => {
    await request(app).get('/shopping').set('authorization', plain).expect(403);
    let list = (await request(app).post('/shopping').set('authorization', me).send({ name: 'Saturday', recipeId: tomYum, servings: 4 }).expect(201)).body;
    list = (await request(app).post(`/shopping/${list.id}/recipes`).set('authorization', me).send({ recipeId: goulash, servings: 4 }).expect(200)).body;
    expect(list.recipes.map((r: { title: string; servings: number }) => [r.title, r.servings])).toEqual([['Tom Yum', 4], ['Goulash', 4]]);
    expect(item(list, 'prawn')).toMatchObject({ quantity: 400, unit: 'g' });
    expect(item(list, 'onion')).toMatchObject({ quantity: 4, recipes: ['Tom Yum', 'Goulash'] });

    // tick onions, remove lime, add a custom item
    list = (await request(app).patch(`/shopping/${list.id}/items/${item(list, 'onion').id}`).set('authorization', me).send({ checked: true }).expect(200)).body;
    list = (await request(app).delete(`/shopping/${list.id}/items/${item(list, 'lime').id}`).set('authorization', me).expect(200)).body;
    list = (await request(app).post(`/shopping/${list.id}/items`).set('authorization', me).send({ text: '2 l milk' }).expect(201)).body;
    expect(item(list, 'milk')).toMatchObject({ quantity: 2, unit: 'l', custom: true });

    // re-portion Tom Yum: amounts change, the tick and the removal stick
    list = (await request(app).patch(`/shopping/${list.id}/recipes/${tomYum}`).set('authorization', me).send({ servings: 2 }).expect(200)).body;
    expect(item(list, 'prawn')).toMatchObject({ quantity: 200 });
    expect(item(list, 'onion')).toMatchObject({ quantity: 3, checked: true });
    expect(item(list, 'lime')).toMatchObject({ removed: true });
    // adding the same recipe again adds servings
    list = (await request(app).post(`/shopping/${list.id}/recipes`).set('authorization', me).send({ recipeId: tomYum, servings: 2 }).expect(200)).body;
    expect(list.recipes[0].servings).toBe(4);

    // remove a recipe: its own items go, shared ones shrink, custom stays
    list = (await request(app).delete(`/shopping/${list.id}/recipes/${goulash}`).set('authorization', me).expect(200)).body;
    expect(item(list, 'beef')).toBeUndefined();
    expect(item(list, 'onion')).toMatchObject({ quantity: 2, recipes: ['Tom Yum'] });
    expect(item(list, 'milk')).toBeDefined();
    await request(app).delete(`/shopping/${list.id}/items/${item(list, 'milk').id}`).set('authorization', me).expect(200);
    expect(await prisma.shoppingItem.count({ where: { listId: list.id, custom: true } })).toBe(0);

    // done / reopen / delete
    expect((await request(app).patch(`/shopping/${list.id}`).set('authorization', me).send({ status: 'done' }).expect(200)).body).toMatchObject({ status: 'done' });
    await request(app).patch(`/shopping/${list.id}`).set('authorization', me).send({ status: 'weird' }).expect(400);
    await request(app).delete(`/shopping/${list.id}`).set('authorization', me).expect(200);
    expect(await prisma.shoppingItem.count()).toBe(0);
  });

  it('household lists are shared between kitchen-ai accounts only', async () => {
    const mine = (await request(app).post('/shopping').set('authorization', me).send({}).expect(201)).body;
    const cooks = (await request(app).post('/shopping').set('authorization', cook).send({ name: 'Mine' }).expect(201)).body;
    expect((await request(app).get('/shopping').set('authorization', wife)).body.lists.map((l: { id: string }) => l.id)).toEqual([mine.id]);
    await request(app).get(`/shopping/${mine.id}`).set('authorization', wife).expect(200);
    await request(app).get(`/shopping/${mine.id}`).set('authorization', cook).expect(404);
    await request(app).delete(`/shopping/${cooks.id}`).set('authorization', me).expect(404);
    expect((await request(app).get('/shopping').set('authorization', cook)).body.lists.map((l: { id: string }) => l.id)).toEqual([cooks.id]);
  });

  it('Telegram: link the account through the bot, then send a list to that chat only', async () => {
    const list = (await request(app).post('/shopping').set('authorization', me).send({ name: 'Tom Yum night', recipeId: tomYum, servings: 4 }).expect(201)).body;
    const need = await request(app).post(`/shopping/${list.id}/telegram`).set('authorization', me).expect(409);
    expect(need.body.needLink).toBe(true);
    const link = (await request(app).get('/shopping/telegram').set('authorization', me).expect(200)).body;
    expect(link).toMatchObject({ linked: false, link: `https://t.me/homehold_test_bot?start=link-${link.code}` });

    await mod.handleUpdate({ update_id: 1, message: { chat: { id: 777, username: 'me' }, text: '/start link-nope' } });
    expect(tgApi.calls.at(-1)!.body.text).toMatch(/not valid/);
    await mod.handleUpdate({ update_id: 2, message: { chat: { id: 777, username: 'me' }, text: `/start link-${link.code}` } });
    expect(tgApi.calls.at(-1)!.body.text).toMatch(/Linked to me/);
    expect(await prisma.telegramSubscriber.count()).toBe(0); // linking is not subscribing to the daily menu
    expect((await request(app).get('/shopping/telegram').set('authorization', me)).body).toEqual({ linked: true });

    tgApi.calls.length = 0;
    await request(app).post(`/shopping/${list.id}/telegram`).set('authorization', me).expect(200);
    const sent = tgApi.calls.filter((c) => c.method === 'sendMessage');
    expect(sent).toHaveLength(1);
    expect(sent[0].body.chat_id).toBe('777');
    expect(sent[0].body.text).toContain('<b>Tom Yum night</b>');
    expect(sent[0].body.text).toContain('400 g Prawns');
    expect(sent[0].body.text).toContain(`view=shopping&amp;id=${list.id}`);
    // the wife hasn't linked a chat: her send asks her to link, it never goes to mine
    await request(app).post(`/shopping/${list.id}/telegram`).set('authorization', wife).expect(409);
  });
});
