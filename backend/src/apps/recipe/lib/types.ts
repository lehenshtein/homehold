// Shared recipe shapes. `NormalizedRecipe` is what every source (TheMealDB,
// schema.org JSON-LD, AI) must produce before it touches the database, so
// the importer, classifier and tests only ever deal with one shape.

export interface Ingredient {
  name: string;
  // null = unscalable ("to taste", "a pinch of", "juice of 1 lemon")
  quantity: number | null;
  // Upper bound for ranges like "2-3 cloves" (scaled along with quantity)
  quantityMax?: number | null;
  unit: string | null;
  note: string | null;
}

export type Difficulty = 'easy' | 'medium' | 'hard';

export interface NormalizedRecipe {
  source: 'mealdb' | 'web' | 'ai' | 'own';
  sourceId: string;
  sourceUrl: string | null;
  title: string;
  image: string | null;
  cuisine: string | null;
  categories: string[];
  servings: number;
  prepMinutes: number | null;
  cookMinutes: number | null;
  totalMinutes: number | null;
  difficulty: Difficulty;
  exotic: boolean;
  calories: number | null;
  protein: number | null;
  fat: number | null;
  carbs: number | null;
  ingredients: Ingredient[];
  steps: string[];
}

// The filter vocabulary shown on the site. Sources map into these; anything
// that doesn't fit stays uncategorized rather than inventing new chips.
export const CATEGORIES = [
  'breakfast',
  'soup',
  'salad',
  'starter',
  'meat',
  'poultry',
  'fish',
  'vegetarian',
  'vegan',
  'pasta',
  'side',
  'baking',
  'dessert',
] as const;

export type Category = (typeof CATEGORIES)[number];
