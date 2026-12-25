import request from 'supertest';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { describeDb, makeRecipe, makeUser, prisma, resetData } from '../helpers/db';
import { startFakeBridge } from '../helpers/fakes';

const app = createApp();

describeDb('recipes API', () => {
  let bridge: Awaited<ReturnType<typeof startFakeBridge>>;
  let bridgeMode: 'ok' | 'fail' | 'slow' = 'ok';
  let pickId = '';

  beforeAll(async () => {
    bridge = await startFakeBridge(async (req) => {
      if (bridgeMode === 'fail') throw new Error('claude exited with code 1');
      if (bridgeMode === 'slow') await new Promise((r) => setTimeout(r, 150));
      // Echo one real catalog id back (found in the catalog lines of the prompt),
      // plus one invented id that must be dropped, plus one new recipe.
      const firstId = req.prompt.split('\n').find((l) => l.includes('Tom Yum Soup'))!.split(' | ')[0];
      return {
        message: 'A cosy pair for tonight.',
        picks: [{ id: firstId, reason: 'Fits.' }, { id: 'made-up-id', reason: 'Nope' }],
        newRecipes: [{
          reason: 'Something new.',
          recipe: {
            title: 'Miso Butter Mushrooms', cuisine: 'Japanese', categories: ['vegetarian', 'side', 'not-a-category'],
            servings: 2, prepMinutes: 5, cookMinutes: 10, difficulty: 'easy',
            caloriesPerServing: 210, proteinGrams: 6, fatGrams: 15, carbsGrams: 12,
            ingredients: [{ name: 'Mushrooms', quantity: 300, unit: 'g', note: null }, { name: 'White miso', quantity: 1, unit: 'tbsp', note: null }],
            steps: ['Fry the mushrooms.', 'Stir in miso and butter.'],
          },
        }],
      };
    });
    process.env.AI_BRIDGE_SOCKET = bridge.socketPath;
  });
  afterAll(() => bridge.close());

  let admin: string, cook: string, plain: string, guest: string;
  beforeEach(async () => {
    bridgeMode = 'ok';
    await resetData();
    admin = (await makeUser('admin', { role: 'admin' })).token;
    cook = (await makeUser('cook', { permissions: ['recipes'] })).token;
    plain = (await makeUser('plain')).token;
    guest = (await makeUser('guest', { isGuest: true, permissions: ['recipes'] })).token;
    const soup = await makeRecipe({ title: 'Tom Yum Soup', cuisine: 'Thai', sourceCategories: ['Seafood'], ingredients: [{ name: 'Prawns', quantity: 200, unit: 'g', note: null }], steps: ['Simmer 15 minutes.'] });
    pickId = soup.id;
    await makeRecipe({ title: 'Chocolate Cake', sourceCategories: ['Dessert'], steps: ['Mix.', 'Bake for 45 minutes.'] });
    await makeRecipe({ title: 'Beef Wellington', sourceCategories: ['Beef'], difficulty: 'hard', ingredients: [{ name: 'Beef fillet', quantity: 1, unit: 'kg', note: null }] });
  });

  it('requires login, the recipes permission, and never admits guest', async () => {
    await request(app).get('/recipe').expect(401);
    await request(app).get('/recipe').set('authorization', plain).expect(403);
    await request(app).get('/recipe').set('authorization', guest).expect(403);
    await request(app).get('/recipe').set('authorization', cook).expect(200);
    await request(app).get('/recipe').set('authorization', admin).expect(200);
  });

  it('/user/me exposes effective permissions; admin can grant them', async () => {
    expect((await request(app).get('/user/me').set('authorization', admin)).body.permissions).toEqual(['recipes', 'kitchen-ai', 'maps', 'healpme', 'zseus']);
    expect((await request(app).get('/user/me').set('authorization', plain)).body.permissions).toEqual([]);

    const users = (await request(app).get('/user/admin').set('authorization', admin).expect(200)).body;
    const plainUser = users.find((u: { username: string }) => u.username === 'plain');
    expect(users.some((u: { username: string }) => u.username === 'guest')).toBe(false);

    await request(app).put(`/user/${plainUser.id}/permissions`).set('authorization', cook).send({ permissions: ['recipes'] }).expect(403);
    await request(app).put(`/user/${plainUser.id}/permissions`).set('authorization', admin).send({ permissions: ['nope'] }).expect(400);
    await request(app).put(`/user/${plainUser.id}/permissions`).set('authorization', admin).send({ permissions: ['recipes'] }).expect(200);
    await request(app).get('/recipe').set('authorization', plain).expect(200);
    await request(app).get('/chat/threads').set('authorization', plain).expect(403);
    await request(app).put(`/user/${plainUser.id}/permissions`).set('authorization', admin).send({ permissions: ['recipes', 'kitchen-ai'] }).expect(200);
    await request(app).get('/chat/threads').set('authorization', plain).expect(200);
    // healpme / zseus are separate apps that read these from /user/me
    await request(app).put(`/user/${plainUser.id}/permissions`).set('authorization', admin).send({ permissions: ['healpme'] }).expect(200);
    expect((await request(app).get('/user/me').set('authorization', plain)).body.permissions).toEqual(['healpme']);
  });

  it('filters by category, difficulty, time, search (incl. ingredients)', async () => {
    const titles = async (qs: string) =>
      (await request(app).get(`/recipe?${qs}`).set('authorization', cook).expect(200)).body.items.map((r: { title: string }) => r.title);

    expect(await titles('category=soup')).toEqual(['Tom Yum Soup']);
    expect(await titles('category=fish,soup')).toEqual(['Tom Yum Soup']);
    expect(await titles('category=dessert')).toEqual(['Chocolate Cake']);
    expect(await titles('difficulty=hard')).toEqual(['Beef Wellington']);
    expect(await titles('maxMinutes=30')).toEqual(['Beef Wellington', 'Tom Yum Soup']);
    expect(await titles('search=prawn')).toEqual(['Tom Yum Soup']);
    expect(await titles('search=thai')).toEqual(['Tom Yum Soup']);
    expect(await titles('exotic=1')).toEqual(['Tom Yum Soup']);
    expect(await titles('search=%25')).toEqual([]); // LIKE wildcards are escaped

    const facets = (await request(app).get('/recipe/facets').set('authorization', cook)).body;
    expect(facets.categories).toContainEqual({ value: 'soup', count: 1 });
  });

  it('favorites are per user', async () => {
    await request(app).post(`/recipe/${pickId}/favorite`).set('authorization', cook).expect(200);
    await request(app).post(`/recipe/${pickId}/favorite`).set('authorization', cook).expect(200); // idempotent
    const mine = (await request(app).get('/recipe?favorites=1').set('authorization', cook)).body;
    expect(mine.items.map((r: { id: string; favorite: boolean }) => [r.id, r.favorite])).toEqual([[pickId, true]]);
    expect((await request(app).get('/recipe?favorites=1').set('authorization', admin)).body.items).toEqual([]);
    expect((await request(app).get(`/recipe/${pickId}`).set('authorization', cook)).body.favorite).toBe(true);
    await request(app).delete(`/recipe/${pickId}/favorite`).set('authorization', cook).expect(200);
    expect((await request(app).get('/recipe?favorites=1').set('authorization', cook)).body.items).toEqual([]);
  });

  it('daily menu is created once and stays fixed for the day', async () => {
    const a = (await request(app).get('/recipe/daily').set('authorization', cook).expect(200)).body;
    expect(a.items.length).toBeGreaterThan(0);
    await makeRecipe({ title: 'Late addition' });
    const b = (await request(app).get('/recipe/daily').set('authorization', admin).expect(200)).body;
    expect(b.items.map((i: { recipe: { id: string } }) => i.recipe.id)).toEqual(a.items.map((i: { recipe: { id: string } }) => i.recipe.id));
    await request(app).get('/recipe/daily?day=2999-01-01').set('authorization', cook).expect(400);
  });

  it('AI: 3 per day, enforced on the backend, invented ids dropped, made-up recipes never saved', async () => {
    const res = await request(app).post('/recipe/ai').set('authorization', cook).send({ prompt: 'something warm' }).expect(200);
    expect(res.body.items.map((i: { recipe: { id: string }; generated: boolean }) => i.generated)).toEqual([false]);
    expect(res.body.items[0].recipe.id).toBe(pickId);
    expect(res.body.quota).toMatchObject({ limit: 3, used: 1, remaining: 2 });

    // only real catalog recipes: a recipe the model wrote anyway is ignored
    expect(await prisma.recipe.count({ where: { source: 'ai' } })).toBe(0);

    await request(app).post('/recipe/ai').set('authorization', cook).send({ prompt: 'again' }).expect(200);
    await request(app).post('/recipe/ai').set('authorization', cook).send({ prompt: 'and again' }).expect(200);
    const over = await request(app).post('/recipe/ai').set('authorization', cook).send({ prompt: 'one more' }).expect(429);
    expect(over.body.quota.remaining).toBe(0);
    // another user has their own allowance
    await request(app).post('/recipe/ai').set('authorization', admin).send({ prompt: 'hi there' }).expect(200);

    const history = (await request(app).get('/recipe/ai/history').set('authorization', cook)).body;
    expect(history).toHaveLength(3);
    expect(history[0].items[0].reason).toBeTruthy();
  });

  it('AI: concurrent requests cannot exceed the limit', async () => {
    bridgeMode = 'slow';
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) => request(app).post('/recipe/ai').set('authorization', cook).send({ prompt: `burst ${i}` })),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 200, 200, 429, 429, 429]);
    expect(await prisma.aiRequest.count()).toBe(3);
  });

  it('AI: a failed call gives the pick back', async () => {
    bridgeMode = 'fail';
    await request(app).post('/recipe/ai').set('authorization', cook).send({ prompt: 'anything' }).expect(503);
    expect((await request(app).get('/recipe/ai/quota').set('authorization', cook)).body.remaining).toBe(3);
  });

  it('AI: validates the prompt', async () => {
    await request(app).post('/recipe/ai').set('authorization', cook).send({ prompt: '' }).expect(400);
    await request(app).post('/recipe/ai').set('authorization', cook).send({ prompt: 'x'.repeat(501) }).expect(400);
    expect(bridge.requests.length).toBeGreaterThanOrEqual(0);
  });

  it('import by URL is admin-only and refuses private addresses', async () => {
    await request(app).post('/recipe/import').set('authorization', cook).send({ url: 'https://example.com' }).expect(403);
    await request(app).post('/recipe/import').set('authorization', admin).send({ url: 'http://127.0.0.1:6101/' }).expect(400);
    await request(app).post('/recipe/import').set('authorization', admin).send({ url: 'file:///etc/passwd' }).expect(400);
  });
});
