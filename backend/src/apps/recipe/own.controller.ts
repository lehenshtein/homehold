import { randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import { Response } from 'express';
import { Prisma } from '@prisma/client';
import prisma from '../../library/prisma';
import { AuthRequest } from '../../middleware/Authentication';
import { splitSteps } from './lib/classify';
import { parseIngredientLine } from './lib/ingredients';
import { finalizeRecipe } from './lib/normalize';
import { ingredientKeys, similarity } from './lib/similarity';
import { DISLIKE_EXCLUDE } from './lib/dislike';
import { scoringContext } from './taste.service';
import { CATEGORIES, Difficulty, Ingredient } from './lib/types';

// "Our recipes": dishes the household cooks and loves, written by hand,
// with photos. They're the references for finding new ones (see
// lib/similarity.ts and taste.service.ts).

export function uploadDir(): string {
  return process.env.UPLOAD_DIR || '/data/uploads';
}

const PHOTO_URL = /^\/api\/uploads\/([0-9a-f-]{36}\.(?:jpg|png|webp))$/;
const MAX_PHOTOS = 6;

export function sniffImage(buf: Buffer): 'jpg' | 'png' | 'webp' | null {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

/** POST /recipe/upload — raw image body (the browser resizes first). */
const upload = async (req: AuthRequest, res: Response) => {
  const body = req.body as Buffer;
  if (!Buffer.isBuffer(body) || body.length === 0) return res.status(400).json({ message: 'Send the image as the request body' });
  const ext = sniffImage(body);
  if (!ext) return res.status(415).json({ message: 'Only JPEG, PNG or WebP images' });
  const file = `${randomUUID()}.${ext}`;
  await fs.promises.mkdir(uploadDir(), { recursive: true });
  await fs.promises.writeFile(path.join(uploadDir(), file), body);
  return res.status(201).json({ url: `/api/uploads/${file}` });
};

function photoFile(url: string): string | null {
  const m = url.match(PHOTO_URL);
  return m ? m[1] : null;
}

async function removePhotos(urls: string[]) {
  for (const url of urls) {
    const file = photoFile(url);
    if (file) await fs.promises.unlink(path.join(uploadDir(), file)).catch(() => undefined);
  }
}

interface OwnInput {
  title?: unknown;
  cuisine?: unknown;
  categories?: unknown;
  servings?: unknown;
  prepMinutes?: unknown;
  cookMinutes?: unknown;
  difficulty?: unknown;
  calories?: unknown;
  ingredients?: unknown; // text, one per line
  steps?: unknown; // text, one step per line/paragraph
  photos?: unknown;
  sourceUrl?: unknown;
}

function optInt(v: unknown, max: number): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 && n <= max ? n : null;
}

/** Validate + normalize the editor form. Returns an error message or the data. */
function parseOwn(input: OwnInput): { error: string } | { data: Omit<Prisma.RecipeCreateInput, 'source' | 'sourceId'> } {
  const title = String(input.title ?? '').trim().slice(0, 120);
  if (title.length < 2) return { error: 'Give the recipe a name' };
  const ingredientLines = String(input.ingredients ?? '').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 60);
  if (!ingredientLines.length) return { error: 'Add at least one ingredient (one per line)' };
  const steps = splitSteps(String(input.steps ?? '')).slice(0, 40);
  if (!steps.length) return { error: 'Add the method (one step per line)' };

  const photos = (Array.isArray(input.photos) ? input.photos : []).map(String).filter((u) => {
    const f = photoFile(u);
    return f && fs.existsSync(path.join(uploadDir(), f));
  });
  if (photos.length > MAX_PHOTOS) return { error: `Up to ${MAX_PHOTOS} photos` };

  const difficulty = (['easy', 'medium', 'hard'] as Difficulty[]).includes(input.difficulty as Difficulty)
    ? (input.difficulty as Difficulty)
    : null;
  const sourceUrl = typeof input.sourceUrl === 'string' && /^https?:\/\//.test(input.sourceUrl.trim()) ? input.sourceUrl.trim().slice(0, 500) : null;
  const ingredients: Ingredient[] = ingredientLines.map(parseIngredientLine);

  // finalizeRecipe gives categories/exotic/difficulty estimates; the
  // cook's own numbers override, and empty time fields stay empty so the
  // nightly AI enrichment fills them (enrich.ts never overwrites them).
  const base = finalizeRecipe({
    source: 'own',
    sourceId: 'x',
    title,
    cuisine: String(input.cuisine ?? '').trim().slice(0, 60) || null,
    sourceCategories: (Array.isArray(input.categories) ? input.categories : []).map(String).filter((c) => (CATEGORIES as readonly string[]).includes(c)),
    servings: optInt(input.servings, 24),
    ingredients,
    steps,
  });
  const chosen = (Array.isArray(input.categories) ? input.categories : []).map(String).filter((c) => (CATEGORIES as readonly string[]).includes(c));
  const prepMinutes = optInt(input.prepMinutes, 1440);
  const cookMinutes = optInt(input.cookMinutes, 2880);

  return {
    data: {
      title: base.title,
      cuisine: base.cuisine,
      // The cook's chosen categories win; inferred ones only if none chosen.
      categories: chosen.length ? [...new Set(chosen)].sort() : base.categories,
      exotic: base.exotic,
      servings: base.servings,
      prepMinutes,
      cookMinutes,
      totalMinutes: prepMinutes || cookMinutes ? (prepMinutes ?? 0) + (cookMinutes ?? 0) : null,
      difficulty: difficulty ?? base.difficulty,
      calories: optInt(input.calories, 5000),
      ingredients: ingredients as unknown as Prisma.InputJsonValue,
      steps,
      image: photos[0] ?? null,
      photos,
      sourceUrl,
    },
  };
}

