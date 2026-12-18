import http from 'http';
import { AddressInfo } from 'net';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import prisma from '../../src/library/prisma';
import { classifySitemap, parseRobots, suggestId } from '../../src/apps/recipe/sources/discover';
import { describeDb, makeUser, resetData } from '../helpers/db';

const app = createApp();
const recipePage = (name: string, cuisine = 'Ukrainian') => `<html><head><script type="application/ld+json">${JSON.stringify({
  '@type': 'Recipe', name, recipeCuisine: cuisine, recipeIngredient: ['200 g flour', '2 eggs'], recipeInstructions: ['Mix.', 'Bake.'],
})}</script></head><body>${name}</body></html>`;

describeDb('Kitchen "Sites" page', () => {
  let site: http.Server, base = '';
  let ai = '', cook = '';
  const hits: string[] = [];

  beforeAll(async () => {
    process.env.CHAT_ALLOW_PRIVATE_URLS = '1';
    process.env.SITES_INTERVAL_MS = '1';
    site = http.createServer((req, res) => {
      const url = req.url ?? '/';
      hits.push(url);
      const xml = (body: string) => { res.writeHead(200, { 'content-type': 'application/xml' }); res.end(body); };
      if (url === '/robots.txt') { res.writeHead(200); return res.end(`User-agent: *\nDisallow: /wp-admin/\n\nUser-agent: ClaudeBot\nDisallow: /\n\nSitemap: ${base}/sitemap_index.xml\n`); }
      if (url === '/sitemap_index.xml') return xml(`<sitemapindex>${['post-sitemap.xml', 'page-sitemap.xml', 'category-sitemap.xml', 'web-story-sitemap.xml'].map((n) => `<sitemap><loc>${base}/${n}</loc></sitemap>`).join('')}</sitemapindex>`);
      if (url === '/post-sitemap.xml') return xml(`<urlset>${['', 'borscht', 'varenyky', 'syrniki', 'about-us', 'category/soups/'].map((p) => `<url><loc>${base}/${p}</loc></url>`).join('')}</urlset>`);
      if (url === '/page-sitemap.xml') return xml(`<urlset><url><loc>${base}/contact</loc></url></urlset>`);
      const pages: Record<string, string> = { '/borscht': recipePage('Borscht'), '/varenyky': recipePage('Varenyky'), '/syrniki': recipePage('Syrniki') };
      if (pages[url]) { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(pages[url]); }
      res.writeHead(404); res.end('nope');
    });
    await new Promise<void>((r) => site.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    delete process.env.CHAT_ALLOW_PRIVATE_URLS;
    delete process.env.SITES_INTERVAL_MS;
    await new Promise((r) => site.close(r));
  });
  beforeEach(async () => {
    await resetData();
    hits.length = 0;
    ai = (await makeUser('wife', { permissions: ['recipes', 'kitchen-ai'] })).token;
    cook = (await makeUser('cook', { permissions: ['recipes'] })).token;
  });

  it('pure helpers: sitemap names, robots, ids', () => {
    expect(classifySitemap('https://x.com/post-sitemap.xml')).toBe('maybe');
    expect(classifySitemap('https://x.com/post-sitemap2.xml')).toBe('maybe');
    expect(classifySitemap('https://x.com/recipe-sitemap.xml')).toBe('recipes');
    expect(classifySitemap('https://x.com/wprm_recipe-sitemap.xml')).toBe('other');
    for (const n of ['page', 'category', 'web-story', 'oitk_cuisine', 'oitk_season', 'author', 'post_tag']) expect(classifySitemap(`https://x.com/${n}-sitemap.xml`)).toBe('other');
    expect(parseRobots('User-agent: anthropic-ai\nUser-agent: Claude-Web\nDisallow: /\nSitemap: https://a/s.xml')).toEqual({ sitemaps: ['https://a/s.xml'], blocksAiAgents: ['anthropic-ai', 'Claude-Web'] });
    expect(suggestId('www.olgainthekitchen.com', new Set())).toBe('olgainthekitchen');
    expect(suggestId('recipes.co.uk', new Set(['recipes']))).toBe('recipes-2');
  });

  it('only kitchen-ai holders get in', async () => {
    await request(app).get('/recipe-sites').set('authorization', cook).expect(403);
    await request(app).post('/recipe-sites/discover').set('authorization', cook).send({ url: base }).expect(403);
    await request(app).get('/recipe-sites').expect(401);
    const list = (await request(app).get('/recipe-sites').set('authorization', ai).expect(200)).body;
    expect(list.sites.some((s: { id: string; builtIn: boolean }) => s.id === 'polonist' && s.builtIn)).toBe(true);
  });

  it('discovers sitemaps, recommends the recipe posts, then imports with progress', async () => {
    const found = (await request(app).post('/recipe-sites/discover').set('authorization', ai).send({ url: base }).expect(200)).body;
    expect(found).toMatchObject({ foundVia: 'robots', suggestedId: expect.any(String), existing: null });
    expect(found.robots.blocksAiAgents).toEqual(['ClaudeBot']);
    const post = found.sitemaps.find((s: { url: string }) => s.url.endsWith('/post-sitemap.xml'));
    expect(post).toMatchObject({ recommended: true, pages: 3, recipes: 3, sampled: 3 }); // home, about-us, category/ dropped
    expect(found.sitemaps[0].url).toBe(post.url); // recommended first
    for (const other of found.sitemaps.filter((s: { url: string }) => s !== post && s.url !== post.url)) expect(other).toMatchObject({ kind: 'other', recommended: false });

    await request(app).post('/recipe-sites').set('authorization', ai).send({ id: 'polonist', sitemaps: [post.url] }).expect(409);
    await request(app).post('/recipe-sites').set('authorization', ai).send({ id: 'Bad Id!', sitemaps: [post.url] }).expect(400);
    await request(app).post('/recipe-sites').set('authorization', ai).send({ id: 'testkitchen', sitemaps: [] }).expect(400);
    const created = (await request(app).post('/recipe-sites').set('authorization', ai)
      .send({ id: 'testkitchen', name: 'Test kitchen', homepage: found.homepage, sitemaps: [post.url], scope: 'slavic', defaultCuisine: 'Ukrainian', start: true }).expect(201)).body;
    expect(created.run.status).toBe('running');
    await request(app).post('/recipe-sites/testkitchen/run').set('authorization', ai).expect(409); // one at a time

    let row = await prisma.crawlSite.findUniqueOrThrow({ where: { id: 'testkitchen' } });
    for (let i = 0; i < 100 && row.runStatus === 'running'; i++) {
      await new Promise((r) => setTimeout(r, 50));
      row = await prisma.crawlSite.findUniqueOrThrow({ where: { id: 'testkitchen' } });
    }
    expect(row.runStatus).toBe('done');
    expect(row.runReport).toMatchObject({ urls: 3, imported: 3, todo: 3 });
    const titles = (await prisma.recipe.findMany({ where: { source: 'web' }, orderBy: { title: 'asc' } })).map((r) => r.title);
    expect(titles).toEqual(['Borscht', 'Syrniki', 'Varenyky']);

    // listed with its count + filter key; the facet shows the host; re-run fetches nothing new
    const list = (await request(app).get('/recipe-sites').set('authorization', ai)).body.sites;
    expect(list[0]).toMatchObject({ id: 'testkitchen', recipes: 3, filterKey: 'web:127.0.0.1', builtIn: false });
    hits.length = 0;
    await request(app).post('/recipe-sites/testkitchen/run').set('authorization', ai).expect(202);
    for (let i = 0; i < 100 && (await prisma.crawlSite.findUniqueOrThrow({ where: { id: 'testkitchen' } })).runStatus === 'running'; i++) await new Promise((r) => setTimeout(r, 50));
    expect(hits.filter((h) => !h.endsWith('.xml'))).toEqual([]);

    await request(app).patch('/recipe-sites/testkitchen').set('authorization', ai).send({ scope: 'weird' }).expect(400);
    expect((await request(app).patch('/recipe-sites/testkitchen').set('authorization', ai).send({ name: 'Renamed' }).expect(200)).body.name).toBe('Renamed');
    await request(app).delete('/recipe-sites/testkitchen').set('authorization', ai).expect(200);
    expect(await prisma.recipe.count({ where: { source: 'web' } })).toBe(3); // recipes stay
  });

  it('unknown or broken sites give a clear answer', async () => {
    const found = (await request(app).post('/recipe-sites/discover').set('authorization', ai).send({ url: `${base}/some/page` }).expect(200)).body;
    expect(found.homepage).toBe(`${base}/`);
    await request(app).post('/recipe-sites/discover').set('authorization', ai).send({ url: '' }).expect(400);
    await request(app).post('/recipe-sites/discover').set('authorization', ai).send({ url: 'ftp://x' }).expect(400);
  });

  it('starred sources and saved filters belong to the account', async () => {
    expect((await request(app).get('/recipe/prefs').set('authorization', cook).expect(200)).body).toEqual({ pinnedSites: [], savedFilters: [] });
    await request(app).put('/recipe/prefs/pins').set('authorization', cook).send({ sites: ['web:polonist.com', 'mealdb', 'mealdb'] }).expect(200);
    await request(app).put('/recipe/prefs/pins').set('authorization', cook).send({ sites: 'x' }).expect(400);
    const saved = (await request(app).post('/recipe/saved-filters').set('authorization', cook).send({ name: 'Quick Polish', query: '?site=web%3Apolonist.com&maxMinutes=30' }).expect(201)).body;
    expect(saved).toMatchObject({ name: 'Quick Polish', query: 'site=web%3Apolonist.com&maxMinutes=30' });
    await request(app).post('/recipe/saved-filters').set('authorization', cook).send({ name: '', query: '' }).expect(400);
    expect((await request(app).get('/recipe/prefs').set('authorization', cook)).body).toEqual({ pinnedSites: ['web:polonist.com', 'mealdb'], savedFilters: [saved] });
    // someone else sees nothing and can't delete it
    expect((await request(app).get('/recipe/prefs').set('authorization', ai)).body.savedFilters).toEqual([]);
    await request(app).delete(`/recipe/saved-filters/${saved.id}`).set('authorization', ai).expect(404);
    await request(app).delete(`/recipe/saved-filters/${saved.id}`).set('authorization', cook).expect(200);
  });
});
