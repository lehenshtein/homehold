import request from 'supertest';
import { beforeEach, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { describeDb, makeRecipe, resetData } from '../helpers/db';

const app = createApp();

describeDb('GET /og/recipes (link previews)', () => {
  beforeEach(resetData);

  it('is public and describes one recipe by id', async () => {
    const r = await makeRecipe({ title: 'Borscht', image: '/api/uploads/r-abc.jpg' });
    const res = await request(app).get(`/og/recipes?r=${r.id}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/html/);
    expect(res.text).toContain('content="Borscht · Homehold Kitchen"');
    expect(res.text).toContain('content="https://homehold.test/api/uploads/r-abc.jpg"');
    expect(res.text).toContain(`content="https://homehold.test/recipes?r=${r.id}"`);
  });

  it('falls back to the Kitchen card', async () => {
    for (const q of ['', '?r=nope', '?r=00000000-0000-0000-0000-000000000000']) {
      const res = await request(app).get(`/og/recipes${q}`);
      expect(res.status).toBe(200);
      expect(res.text).toContain('content="Homehold Kitchen"');
      expect(res.text).toContain('content="https://homehold.test/og-kitchen.jpg"');
    }
  });
});