async function loadEditable(req: AuthRequest, res: Response) {
  const recipe = await prisma.recipe.findUnique({ where: { id: req.params.id } });
  if (!recipe || recipe.source !== 'own') {
    res.status(404).json({ message: 'Recipe not found' });
    return null;
  }
  if (recipe.createdById !== req.user!.id && req.user!.role !== 'admin') {
    res.status(403).json({ message: 'Only whoever added it (or an admin) can change this recipe' });
    return null;
  }
  return recipe;
}

/** POST /recipe/own */
const create = async (req: AuthRequest, res: Response) => {
  const parsed = parseOwn(req.body ?? {});
  if ('error' in parsed) return res.status(400).json({ message: parsed.error });
  const recipe = await prisma.recipe.create({
    data: { ...parsed.data, source: 'own', sourceId: randomUUID(), createdById: req.user!.id },
  });
  return res.status(201).json({ id: recipe.id });
};

/** PUT /recipe/own/:id — creator or admin. Edits reset AI enrichment for gaps. */
const update = async (req: AuthRequest, res: Response) => {
  const existing = await loadEditable(req, res);
  if (!existing) return;
  const parsed = parseOwn(req.body ?? {});
  if ('error' in parsed) return res.status(400).json({ message: parsed.error });
  await prisma.recipe.update({ where: { id: existing.id }, data: { ...parsed.data, enrichedAt: null } });
  await removePhotos(existing.photos.filter((p) => !(parsed.data.photos as string[]).includes(p)));
  return res.status(200).json({ id: existing.id });
};

/** DELETE /recipe/own/:id — creator or admin; removes its photo files. */
const remove = async (req: AuthRequest, res: Response) => {
  const existing = await loadEditable(req, res);
  if (!existing) return;
  await prisma.recipe.delete({ where: { id: existing.id } });
  await removePhotos(existing.photos);
  return res.status(200).json({ ok: true });
};

/**
 * GET /recipe/:id/similar — catalog recipes most like this one (shared key
 * ingredients + cuisine). On our own recipes this is "find more like it".
 */
const similar = async (req: AuthRequest, res: Response) => {
  const target = await prisma.recipe.findUnique({
    where: { id: req.params.id },
    select: { id: true, cuisine: true, categories: true, ingredients: true },
  });
  if (!target) return res.status(404).json({ message: 'Recipe not found' });
  const keysOf = (ing: unknown) => ingredientKeys(((ing as Ingredient[]) ?? []).map((i) => i.name));
  const ref = { id: target.id, cuisine: target.cuisine, categories: target.categories, keys: keysOf(target.ingredients) };

  const [pool, ctx] = await Promise.all([
    prisma.recipe.findMany({
      where: { source: { notIn: ['ai', 'own'] }, NOT: { id: target.id } },
      select: { id: true, title: true, cuisine: true, categories: true, ingredients: true },
    }),
    scoringContext(),
  ]);
  const top = pool
    // never suggest "Not for us" dishes or their twins
    .filter((r) => ctx.likeBad(r) < DISLIKE_EXCLUDE)
    .map((r) => ({ id: r.id, s: similarity({ cuisine: r.cuisine, categories: r.categories, keys: keysOf(r.ingredients) }, ref) }))
    .filter((x) => x.s >= 0.12)
    .sort((a, b) => b.s - a.s)
    .slice(0, 6);
  const recipes = await prisma.recipe.findMany({
    where: { id: { in: top.map((t) => t.id) } },
    select: {
      id: true, title: true, image: true, cuisine: true, categories: true, difficulty: true,
      totalMinutes: true, calories: true, source: true, exotic: true,
    },
  });
  const favs = new Set(
    (await prisma.recipeFavorite.findMany({ where: { userId: req.user!.id, recipeId: { in: top.map((t) => t.id) } } })).map((f) => f.recipeId),
  );
  const byId = new Map(recipes.map((r) => [r.id, r]));
  return res.status(200).json(top.map((t) => ({ ...byId.get(t.id)!, favorite: favs.has(t.id), similarity: Math.round(t.s * 100) / 100 })));
};

export default { upload, create, update, remove, similar };
