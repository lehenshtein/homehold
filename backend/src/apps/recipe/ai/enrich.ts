import prisma from '../../../library/prisma';
import { Difficulty, Ingredient } from '../lib/types';
import { callBridge } from './bridge';
import { ENRICH_SYSTEM, enrichSchema } from './prompts';

// Fills the gaps heuristics can't: realistic times, difficulty, and
// per-serving nutrition. Runs nightly on a capped batch (ENRICH_DAILY_LIMIT)
// and on demand from the CLI. Each recipe is enriched once (enrichedAt).

interface EnrichEntry {
  id: string;
  servings: number;
  prepMinutes: number;
  cookMinutes: number;
  difficulty: Difficulty;
  caloriesPerServing: number;
  proteinGrams: number;
  fatGrams: number;
  carbsGrams: number;
}

const BATCH_SIZE = 8;

function describe(r: { id: string; title: string; servings: number; ingredients: unknown; steps: string[] }): string {
  const ingredients = (r.ingredients as Ingredient[])
    .map((i) => [i.quantity ?? '', i.quantityMax ? `-${i.quantityMax}` : '', i.unit ?? '', i.name, i.note ? `(${i.note})` : ''].join(' ').replace(/\s+/g, ' ').trim())
    .join('; ');
  const method = r.steps.join(' ').slice(0, 1800);
  return `### id: ${r.id}\nTitle: ${r.title}\nIngredients: ${ingredients}\nMethod: ${method}`;
}

export async function enrichBatch(limit: number, log: (m: string) => void = console.log): Promise<number> {
  const pending = await prisma.recipe.findMany({
    where: { enrichedAt: null },
    orderBy: { createdAt: 'asc' },
    take: limit,
    select: {
      id: true, title: true, servings: true, ingredients: true, steps: true, calories: true,
      source: true, prepMinutes: true, cookMinutes: true,
    },
  });
  let done = 0;

  for (let i = 0; i < pending.length; i += BATCH_SIZE) {
    const batch = pending.slice(i, i + BATCH_SIZE);
    try {
      const { data, costUsd } = await callBridge<{ recipes: EnrichEntry[] }>({
        system: ENRICH_SYSTEM,
        prompt: batch.map(describe).join('\n\n'),
        schema: enrichSchema,
        model: process.env.AI_ENRICH_MODEL || 'haiku',
        timeoutMs: 180_000,
      });
      const byId = new Map(data.recipes.map((e) => [e.id, e]));
      for (const r of batch) {
        const e = byId.get(r.id);
        if (!e) continue;
        if (r.source === 'own') {
          // The cook's own numbers win: only fill what they left empty.
          const prep = r.prepMinutes ?? e.prepMinutes;
          const cook = r.cookMinutes ?? e.cookMinutes;
          await prisma.recipe.update({
            where: { id: r.id },
            data: {
              prepMinutes: prep,
              cookMinutes: cook,
              totalMinutes: prep + cook,
              ...(r.calories ? {} : { calories: e.caloriesPerServing, protein: e.proteinGrams, fat: e.fatGrams, carbs: e.carbsGrams }),
              enrichedAt: new Date(),
            },
          });
          done++;
          continue;
        }
        await prisma.recipe.update({
          where: { id: r.id },
          data: {
            servings: Math.min(24, Math.max(1, e.servings)),
            prepMinutes: e.prepMinutes,
            cookMinutes: e.cookMinutes,
            totalMinutes: e.prepMinutes + e.cookMinutes,
            difficulty: e.difficulty,
            // Keep nutrition the source published; only fill when missing.
            ...(r.calories
              ? {}
              : { calories: e.caloriesPerServing, protein: e.proteinGrams, fat: e.fatGrams, carbs: e.carbsGrams }),
            enrichedAt: new Date(),
          },
        });
        done++;
      }
      log(`[enrich] batch ${i / BATCH_SIZE + 1}: ${batch.length} recipes${costUsd ? `, $${costUsd.toFixed(4)}` : ''}`);
    } catch (err) {
      log(`[enrich] batch failed: ${(err as Error).message}`);
      break; // bridge down or rate-limited — try again next run
    }
  }
  return done;
}
