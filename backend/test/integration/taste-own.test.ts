import fs from 'fs';
import request from 'supertest';
import { beforeEach, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { ensureDailyPicks } from '../../src/apps/recipe/daily.service';
import { describeDb, makeRecipe, makeUser, prisma, resetData } from '../helpers/db';

const app = createApp();
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);

describeDb('taste profile + our own recipes', () => {
  let cook: string, other: string, admin: string;

  beforeEach(async () => {
    await resetData();
    cook = (await makeUser('cook', { permissions: ['recipes'] })).token;
    other = (await makeUser('other', { permissions: ['recipes'] })).token;
    admin = (await makeUser('admin', { role: 'admin' })).token;
  });

  it('GET /taste returns the Slavic-loving default; PUT saves sanitized', async () => {
    const res = await request(app).get('/recipe/taste').set('authorization', cook).expect(200);
    expect(res.body.profile.cuisineWeights).toEqual({ 'group:slavic': 2 });
    expect(res.body.groups.map((g: { id: string }) => g.id)).toContain('slavic');

    await request(app).put('/recipe/taste').set('authorization', other)
      .send({ cuisineWeights: { 'group:slavic': 2, Thai: -3 }, avoidIngredients: ['Coriander'], notes: 'Hearty food' }).expect(200);
    const after = (await request(app).get('/recipe/taste').set('authorization', cook)).body.profile;
    expect(after).toMatchObject({ cuisineWeights: { 'group:slavic': 2, Thai: -3 }, avoidIngredients: ['coriander'], notes: 'Hearty food' });
    await request(app).get('/recipe/taste').expect(401);
  });

  it('daily menu leaves out never-cuisines and avoided ingredients, and prefers loved ones', async () => {
    await request(app).put('/recipe/taste').set('authorization', cook)
      .send({ cuisineWeights: { 'group:slavic': 2, Thai: -3 }, avoidIngredients: ['coriander'] });
    for (let i = 0; i < 6; i++) {
      await makeRecipe({ title: `Thai ${i}`, cuisine: 'Thai', difficulty: (['easy', 'medium', 'hard'] as const)[i % 3] });
      await makeRecipe({ title: `Cilantro ${i}`, cuisine: 'Mexican', difficulty: (['easy', 'medium', 'hard'] as const)[i % 3], ingredients: [{ name: 'Coriander', quantity: 1, unit: null, note: null }] });
      await makeRecipe({ title: `Ukrainian ${i}`, cuisine: 'Ukrainian', difficulty: (['easy', 'medium', 'hard'] as const)[i % 3] });
      await makeRecipe({ title: `British ${i}`, cuisine: 'British', difficulty: (['easy', 'medium', 'hard'] as const)[i % 3] });
    }
    const items = await ensureDailyPicks('2027-01-01');
    expect(items.some((i) => i.title.startsWith('Thai') || i.title.startsWith('Cilantro'))).toBe(false);
    expect(items.filter((i) => i.title.startsWith('Ukrainian')).length).toBeGreaterThanOrEqual(2);
  });

  it('upload accepts real images only', async () => {
    const ok = await request(app).post('/recipe/upload').set('authorization', cook).set('content-type', 'image/jpeg').send(JPEG).expect(201);
    expect(ok.body.url).toMatch(/^\/api\/uploads\/[0-9a-f-]{36}\.jpg$/);
    const file = ok.body.url.replace('/api/uploads/', '');
    expect(fs.existsSync(`${process.env.UPLOAD_DIR}/${file}`)).toBe(true);
    await request(app).get(`/uploads/${file}`).expect(200).expect('content-type', /image\/jpeg/);

    await request(app).post('/recipe/upload').set('authorization', cook).set('content-type', 'image/jpeg').send(Buffer.from('<script>alert(1)</script>')).expect(415);
    await request(app).post('/recipe/upload').set('content-type', 'image/jpeg').send(JPEG).expect(401);
  });

  it('own recipes: create, view, edit by author/admin only, delete removes photos', async () => {
    const photo = (await request(app).post('/recipe/upload').set('authorization', cook).set('content-type', 'image/jpeg').send(JPEG)).body.url;
    await request(app).post('/recipe/own').set('authorization', cook).send({ title: 'x' }).expect(400);

    const created = await request(app).post('/recipe/own').set('authorization', cook).send({
      title: 'Grandma’s Borscht',
      cuisine: 'Ukrainian',
      categories: ['soup', 'bogus'],
      servings: 6,
      prepMinutes: 20,
      ingredients: '2 beetroots\n1/2 head cabbage\n3 potatoes\nFresh dill, to serve',
      steps: '1. Make the broth.\n2. Add beetroot.\n3. Finish with dill.',
      photos: [photo, '/api/uploads/not-a-real-file.jpg'],
    }).expect(201);
    const id = created.body.id;

    const detail = (await request(app).get(`/recipe/${id}`).set('authorization', other).expect(200)).body;
    expect(detail).toMatchObject({ source: 'own', title: 'Grandma’s Borscht', categories: ['soup'], servings: 6, prepMinutes: 20, cookMinutes: null, image: photo, photos: [photo], author: 'cook', canEdit: false });
    expect(detail.ingredients[1]).toMatchObject({ quantity: 0.5, name: 'head cabbage' });
    expect(detail.steps).toEqual(['Make the broth.', 'Add beetroot.', 'Finish with dill.']);
    expect((await request(app).get(`/recipe/${id}`).set('authorization', cook)).body.canEdit).toBe(true);

    await request(app).put(`/recipe/own/${id}`).set('authorization', other).send({ title: 'Hijack' }).expect(403);
    await request(app).put(`/recipe/own/${id}`).set('authorization', admin)
      .send({ title: 'Borscht', ingredients: 'beetroot', steps: 'Cook.', photos: [] }).expect(200);
    expect(fs.existsSync(`${process.env.UPLOAD_DIR}/${photo.replace('/api/uploads/', '')}`)).toBe(false); // dropped photo deleted

    const mine = (await request(app).get('/recipe?source=own').set('authorization', other)).body.items;
    expect(mine.map((r: { title: string }) => r.title)).toEqual(['Borscht']);

    await request(app).delete(`/recipe/own/${id}`).set('authorization', other).expect(403);
    await request(app).delete(`/recipe/own/${id}`).set('authorization', cook).expect(200);
    await request(app).get(`/recipe/${id}`).set('authorization', cook).expect(404);
  });

  it('our recipes steer "Our taste" sort and /similar, but never appear in the daily menu', async () => {
    await request(app).put('/recipe/taste').set('authorization', cook).send({ cuisineWeights: {} });
    const own = (await request(app).post('/recipe/own').set('authorization', cook).send({
      title: 'Our cabbage soup', cuisine: 'British', ingredients: 'cabbage\npotatoes\ncarrots\ndill', steps: 'Cook it all.',
    })).body.id;
    const shchi = await makeRecipe({ title: 'Shchi', cuisine: 'Russian', ingredients: ['Cabbage', 'Potato', 'Carrot', 'Dill'].map((name) => ({ name, quantity: 1, unit: null, note: null })) });
    await makeRecipe({ title: 'Aaa Tiramisu', cuisine: 'Italian', ingredients: [{ name: 'Mascarpone', quantity: 1, unit: null, note: null }] });

    const ranked = (await request(app).get('/recipe?sort=taste').set('authorization', cook)).body.items.map((r: { title: string }) => r.title);
    expect(ranked.indexOf('Shchi')).toBeLessThan(ranked.indexOf('Aaa Tiramisu'));

    const similar = (await request(app).get(`/recipe/${own}/similar`).set('authorization', cook).expect(200)).body;
    expect(similar[0].id).toBe(shchi.id);
    expect(similar.some((r: { title: string }) => r.title === 'Aaa Tiramisu')).toBe(false);

    const daily = await ensureDailyPicks('2027-02-01');
    expect(daily.some((i) => i.id === own)).toBe(false);
    await prisma.recipe.deleteMany({ where: { source: 'own' } });
  });
});
