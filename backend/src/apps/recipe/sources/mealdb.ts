import { parseMeasure } from '../lib/ingredients';
import { splitSteps } from '../lib/classify';
import { finalizeRecipe } from '../lib/normalize';
import { Ingredient, NormalizedRecipe } from '../lib/types';
import { politeFetch } from './http';

// TheMealDB (https://www.themealdb.com) — free open recipe API. The public
// test key "1" is meant for development/personal use, which this is. The
// full catalog is enumerated letter by letter (search.php?f=a..z).

const BASE = process.env.MEALDB_BASE_URL || 'https://www.themealdb.com/api/json/v1/1';

export interface MealDbMeal {
  idMeal: string;
  strMeal: string;
  strCategory?: string | null;
  strArea?: string | null;
  strInstructions?: string | null;
  strMealThumb?: string | null;
  strTags?: string | null;
  strSource?: string | null;
  [key: string]: string | null | undefined;
}

export function mapMeal(meal: MealDbMeal): NormalizedRecipe {
  const ingredients: Ingredient[] = [];
  for (let i = 1; i <= 20; i++) {
    const name = meal[`strIngredient${i}`];
    if (!name || !name.trim()) continue;
    ingredients.push(parseMeasure(name, meal[`strMeasure${i}`]));
  }

  const tags = (meal.strTags ?? '').split(',').map((t) => t.trim()).filter(Boolean);
  const area = meal.strArea && meal.strArea !== 'Unknown' ? meal.strArea : null;

  return finalizeRecipe({
    source: 'mealdb',
    sourceId: meal.idMeal,
    // Prefer the original recipe page when TheMealDB credits one.
    sourceUrl: meal.strSource?.startsWith('http')
      ? meal.strSource
      : `https://www.themealdb.com/meal/${meal.idMeal}`,
    title: meal.strMeal,
    image: meal.strMealThumb ?? null,
    cuisine: area,
    sourceCategories: [meal.strCategory ?? '', ...tags].filter(Boolean),
    ingredients,
    steps: splitSteps(meal.strInstructions ?? ''),
  });
}

async function getJson<T>(path: string): Promise<T> {
  const text = await politeFetch(`${BASE}/${path}`, { minIntervalMs: 350, accept: 'application/json' });
  return JSON.parse(text) as T;
}

/** Every meal in the catalog. ~26 requests. */
export async function fetchAllMeals(onProgress?: (letter: string, count: number) => void): Promise<MealDbMeal[]> {
  const byId = new Map<string, MealDbMeal>();
  for (const letter of 'abcdefghijklmnopqrstuvwxyz') {
    const data = await getJson<{ meals: MealDbMeal[] | null }>(`search.php?f=${letter}`);
    for (const meal of data.meals ?? []) byId.set(meal.idMeal, meal);
    onProgress?.(letter, data.meals?.length ?? 0);
  }
  return [...byId.values()];
}

export async function fetchMealById(id: string): Promise<MealDbMeal | null> {
  const data = await getJson<{ meals: MealDbMeal[] | null }>(`lookup.php?i=${encodeURIComponent(id)}`);
  return data.meals?.[0] ?? null;
}
