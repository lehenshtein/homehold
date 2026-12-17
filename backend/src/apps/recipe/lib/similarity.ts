// "More like the dishes we cook ourselves": the household's own recipes
// (source 'own') are references. A catalog recipe that shares key
// ingredients and cuisine with one of them gets an affinity bonus, and the
// AI is shown them as examples. Pure functions, unit-tested.

// Pantry staples that say nothing about what a dish *is*.
const STAPLES = new Set([
  'salt', 'pepper', 'black pepper', 'water', 'oil', 'olive oil', 'vegetable oil', 'sunflower oil', 'sugar', 'flour',
  'plain flour', 'butter', 'garlic', 'onion', 'onions', 'eggs', 'egg', 'stock', 'black', 'ground', 'fresh', 'chopped',
  'baking powder', 'baking soda', 'bicarbonate of soda', 'vinegar', 'milk', 'lemon', 'lemon juice', 'bay leaf', 'bay leaves',
]);

const NOISE = /\b(fresh|dried|ground|chopped|minced|sliced|diced|large|small|medium|whole|finely|roughly|boneless|skinless|plain|extra[- ]virgin|unsalted|salted|raw|cooked|frozen|canned|tinned)\b/g;

/** Normalized key-ingredient tokens: "2 finely chopped Red Onions" -> "red onion". */
export function ingredientKeys(names: string[]): Set<string> {
  const out = new Set<string>();
  for (const raw of names) {
    const n = raw
      .toLowerCase()
      .replace(/\(.*?\)/g, ' ')
      .replace(NOISE, ' ')
      .replace(/[^a-zà-ž\s-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/(ies)$/, 'y')
      .replace(/(oes|es)$/, (m) => (m === 'oes' ? 'o' : 'e'))
      .replace(/([^s])s$/, '$1');
    if (n.length < 3 || STAPLES.has(n)) continue;
    out.add(n);
  }
  return out;
}

export interface Reference {
  id: string;
  cuisine: string | null;
  categories: string[];
  keys: Set<string>;
}

export function similarity(a: Omit<Reference, 'id'>, b: Omit<Reference, 'id'>): number {
  let shared = 0;
  for (const k of a.keys) {
    // partial match: "beetroot" ~ "cooked beetroot", "sour cream" ~ "cream"? only containment both ways
    for (const m of b.keys) {
      if (k === m || (k.length > 4 && m.includes(k)) || (m.length > 4 && k.includes(m))) {
        shared++;
        break;
      }
    }
  }
  const union = a.keys.size + b.keys.size - shared;
  const jaccard = union > 0 ? shared / union : 0;
  const sameCuisine = a.cuisine && b.cuisine && a.cuisine === b.cuisine ? 0.15 : 0;
  const sameCategory = a.categories.some((c) => b.categories.includes(c)) ? 0.05 : 0;
  return Math.min(1, jaccard + sameCuisine + sameCategory);
}

/** Best similarity to any reference, ignoring the recipe itself. */
export function bestSimilarity(r: Reference, refs: Reference[]): { score: number; refId: string | null } {
  let best = { score: 0, refId: null as string | null };
  for (const ref of refs) {
    if (ref.id === r.id) continue;
    const s = similarity(r, ref);
    if (s > best.score) best = { score: s, refId: ref.id };
  }
  return best;
}
