import request from 'supertest';
import { beforeEach, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { ensureDailyPicks } from '../../src/apps/recipe/daily.service';
import { buildCatalogLines, describeDisliked } from '../../src/apps/recipe/ai/suggest';
import { scoringContext } from '../../src/apps/recipe/taste.service';
import { describeDb, makeRecipe, makeUser, resetData } from '../helpers/db';

const app = createApp();
const ing = (...names: string[]) => names.map((name) => ({ name, quantity: null, unit: null, note: null }));
const levels = ['easy', 'medium', 'hard'] as const;

describeDb('"Not for us" recipes', () => {
  let cook: string, other: string;

  beforeEach(async () => {
    await resetData();
    cook = (await makeUser('cook', { permissions: ['recipes'] })).token;
    other = (await makeUser('other', { permissions: ['recipes'] })).token;
  });

  it('marks, shows, lists and unmarks; drops the favourite', async () => {
    const r = await makeRecipe({ title: 'Milk Soup with Drop Noodles', ingredients: ing('whole milk', 'sugar', 'eggs', 'flour') });
    await request(app).post(`/recipe/${r.id}/favorite`).set('authorization', cook).expect(200);
    await request(app).post(`/recipe/${r.id}/dislike`).set('authorization', cook).send({ reason: 'sweet milk with noodles, no' }).expect(200);

    const detail = (await request(app).get(`/recipe/${r.id}`).set('authorization', cook)).body;
    expect(detail).toMatchObject({ disliked: true, dislikeReason: 'sweet milk with noodles, no', favorite: false });
    expect((await request(app).get(`/recipe/${r.id}`).set('authorization', other)).body.disliked).toBe(false);

    const list = (await request(app).get('/recipe/dislikes').set('authorization', other)).body;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: r.id, reason: 'sweet milk with noodles, no', by: 'cook' });

    await request(app).post(`/recipe/${r.id}/dislike`).set('authorization', cook).send({ reason: 5 }).expect(400);
    await request(app).post('/recipe/00000000-0000-0000-0000-000000000000/dislike').set('authorization', cook).expect(404);
    await request(app).post(`/recipe/${r.id}/dislike`).expect(401);

    await request(app).delete(`/recipe/${r.id}/dislike`).set('authorization', cook).expect(200);
    expect((await request(app).get('/recipe/dislikes').set('authorization', cook)).body).toHaveLength(0);
  });

  it('keeps the bad dish and its twins out of the daily menu, the AI catalog and "Our taste" top', async () => {
    const bad = await makeRecipe({ title: 'Milk Soup with Drop Noodles', cuisine: 'Polish', difficulty: 'easy', ingredients: ing('whole milk', 'sugar', 'eggs', 'flour') });
    for (let i = 0; i < 4; i++) {
      for (const d of levels) {
        await makeRecipe({ title: `Sweet Noodle Pudding ${d} ${i}`, cuisine: 'Polish', difficulty: d, ingredients: ing('egg noodles', 'milk', 'sugar') });
        await makeRecipe({ title: `Pierogi ${d} ${i}`, cuisine: 'Polish', difficulty: d, ingredients: ing('potatoes', 'onion', 'flour') });
      }
    }
    await request(app).post(`/recipe/${bad.id}/dislike`).set('authorization', cook).send({ reason: 'no sweet milk soups' }).expect(200);

    const picks = await ensureDailyPicks('2027-02-01');
    expect(picks.length).toBeGreaterThan(0);
    expect(picks.some((p) => p.title.startsWith('Sweet Noodle') || p.id === bad.id)).toBe(false);

    const ctx = await scoringContext();
    const lines = await buildCatalogLines((r) => ctx.likeBad(r) >= 0.8);
    expect(lines.some((l) => l.includes('Sweet Noodle') || l.includes('Milk Soup'))).toBe(false);
    expect(lines.some((l) => l.includes('Pierogi'))).toBe(true);
    expect(describeDisliked(ctx.disliked)).toContain('Milk Soup with Drop Noodles (sweet, with milk/cream, on pasta');
    expect(describeDisliked(ctx.disliked)).toContain('"no sweet milk soups"');

    const top = (await request(app).get('/recipe?sort=taste&pageSize=5').set('authorization', other)).body.items;
    expect(top.every((r: { title: string }) => r.title.startsWith('Pierogi'))).toBe(true);
  });
});
