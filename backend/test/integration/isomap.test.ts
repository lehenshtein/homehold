import request from 'supertest';
import { beforeEach, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { describeDb, makeUser, resetData } from '../helpers/db';

const app = createApp();
const data = { w: 8, h: 8, cells: [{ x: 1, y: 1, z: 0, slot: 'floor', tile: 'home-parquet', rot: 0 }] };

describeDb('Iso maps', () => {
  let admin = '', mapper = '', plain = '';
  beforeEach(async () => {
    await resetData();
    admin = (await makeUser('boss', { role: 'admin' })).token;
    mapper = (await makeUser('mapper', { permissions: ['maps'] })).token;
    plain = (await makeUser('plain')).token;
  });

  it('CRUD for the owner, 404 for others, 403 without permission', async () => {
    await request(app).get('/isomap').set('authorization', plain).expect(403);
    const made = (await request(app).post('/isomap').set('authorization', admin).send({ name: '  Склад  ', data }).expect(201)).body;
    expect(made).toMatchObject({ name: 'Склад', data });
    const unnamed = (await request(app).post('/isomap').set('authorization', admin).send({ data }).expect(201)).body;
    expect(unnamed.name).toBe('Нова мапа');

    const list = (await request(app).get('/isomap').set('authorization', admin).expect(200)).body;
    expect(list.map((m: { id: string }) => m.id).sort()).toEqual([made.id, unnamed.id].sort());
    expect(list[0].data).toBeUndefined();

    const got = (await request(app).get(`/isomap/${made.id}`).set('authorization', admin).expect(200)).body;
    expect(got.data.cells).toHaveLength(1);

    const upd = (await request(app).put(`/isomap/${made.id}`).set('authorization', admin).send({ name: 'Цех', data: { ...data, cells: [] } }).expect(200)).body;
    expect(upd).toMatchObject({ name: 'Цех', data: { cells: [] } });

    const dup = (await request(app).post(`/isomap/${made.id}/duplicate`).set('authorization', admin).expect(201)).body;
    expect(dup.name).toBe('Цех (копія)');
    expect(dup.id).not.toBe(made.id);

    // another user with the permission can't see or touch it
    expect((await request(app).get('/isomap').set('authorization', mapper).expect(200)).body).toEqual([]);
    await request(app).get(`/isomap/${made.id}`).set('authorization', mapper).expect(404);
    await request(app).put(`/isomap/${made.id}`).set('authorization', mapper).send({ name: 'x' }).expect(404);
    await request(app).delete(`/isomap/${made.id}`).set('authorization', mapper).expect(404);
    await request(app).post(`/isomap/${made.id}/duplicate`).set('authorization', mapper).expect(404);

    await request(app).delete(`/isomap/${made.id}`).set('authorization', admin).expect(204);
    await request(app).get(`/isomap/${made.id}`).set('authorization', admin).expect(404);
  });

  it('rejects bad data and oversize maps', async () => {
    await request(app).post('/isomap').set('authorization', mapper).send({ data: 'x' }).expect(400);
    await request(app).post('/isomap').set('authorization', mapper).send({ data: { w: 1 } }).expect(400);
    const cells = (n: number) => Array.from({ length: n }, (_, i) => ({ x: i % 48, y: Math.floor(i / 48) % 48, z: 0, slot: 'floor', tile: 'home-parquet-long-name', rot: 0 }));
    // a large real map (5,000 tiles, ~370 KB) must save
    await request(app).post('/isomap').set('authorization', mapper).send({ data: { ...data, cells: cells(5000) } }).expect(201);
    const big = { ...data, cells: cells(45000) }; // ~3.4 MB
    await request(app).post('/isomap').set('authorization', mapper).send({ data: big }).expect(400);
    const m = (await request(app).post('/isomap').set('authorization', mapper).send({ data }).expect(201)).body;
    await request(app).put(`/isomap/${m.id}`).set('authorization', mapper).send({ data: big }).expect(400);
    await request(app).put(`/isomap/${m.id}`).set('authorization', mapper).send({ name: '   ' }).expect(400);
    await request(app).put(`/isomap/${m.id}`).set('authorization', mapper).send({ name: 'a'.repeat(81) }).expect(400);
    expect((await request(app).get(`/isomap/${m.id}`).set('authorization', mapper).expect(200)).body.data).toEqual(data);
  });
});
