import request from 'supertest';
import { beforeEach, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { describeDb, makeRecipe, makeUser, resetData } from '../helpers/db';

const app = createApp();
const ing = (...names: string[]) => names.map((name) => ({ name, quantity: null, unit: null, note: null }));

describeDb('source-site filter + random page', () => {
  let cook: string;

  beforeEach(async () => {
    await resetData();
    cook = (await makeUser('cook', { permissions: ['recipes'] })).token;
    for (let i = 0; i < 3; i++) await makeRecipe({ title: `Meal ${i}` });
    await makeRecipe({ source: 'web', sourceId: 'https://www.polonist.com/a', sourceUrl: 'https://www.polonist.com/a/', title: 'Pierogi' });
    await makeRecipe({ source: 'web', sourceId: 'https://polonist.com/b', sourceUrl: 'https://polonist.com/b', title: 'Bigos' });
    await makeRecipe({ source: 'web', sourceId: 'https://olgainthekitchen.com/c', sourceUrl: 'https://www.olgainthekitchen.com/c', title: 'Syrniki' });
    await makeRecipe({ source: 'ai', sourceId: 'x', title: 'AI dish' });
  });

  it('facets list sites with counts (www folded, AI left out) and the list filters by them', async () => {
    const facets = (await request(app).get('/recipe/facets').set('authorization', cook).expect(200)).body;
    expect(facets.sites).toEqual([
      { value: 'mealdb', label: 'TheMealDB', count: 3 },
      { value: 'web:polonist.com', label: 'polonist.com', count: 2 },
      { value: 'web:olgainthekitchen.com', label: 'olgainthekitchen.com', count: 1 },
    ]);
    const titles = async (site: string) =>
      (await request(app).get(`/recipe?site=${encodeURIComponent(site)}&sort=title`).set('authorization', cook).expect(200)).body.items.map((r: { title: string }) => r.title);
    expect(await titles('web:polonist.com')).toEqual(['Bigos', 'Pierogi']);
    expect(await titles('mealdb')).toEqual(['Meal 0', 'Meal 1', 'Meal 2']);
    expect(await titles('web:nope.com')).toEqual([]);
  });

  it('random gives distinct catalog recipes, honours count/site, skips AI and not-for-us', async () => {
    const bad = await makeRecipe({ title: 'Milk Soup with Drop Noodles', ingredients: ing('milk', 'sugar', 'eggs') });
    await request(app).post(`/recipe/${bad.id}/dislike`).set('authorization', cook).send({}).expect(200);
    const all = (await request(app).get('/recipe/random').set('authorization', cook).expect(200)).body.items;
    const titles = all.map((r: { title: string }) => r.title);
    expect(new Set(titles).size).toBe(titles.length);
    expect(titles).not.toContain('AI dish');
    expect(titles).not.toContain('Milk Soup with Drop Noodles');
    expect(titles).toHaveLength(6);
    expect(all[0]).toHaveProperty('favorite');
    expect((await request(app).get('/recipe/random?count=2').set('authorization', cook)).body.items).toHaveLength(2);
    const olga = (await request(app).get('/recipe/random?site=web:olgainthekitchen.com').set('authorization', cook)).body.items;
    expect(olga.map((r: { title: string }) => r.title)).toEqual(['Syrniki']);
    await request(app).get('/recipe/random').expect(401);
  });
});
