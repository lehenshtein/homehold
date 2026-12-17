// Servings scaling + human-friendly quantity formatting for ingredient
// lists. Pure functions — covered by src/recipes/scale.test.ts.

export interface Ingredient {
  name: string;
  quantity: number | null;
  quantityMax?: number | null;
  unit: string | null;
  note: string | null;
}

// Units cooks read as fractions ("½ cup"), not decimals ("0.5 cup").
const FRACTION_UNITS = new Set([null, 'tsp', 'tbsp', 'cup', 'clove', 'can', 'tin', 'slice', 'piece', 'bunch', 'handful', 'sprig', 'stick', 'leaf', 'packet', 'pack', 'jar', 'large', 'medium', 'small', 'whole', 'pinch', 'dash', 'oz', 'lb']);

const PLURALS: Record<string, string> = {
  cup: 'cups', clove: 'cloves', can: 'cans', tin: 'tins', slice: 'slices', piece: 'pieces', bunch: 'bunches',
  handful: 'handfuls', sprig: 'sprigs', stick: 'sticks', leaf: 'leaves', packet: 'packets', pack: 'packs',
  jar: 'jars', pinch: 'pinches', dash: 'dashes',
};

const NICE_FRACTIONS: Array<[number, string]> = [
  [0, ''], [1 / 8, '⅛'], [1 / 4, '¼'], [1 / 3, '⅓'], [1 / 2, '½'], [2 / 3, '⅔'], [3 / 4, '¾'], [1, ''],
];

function asFraction(n: number): string {
  const whole = Math.floor(n);
  const frac = n - whole;
  let best = NICE_FRACTIONS[0];
  for (const f of NICE_FRACTIONS) if (Math.abs(f[0] - frac) < Math.abs(best[0] - frac)) best = f;
  const w = best[0] === 1 ? whole + 1 : whole;
  if (w === 0 && !best[1]) return n > 0 ? '⅛' : '0';
  return `${w || ''}${best[1]}` || '0';
}

function asDecimal(n: number, unit: string | null): string {
  if (unit === 'g' || unit === 'ml') {
    if (n >= 100) return String(Math.round(n / 5) * 5);
    if (n >= 10) return String(Math.round(n));
    return String(Math.round(n * 10) / 10);
  }
  if (n >= 10) return String(Math.round(n));
  return String(Math.round(n * 100) / 100);
}

export function formatQuantity(n: number, unit: string | null): string {
  return FRACTION_UNITS.has(unit) ? asFraction(n) : asDecimal(n, unit);
}

export function scaleIngredient(ing: Ingredient, factor: number): Ingredient {
  if (ing.quantity === null) return ing;
  return {
    ...ing,
    quantity: ing.quantity * factor,
    quantityMax: ing.quantityMax ? ing.quantityMax * factor : ing.quantityMax ?? null,
  };
}

/** "1½ cups", "2–3 cloves", "400 g", or "" for unscalable entries. */
export function formatAmount(ing: Ingredient): string {
  if (ing.quantity === null) return '';
  const q = formatQuantity(ing.quantity, ing.unit);
  const range = ing.quantityMax ? `${q}–${formatQuantity(ing.quantityMax, ing.unit)}` : q;
  if (!ing.unit) return range;
  const plural = (ing.quantityMax ?? ing.quantity) > 1 && PLURALS[ing.unit] ? PLURALS[ing.unit] : ing.unit;
  const glued = ing.unit === 'g' || ing.unit === 'kg' || ing.unit === 'ml' || ing.unit === 'l';
  return glued ? `${range} ${ing.unit}` : `${range} ${plural}`;
}

export function scaleFactor(baseServings: number, servings: number): number {
  return baseServings > 0 ? servings / baseServings : 1;
}
