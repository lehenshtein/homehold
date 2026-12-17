import { Prisma } from '@prisma/client';
import prisma from '../../library/prisma';
import { Ingredient } from './lib/types';
import { affinity, DEFAULT_TASTE, isExcluded, sanitizeTaste, ScorableRecipe, TasteProfileData } from './lib/taste';
import { bestSimilarity, ingredientKeys, Reference } from './lib/similarity';
import { DISLIKE_EXCLUDE, dishSignature, DislikedRef, dislikePenalty, dislikeSimilarity } from './lib/dislike';

const ID = 'household';

export async function loadTaste(): Promise<TasteProfileData & { updatedAt: string | null }> {
  const row = await prisma.tasteProfile.findUnique({ where: { id: ID } });
  if (!row) return { ...DEFAULT_TASTE, updatedAt: null };
  return { ...sanitizeTaste(row.data as Partial<TasteProfileData>), updatedAt: row.updatedAt.toISOString() };
}

export async function saveTaste(input: Partial<TasteProfileData>, userId: string): Promise<TasteProfileData> {
  const data = sanitizeTaste(input);
  await prisma.tasteProfile.upsert({
    where: { id: ID },
    create: { id: ID, data: data as unknown as Prisma.InputJsonValue, updatedById: userId },
    update: { data: data as unknown as Prisma.InputJsonValue, updatedById: userId },
  });
  return data;
}

/** Favourites across the whole household: per-cuisine counts + titles. */
export async function favoriteSignals(): Promise<{ cuisines: Map<string, number>; titles: string[] }> {
  const favs = await prisma.recipeFavorite.findMany({
    select: { recipe: { select: { cuisine: true, title: true } } },
    orderBy: { createdAt: 'desc' },
    take: 300,
  });
  const cuisines = new Map<string, number>();
  for (const f of favs) if (f.recipe.cuisine) cuisines.set(f.recipe.cuisine, (cuisines.get(f.recipe.cuisine) ?? 0) + 1);
  return { cuisines, titles: [...new Set(favs.map((f) => f.recipe.title))] };
}

export function toScorable(r: { cuisine: string | null; categories: string[]; ingredients: unknown }): ScorableRecipe {
  return {
    cuisine: r.cuisine,
    categories: r.categories,
    ingredientNames: ((r.ingredients as Ingredient[]) ?? []).map((i) => i.name),
  };
}

type RecipeLike = { id?: string; title?: string | null; cuisine: string | null; categories: string[]; ingredients: unknown };

function toReference(r: RecipeLike & { id: string }): Reference {
  return { id: r.id, cuisine: r.cuisine, categories: r.categories, keys: ingredientKeys(toScorable(r).ingredientNames) };
}

/** The household's own recipes, as similarity references. */
export async function ownReferences(): Promise<Array<Reference & { title: string }>> {
  const own = await prisma.recipe.findMany({
    where: { source: 'own' },
    select: { id: true, title: true, cuisine: true, categories: true, ingredients: true },
  });
  return own.map((r) => ({ ...toReference(r), title: r.title }));
}

/** Recipes anyone in the household marked "Not for us", with their reasons. */
export async function dislikedReferences(): Promise<DislikedRef[]> {
  const rows = await prisma.recipeDislike.findMany({
    orderBy: { createdAt: 'desc' },
    select: { reason: true, recipe: { select: { id: true, title: true, cuisine: true, categories: true, ingredients: true } } },
  });
  const byId = new Map<string, DislikedRef>();
  for (const { reason, recipe: r } of rows) {
    const prev = byId.get(r.id);
    if (prev) {
      if (reason && !prev.reason?.includes(reason)) prev.reason = prev.reason ? `${prev.reason}; ${reason}` : reason;
      continue;
    }
    const names = toScorable(r).ingredientNames;
    byId.set(r.id, {
      id: r.id,
      title: r.title,
      reason: reason || null,
      signature: dishSignature({ title: r.title, cuisine: r.cuisine, categories: r.categories, ingredientNames: names }),
      ref: toReference(r),
    });
  }
  return [...byId.values()];
}

// A recipe sharing roughly a third of its key ingredients (plus cuisine)
// with one of ours gets about +1.5; a near-twin gets the +2.5 cap.
const SIMILARITY_WEIGHT = 4;
const SIMILARITY_CAP = 2.5;

/** Everything needed to score many recipes, loaded once. */
export async function scoringContext() {
  const [taste, signals, refs, disliked] = await Promise.all([loadTaste(), favoriteSignals(), ownReferences(), dislikedReferences()]);
  const likeOurs = (r: RecipeLike) =>
    refs.length ? Math.min(SIMILARITY_CAP, bestSimilarity(toReference({ ...r, id: r.id ?? '' }), refs).score * SIMILARITY_WEIGHT) : 0;
  /** 0..1 resemblance to a "Not for us" dish (1 = it is one). */
  const likeBad = (r: RecipeLike) => {
    if (!disliked.length) return 0;
    const sc = toScorable(r);
    const signature = dishSignature({ title: r.title, cuisine: r.cuisine, categories: r.categories, ingredientNames: sc.ingredientNames });
    return dislikeSimilarity({ id: r.id, signature, ref: toReference({ ...r, id: r.id ?? '' }) }, disliked).score;
  };
  return {
    taste,
    signals,
    refs,
    disliked,
    likeBad,
    score: (r: RecipeLike) =>
      Math.round((affinity(toScorable(r), taste, signals.cuisines) + likeOurs(r) - dislikePenalty(likeBad(r))) * 100) / 100,
    excluded: (r: RecipeLike) => isExcluded(toScorable(r), taste) || likeBad(r) >= DISLIKE_EXCLUDE,
  };
}
