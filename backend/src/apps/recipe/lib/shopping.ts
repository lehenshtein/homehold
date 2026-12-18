import { Ingredient } from './types';

// Shopping list maths, pure (no I/O, no AI): scale each recipe's
// ingredients to the chosen servings and merge the same product across
// recipes. Merging is deliberately conservative: same name (normalised)
// and the same unit family only — g with kg, ml with l, otherwise the exact
// unit. "2 tbsp butter" and "100 g butter" stay two lines rather than
// guessing a conversion.

export interface ListRecipe {
  title: string;
  servings: number; // chosen for the list
  baseServings: number | null; // the recipe's own
  ingredients: Ingredient[];
}

export interface MergedItem {
  key: string;
  name: string;
  quantity: number | null;
  unit: string | null;
  note: string | null;
  recipes: string[];
}

const BASE: Record<string, { unit: string; factor: number }> = {
  g: { unit: 'g', factor: 1 },
  kg: { unit: 'g', factor: 1000 },
  ml: { unit: 'ml', factor: 1 },
  l: { unit: 'ml', factor: 1000 },
};

/** "Fresh  Dill (chopped)" → "fresh dill"; simple English plural folding. */
export function normaliseName(name: string): string {
  let n = name.toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^\p{L}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim();
  n = n.replace(/^(fresh|large|small|medium|ripe)\s+/, '');
  // tomatoes → tomato, onions → onion, berries → berry (not "glass", "asparagus", "couscous", "hummus")
  n = n.replace(/(\w{3,})(ies)$/, '$1y').replace(/(\w{3,}(?:o|ch|sh|x))es$/, '$1').replace(/(\w{3,}[^sui])s$/, '$1');
  return n;
}

// You buy whole things: 0.83 can → 1 can, 2.5 potatoes → 3. Spoons and cups
// go up to the next half. Weights and volumes keep normal rounding.
const COUNTABLE = new Set(['can', 'jar', 'pack', 'packet', 'bag', 'bottle', 'box', 'piece', 'clove', 'bunch', 'head', 'stalk', 'sprig', 'slice', 'sheet', 'stick', 'cube', 'leaf', 'fillet', 'loaf', 'pinch', 'handful']);
const HALVES = new Set(['tbsp', 'tsp', 'cup', 'cups']);

export function shoppingQuantity(q: number, unit: string | null): number {
  const eps = 1e-6;
  if (!unit || COUNTABLE.has(unit)) return Math.max(1, Math.ceil(q - eps));
  if (HALVES.has(unit)) return Math.max(0.5, Math.ceil(q * 2 - eps) / 2);
  return round(q);
}

function round(n: number): number {
  if (n >= 100) return Math.round(n);
  if (n >= 10) return Math.round(n * 10) / 10;
  return Math.round(n * 100) / 100;
}

export function mergeIngredients(recipes: ListRecipe[]): MergedItem[] {
  const out = new Map<string, MergedItem & { base: number | null }>();
  for (const r of recipes) {
    const factor = r.baseServings && r.baseServings > 0 ? r.servings / r.baseServings : 1;
    for (const ing of r.ingredients) {
      if (!ing.name?.trim()) continue;
      const name = normaliseName(ing.name);
      if (!name) continue;
      const fam = ing.unit ? BASE[ing.unit] : undefined;
      const unitKey = ing.quantity === null ? '' : fam ? fam.unit : ing.unit ?? '';
      const key = `${name}|${unitKey}`;
      // quantities in the family's base unit (g / ml), others as is
      const amount = ing.quantity === null ? null : ing.quantity * factor * (fam ? fam.factor : 1);
      const existing = out.get(key);
      if (!existing) {
        out.set(key, {
          key,
          name: ing.name.trim(),
          quantity: null,
          unit: ing.quantity === null ? null : fam ? fam.unit : ing.unit,
          note: ing.quantity === null && ing.note ? ing.note : null,
          recipes: [r.title],
          base: amount,
        });
        continue;
      }
      if (amount !== null) existing.base = (existing.base ?? 0) + amount;
      if (!existing.recipes.includes(r.title)) existing.recipes.push(r.title);
    }
  }
  return [...out.values()].map(({ base, ...item }) => {
    if (base === null) return { ...item, quantity: null };
    // show big amounts as kg / l
    if ((item.unit === 'g' || item.unit === 'ml') && base >= 1000) {
      return { ...item, quantity: round(base / 1000), unit: item.unit === 'g' ? 'kg' : 'l' };
    }
    return { ...item, quantity: shoppingQuantity(base, item.unit) };
  });
}

/** "400 g", "2 tbsp", "3", "" */
export function formatItemAmount(item: { quantity: number | null; unit: string | null }): string {
  if (item.quantity === null) return '';
  const q = Number.isInteger(item.quantity) ? String(item.quantity) : String(item.quantity).replace(/\.?0+$/, '');
  return item.unit ? `${q} ${item.unit}` : q;
}
