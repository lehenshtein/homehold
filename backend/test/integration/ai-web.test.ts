import http from 'http';
import { AddressInfo } from 'net';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { describeDb, makeRecipe, makeUser, prisma, resetData } from '../helpers/db';
import { startFakeBridge } from '../helpers/fakes';

const app = createApp();
const page = (name: string, extra = {}) => `<html><head><script type="application/ld+json">${JSON.stringify({ '@type': 'Recipe', name, recipeIngredient: ['400 g prawns', '1 lime'], recipeInstructions: ['Simmer.'], ...extra })}</script></head></html>`;

describeDb('Ask AI: catalog first, then real recipes from the web (never invented)', () => {
  let bridge: Awaited<ReturnType<typeof startFakeBridge>>;
  let site: http.Server, base = '';
  let cook = '';
  const webCalls: string[] = [];

  beforeAll(async () => {
    process.env.CHAT_ALLOW_PRIVATE_URLS = '1';
    site = http.createServer((req, res) => {
      const pages: Record<string, string> = {
        '/tom-yum': page('Tom Yum Goong'),
        '/listicle': '<html><body>25 best soups</body></html>',
        '/ru': page('Том ям'),
      };
      if (pages[req.url ?? '']) { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(pages[req.url!]); }
      res.writeHead(404); res.end();
    });
    await new Promise<void>((r) => site.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
    bridge = await startFakeBridge((req) => {
      if (req.webSearch) {
        webCalls.push(req.prompt);
        return { results: ['/listicle', '/ru', '/tom-yum', '/missing'].map((p) => ({ url: `${base}${p}`, title: p, reason: 'Spicy and sour.' })) };
      }
      const soups = req.prompt.split('\n').filter((l) => l.includes('Hot Soup'));
      return { message: 'From the pantry.', searchWeb: req.prompt.includes('borscht'), picks: soups.map((l) => ({ id: l.split(' | ')[0], reason: 'Warm.' })) };
    });
    process.env.AI_BRIDGE_SOCKET = bridge.socketPath;
  });
  afterAll(async () => {
    delete process.env.CHAT_ALLOW_PRIVATE_URLS;
    await bridge.close();
    await new Promise((r) => site.close(r));
  });
  beforeEach(async () => {
    await resetData();
    webCalls.length = 0;
    cook = (await makeUser('cook', { permissions: ['recipes'] })).token;
    await makeRecipe({ title: 'Hot Soup' });
  });

  const waitWeb = async (id: string) => {
    for (let i = 0; i < 100; i++) {
      const a = (await request(app).get(`/recipe/ai/${id}`).set('authorization', cook).expect(200)).body;
      if (a.webStatus !== 'searching') return a;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error('web search never finished');
  };

  it('few catalog matches → searches the web, keeps only pages with a complete English recipe', async () => {
    const first = (await request(app).post('/recipe/ai').set('authorization', cook).send({ prompt: 'spicy prawn soup' }).expect(200)).body;
    expect(first.webStatus).toBe('searching');
    expect(first.items.map((i: { recipe: { title: string } }) => i.recipe.title)).toEqual(['Hot Soup']);
    const done = await waitWeb(first.id);
    expect(done.webStatus).toBe('done');
    expect(done.items.map((i: { recipe: { title: string } }) => i.recipe.title)).toEqual(['Tom Yum Goong', 'Hot Soup']);
    expect(done.items[0].reason).toMatch(/^Found online at 127\.0\.0\.1\. Spicy and sour\.$/);
    expect(done.webNote).toMatch(/Found 1 more recipe online/);
    const saved = await prisma.recipe.findFirstOrThrow({ where: { title: 'Tom Yum Goong' } });
    expect(saved).toMatchObject({ source: 'web', sourceUrl: `${base}/tom-yum` });
    expect(await prisma.recipe.count({ where: { source: 'ai' } })).toBe(0);
    expect(webCalls[0]).toContain('spicy prawn soup');

    // the same page found again later is reused as it is, not overwritten
    await prisma.recipe.update({ where: { id: saved.id }, data: { steps: ['Corrected step.'] } });
    const again = await waitWeb((await request(app).post('/recipe/ai').set('authorization', cook).send({ prompt: 'prawns again' }).expect(200)).body.id);
    expect(again.items.map((i: { recipe: { id: string } }) => i.recipe.id)).toContain(saved.id);
    expect((await prisma.recipe.findUniqueOrThrow({ where: { id: saved.id } })).steps).toEqual(['Corrected step.']);
  });

  it('enough catalog matches → no web search; other people cannot read your answers', async () => {
    for (const t of ['Hot Soup 2', 'Hot Soup 3']) await makeRecipe({ title: t });
    bridge.requests.length = 0;
    const res = await request(app).post('/recipe/ai').set('authorization', cook).send({ prompt: 'soup' }).expect(200);
    expect(res.body.items).toHaveLength(3);
    expect(res.body.webStatus).toBeNull();
    await new Promise((r) => setTimeout(r, 100));
    expect(webCalls).toEqual([]);
    // three near-substitutes but the dish itself is missing → still searches
    const missing = (await request(app).post('/recipe/ai').set('authorization', cook).send({ prompt: 'borscht' }).expect(200)).body;
    expect(missing.items).toHaveLength(3);
    expect(missing.webStatus).toBe('searching');
    await waitWeb(missing.id);
    const other = (await makeUser('other', { permissions: ['recipes'] })).token;
    await request(app).get(`/recipe/ai/${res.body.id}`).set('authorization', other).expect(404);
  });
});
