import express, { Response } from 'express';
import { Prisma } from '@prisma/client';
import prisma from '../../library/prisma';
import { AuthRequest, requirePermission } from '../../middleware/Authentication';

// /isomap — Iso Maps editor storage (frontend /maps). Behind 'maps'.
// Each map is private to its owner; other users get 404, never 403,
// so ids don't leak.

const router = express.Router();
router.use(requirePermission('maps'));

// A full 48×48 map on several levels with walls is a few MB of JSON.
const MAX_BYTES = 3 * 1024 * 1024;
const MAX_MAPS = 200;
const DEFAULT_NAME = 'Нова мапа';

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

function parseName(v: unknown, fallback: string | null): Parsed<string> {
  if (v === undefined || v === null) return fallback === null ? { ok: false, error: 'name required' } : { ok: true, value: fallback };
  if (typeof v !== 'string') return { ok: false, error: 'name must be a string' };
  const name = v.trim();
  if (!name || name.length > 80) return { ok: false, error: 'name must be 1-80 characters' };
  return { ok: true, value: name };
}

function parseData(v: unknown): Parsed<Prisma.InputJsonObject> {
  if (!v || typeof v !== 'object' || Array.isArray(v) || !Array.isArray((v as { cells?: unknown }).cells)) {
    return { ok: false, error: 'data must be an object with a cells array' };
  }
  if (Buffer.byteLength(JSON.stringify(v)) > MAX_BYTES) return { ok: false, error: 'Map is too big (3 MB max)' };
  return { ok: true, value: v as Prisma.InputJsonObject };
}

const shape = (m: { id: string; name: string; data: unknown; updatedAt: Date }) => ({ id: m.id, name: m.name, data: m.data, updatedAt: m.updatedAt });

function own(req: AuthRequest, id: string) {
  return prisma.isoMap.findFirst({ where: { id, ownerId: req.user!.id } });
}

async function underLimit(req: AuthRequest): Promise<boolean> {
  return (await prisma.isoMap.count({ where: { ownerId: req.user!.id } })) < MAX_MAPS;
}

router.get('/', async (req: AuthRequest, res: Response) => {
  const maps = await prisma.isoMap.findMany({
    where: { ownerId: req.user!.id },
    orderBy: { updatedAt: 'desc' },
    select: { id: true, name: true, updatedAt: true },
  });
  res.status(200).json(maps);
});

router.post('/', async (req: AuthRequest, res: Response) => {
  const name = parseName(req.body?.name, DEFAULT_NAME);
  if (!name.ok) return res.status(400).json({ message: name.error });
  const data = parseData(req.body?.data);
  if (!data.ok) return res.status(400).json({ message: data.error });
  if (!(await underLimit(req))) return res.status(400).json({ message: `Too many maps (${MAX_MAPS} max)` });
  const m = await prisma.isoMap.create({ data: { ownerId: req.user!.id, name: name.value, data: data.value } });
  res.status(201).json(shape(m));
});

router.get('/:id', async (req: AuthRequest, res: Response) => {
  const m = await own(req, req.params.id);
  if (!m) return res.status(404).json({ message: 'Map not found' });
  res.status(200).json(shape(m));
});

router.put('/:id', async (req: AuthRequest, res: Response) => {
  const m = await own(req, req.params.id);
  if (!m) return res.status(404).json({ message: 'Map not found' });
  const patch: Prisma.IsoMapUpdateInput = {};
  if (req.body?.name !== undefined) {
    const name = parseName(req.body.name, null);
    if (!name.ok) return res.status(400).json({ message: name.error });
    patch.name = name.value;
  }
  if (req.body?.data !== undefined) {
    const data = parseData(req.body.data);
    if (!data.ok) return res.status(400).json({ message: data.error });
    patch.data = data.value;
  }
  const updated = await prisma.isoMap.update({ where: { id: m.id }, data: patch });
  res.status(200).json(shape(updated));
});

router.post('/:id/duplicate', async (req: AuthRequest, res: Response) => {
  const m = await own(req, req.params.id);
  if (!m) return res.status(404).json({ message: 'Map not found' });
  if (!(await underLimit(req))) return res.status(400).json({ message: `Too many maps (${MAX_MAPS} max)` });
  const copy = await prisma.isoMap.create({
    data: { ownerId: m.ownerId, name: `${m.name} (копія)`.slice(0, 80), data: m.data as Prisma.InputJsonObject },
  });
  res.status(201).json(shape(copy));
});

router.delete('/:id', async (req: AuthRequest, res: Response) => {
  const m = await own(req, req.params.id);
  if (!m) return res.status(404).json({ message: 'Map not found' });
  await prisma.isoMap.delete({ where: { id: m.id } });
  res.status(204).end();
});

export default router;
