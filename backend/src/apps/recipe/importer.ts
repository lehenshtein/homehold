import { Prisma, Recipe } from '@prisma/client';
import prisma from '../../library/prisma';
import { NormalizedRecipe } from './lib/types';
import { fetchAllMeals, mapMeal } from './sources/mealdb';

function toCreate(r: NormalizedRecipe, createdById?: string): Prisma.RecipeCreateInput {
  return {
    ...r,
    ingredients: r.ingredients as unknown as Prisma.InputJsonValue,
    createdById: createdById ?? null,
  };
}

/**
 * Insert or refresh one recipe. On refresh, source content (title, image,
 * ingredients, steps) is updated, but once AI enrichment has run its
 * better estimates (time, difficulty, nutrition, servings) are kept — a
 * re-scrape must not silently downgrade them back to heuristics.
 */
export async function upsertRecipe(r: NormalizedRecipe, createdById?: string): Promise<{ recipe: Recipe; created: boolean }> {
  const existing = await prisma.recipe.findUnique({
    where: { source_sourceId: { source: r.source, sourceId: r.sourceId } },
  });
  if (!existing) {
    return { recipe: await prisma.recipe.create({ data: toCreate(r, createdById) }), created: true };
  }

  const content: Prisma.RecipeUpdateInput = {
    title: r.title,
    sourceUrl: r.sourceUrl,
    // Keep our local copy (images.ts) while the source still points at the
    // same remote picture; a new remote picture gets re-localized later.
    ...(existing.imageSource && (!r.image || r.image === existing.imageSource)
      ? {}
      : { image: r.image ?? existing.image, imageSource: null }),
    cuisine: r.cuisine,
    categories: r.categories,
    exotic: r.exotic,
    ingredients: r.ingredients as unknown as Prisma.InputJsonValue,
    steps: r.steps,
  };
  const estimates: Prisma.RecipeUpdateInput = existing.enrichedAt
    ? {}
    : {
        servings: r.servings,
        prepMinutes: r.prepMinutes,
        cookMinutes: r.cookMinutes,
        totalMinutes: r.totalMinutes,
        difficulty: r.difficulty,
        calories: r.calories,
        protein: r.protein,
        fat: r.fat,
        carbs: r.carbs,
      };
  const recipe = await prisma.recipe.update({ where: { id: existing.id }, data: { ...content, ...estimates } });
  return { recipe, created: false };
}

export interface ScrapeReport {
  fetched: number;
  created: number;
  updated: number;
  failed: number;
}

export async function scrapeMealDb(log: (msg: string) => void = console.log, opts: { limit?: number; dryRun?: boolean } = {}): Promise<ScrapeReport> {
  const meals = await fetchAllMeals((letter, n) => log(`[mealdb] ${letter}: ${n}`));
  const selected = opts.limit ? meals.slice(0, opts.limit) : meals;
  const report: ScrapeReport = { fetched: selected.length, created: 0, updated: 0, failed: 0 };

  for (const meal of selected) {
    try {
      const normalized = mapMeal(meal);
      if (opts.dryRun) {
        report.created++;
        continue;
      }
      const { created } = await upsertRecipe(normalized);
      if (created) report.created++;
      else report.updated++;
    } catch (err) {
      report.failed++;
      log(`[mealdb] failed ${meal.idMeal} ${meal.strMeal}: ${(err as Error).message}`);
    }
  }
  await setState('lastScrape:mealdb', new Date().toISOString());
  log(`[mealdb] done: ${JSON.stringify(report)}`);
  return report;
}

export async function getState(key: string): Promise<string | null> {
  return (await prisma.appState.findUnique({ where: { key } }))?.value ?? null;
}

export async function setState(key: string, value: string): Promise<void> {
  await prisma.appState.upsert({ where: { key }, create: { key, value }, update: { value } });
}
