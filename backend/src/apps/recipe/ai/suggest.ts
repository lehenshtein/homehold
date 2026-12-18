import prisma from '../../../library/prisma';
import { callBridge } from './bridge';
import { SUGGEST_SYSTEM, suggestPrompt, suggestSchema } from './prompts';
import { describeTaste } from '../lib/taste';
import { scoringContext } from '../taste.service';
import { DISLIKE_EXCLUDE, DislikedRef, describeSignature } from '../lib/dislike';


interface SuggestOutput {
  message: string;
  searchWeb?: boolean;
  picks: Array<{ id: string; reason: string }>;
}

export interface SuggestResult {
  message: string;
  items: Array<{ recipeId: string; reason: string; generated: boolean }>;
  /** the model says the asked-for dish itself isn't in the pantry */
  searchWeb: boolean;
}

export const MAX_PROMPT_LENGTH = 500;

/**
 * Catalog for the AI, one line per recipe. `skip` drops "Not for us"
 * dishes and their near-twins, so the model can't pick them at all.
 */
export async function buildCatalogLines(skip: (r: { id: string; title: string; cuisine: string | null; categories: string[]; ingredients: unknown }) => boolean = () => false): Promise<string[]> {
  const recipes = await prisma.recipe.findMany({
    where: { source: { notIn: ['ai', 'own'] } },
    select: { id: true, title: true, cuisine: true, categories: true, difficulty: true, totalMinutes: true, calories: true, ingredients: true },
    orderBy: { title: 'asc' },
  });
  return recipes.filter((r) => !skip(r)).map((r) =>
    [r.id, r.title, r.cuisine ?? '-', r.categories.join(',') || '-', r.difficulty, r.totalMinutes ?? '?', r.calories ?? '?'].join(' | '),
  );
}

/** The "Not for us" list as prompt text: what each bad dish is, and why. */
export function describeDisliked(disliked: DislikedRef[]): string {
  if (!disliked.length) return '';
  const lines = disliked.slice(0, 30).map((d) => {
    const what = [describeSignature(d.signature), [...d.ref.keys].slice(0, 6).join(', ')].filter(Boolean).join('; ');
    return `- ${d.title}${what ? ` (${what})` : ''}${d.reason ? ` - "${d.reason}"` : ''}`;
  });
  return `\nDishes they marked as BAD ("not for us"). Never pick or write these, nor anything built on the same idea (same kind of base, same sweet/savoury combination, same main ingredients), unless the request explicitly asks for it:\n${lines.join('\n')}`;
}

export async function suggestRecipes(userId: string, request: string): Promise<SuggestResult> {
  const ctx = await scoringContext();
  const { taste, signals, refs: own, disliked } = ctx;
  const catalog = await buildCatalogLines((r) => ctx.likeBad(r) >= DISLIKE_EXCLUDE);
  const ownText = own.length
    ? `\nDishes they cook themselves and love (the best guide to their taste; suggest things in this spirit, not these exact dishes):\n${own
        .slice(0, 30)
        .map((r) => `- ${r.title}${r.cuisine ? ` (${r.cuisine})` : ''}: ${[...r.keys].slice(0, 8).join(', ')}`)
        .join('\n')}`
    : '';
  const tasteText = (describeTaste(taste, signals.titles) + ownText + describeDisliked(disliked)).trim();
  const { data } = await callBridge<SuggestOutput>({
    system: tasteText
      ? `${SUGGEST_SYSTEM}\n\nThe household's taste (use it to rank, unless the request says otherwise; avoided ingredients are hard constraints):\n${tasteText}`
      : SUGGEST_SYSTEM,
    prompt: suggestPrompt(request, catalog),
    schema: suggestSchema,
    model: process.env.AI_MODEL || 'sonnet',
    timeoutMs: 120_000,
  });

  const items: SuggestResult['items'] = [];
  const seen = new Set<string>();

  // Catalog picks: keep only ids that really exist (the model is told not
  // to invent ids; this makes sure of it).
  const pickIds = (data.picks ?? []).map((p) => p.id).slice(0, 6);
  const existing = new Set(
    (await prisma.recipe.findMany({ where: { id: { in: pickIds } }, select: { id: true } })).map((r) => r.id),
  );
  for (const p of data.picks ?? []) {
    if (existing.has(p.id) && !seen.has(p.id)) {
      seen.add(p.id);
      items.push({ recipeId: p.id, reason: p.reason, generated: false });
    }
  }

  return { message: data.message || 'Here is what I found.', items, searchWeb: data.searchWeb === true };
}
