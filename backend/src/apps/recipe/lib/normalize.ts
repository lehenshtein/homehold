import { classifyCategories, estimateDifficulty, estimateTimes, isExoticCuisine } from './classify';
import { Difficulty, Ingredient, NormalizedRecipe } from './types';

// Raw data a source managed to extract. Everything optional except the
// basics; `finalizeRecipe` fills the gaps with deterministic estimates so
// every stored recipe is filterable from the moment it's imported.
export interface RawRecipe {
  source: NormalizedRecipe['source'];
  sourceId: string;
  sourceUrl?: string | null;
  title: string;
  image?: string | null;
  cuisine?: string | null;
  sourceCategories?: string[];
  servings?: number | null;
  prepMinutes?: number | null;
  cookMinutes?: number | null;
  totalMinutes?: number | null;
  difficulty?: Difficulty | null;
  calories?: number | null;
  protein?: number | null;
  fat?: number | null;
  carbs?: number | null;
  ingredients: Ingredient[];
  steps: string[];
}

function cleanTitle(title: string): string {
  // "Arroz con Leche Recipe" -> "Arroz con Leche",
  // "Ají de Aguacate Recipe (Colombian…)" -> "Ají de Aguacate (Colombian…)"
  const t = title.trim().replace(/\s+/g, ' ').replace(/\s+recipe(?=\s*(\(|$))/i, '');
  // Some sources shout ("BEEF STEW") — title-case those only.
  if (t === t.toUpperCase() && /[A-Z]/.test(t)) {
    return t.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
  }
  return t;
}

function positiveInt(n: number | null | undefined): number | null {
  if (n === null || n === undefined || !Number.isFinite(n) || n <= 0) return null;
  return Math.round(n);
}

export function finalizeRecipe(raw: RawRecipe): NormalizedRecipe {
  const ingredients = raw.ingredients.filter((i) => i.name.trim().length > 0);
  const steps = raw.steps.map((s) => s.trim()).filter(Boolean);

  const estimated = estimateTimes({ ingredients, steps });
  const prepMinutes = positiveInt(raw.prepMinutes) ?? estimated.prepMinutes;
  const cookMinutes = positiveInt(raw.cookMinutes) ?? estimated.cookMinutes;
  const totalMinutes =
    positiveInt(raw.totalMinutes) ??
    (positiveInt(raw.prepMinutes) || positiveInt(raw.cookMinutes)
      ? (prepMinutes ?? 0) + (cookMinutes ?? 0)
      : estimated.totalMinutes);

  const cuisine = raw.cuisine?.trim() || null;

  return {
    source: raw.source,
    sourceId: raw.sourceId,
    sourceUrl: raw.sourceUrl?.trim() || null,
    title: cleanTitle(raw.title),
    image: raw.image?.trim() || null,
    cuisine,
    categories: classifyCategories({ title: raw.title, sourceCategories: raw.sourceCategories, ingredients }),
    servings: Math.min(24, positiveInt(raw.servings) ?? 4),
    prepMinutes,
    cookMinutes,
    totalMinutes,
    difficulty: raw.difficulty ?? estimateDifficulty({ totalMinutes, ingredients, steps }),
    exotic: isExoticCuisine(cuisine),
    calories: positiveInt(raw.calories),
    protein: positiveInt(raw.protein),
    fat: positiveInt(raw.fat),
    carbs: positiveInt(raw.carbs),
    ingredients,
    steps,
  };
}
