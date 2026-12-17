import { Category, Difficulty, Ingredient } from './types';

// Deterministic first-pass classification. Runs on every import so a recipe
// is filterable immediately; AI enrichment (enrich.ts) later overwrites the
// estimates (time, difficulty, nutrition) with better ones where available.

const KEYWORD_CATEGORIES: Array<[RegExp, Category]> = [
  [/\b(soup|stew|broth|chowder|bisque|borscht|borsch|ramen|pho|gazpacho|minestrone|goulash|consomm[eé]|laksa|tom yum|caldo|potage|velout[eé])\b/i, 'soup'],
  [/\bsalad\b|\bslaw\b|\btabbouleh\b|\bfattoush\b/i, 'salad'],
  [/\b(pancakes?|waffles?|omelett?e|porridge|granola|french toast|frittata|shakshuka|muesli|crepes?)\b/i, 'breakfast'],
  [/\b(bread|buns?|rolls?|focaccia|brioche|loaf|bagels?|scones?|muffins?|pizza|pretzels?)\b/i, 'baking'],
  [/\b(cake|pie|tart|cookies?|brownies?|pudding|mousse|cheesecake|ice cream|sorbet|tiramisu|trifle|crumble|meringue|pavlova|fudge|custard)\b/i, 'dessert'],
  [/\b(spaghetti|penne|lasagn[ae]|tagliatelle|fettuccine|linguine|macaroni|ravioli|gnocchi|carbonara|rigatoni|orzo|noodles?)\b/i, 'pasta'],
  [/\b(salmon|tuna|cod|haddock|prawns?|shrimps?|mackerel|sardines?|trout|crab|lobster|mussels|clams|squid|scallops?|sea bass|halibut|anchov(y|ies)|fish)\b/i, 'fish'],
  [/\b(chicken|turkey|duck|goose|quail)\b/i, 'poultry'],
  [/\b(beef|pork|lamb|veal|mutton|venison|bacon|sausages?|ham|steak|mince|goat|chorizo|brisket|ribs)\b/i, 'meat'],
];

const MEALDB_CATEGORY: Record<string, Category[]> = {
  beef: ['meat'],
  pork: ['meat'],
  lamb: ['meat'],
  goat: ['meat'],
  chicken: ['poultry', 'meat'],
  seafood: ['fish'],
  dessert: ['dessert'],
  side: ['side'],
  starter: ['starter'],
  vegan: ['vegan', 'vegetarian'],
  vegetarian: ['vegetarian'],
  breakfast: ['breakfast'],
  pasta: ['pasta'],
};

const MEAT_WORDS = /\b(chicken|turkey|duck|beef|pork|lamb|veal|bacon|sausage|ham|steak|mince|goat|chorizo|salami|pancetta|prosciutto|anchov|fish|salmon|tuna|prawn|shrimp|gelatin|lard|suet|stock cube|chicken stock|beef stock)\w*/i;
// Plant milks/butters ("coconut milk", "peanut butter") are not animal products.
const ANIMAL_WORDS = /\b(?<!(?:coconut|almond|oat|soy|soya|rice|cashew|peanut|cocoa|nut|vegan|plant) )(egg|milk|butter|cream|cheese|yog(h)?urt|honey|ghee|mayonnaise|parmesan|mozzarella|feta|ricotta|buttermilk)\w*/i;

export function classifyCategories(input: {
  title: string;
  sourceCategories?: string[];
  ingredients: Ingredient[];
}): Category[] {
  const out = new Set<Category>();
  for (const c of input.sourceCategories ?? []) {
    for (const mapped of MEALDB_CATEGORY[c.trim().toLowerCase()] ?? []) out.add(mapped);
    // schema.org recipeCategory is free text: try keyword matching on it too
    for (const [re, cat] of KEYWORD_CATEGORIES) if (re.test(c)) out.add(cat);
  }
  for (const [re, cat] of KEYWORD_CATEGORIES) if (re.test(input.title)) out.add(cat);
  if (out.has('poultry')) out.add('meat');

  // Infer vegetarian/vegan from ingredients when the source didn't say.
  const names = input.ingredients.map((i) => i.name).join(' | ');
  const hasMeat = MEAT_WORDS.test(names);
  if (hasMeat) {
    out.delete('vegetarian');
    out.delete('vegan');
  } else if (input.ingredients.length > 0 && !out.has('dessert') && !out.has('fish') && !out.has('meat')) {
    out.add('vegetarian');
    if (!ANIMAL_WORDS.test(names)) out.add('vegan');
  }
  return [...out].sort();
}

// Cuisines people in this household cook regularly. Everything else counts
// as "exotic" for the adventurous daily tier. A judgment call, tweak freely.
const FAMILIAR_CUISINES = new Set(
  [
    'american', 'british', 'english', 'canadian', 'irish', 'scottish', 'welsh', 'australian',
    'french', 'italian', 'spanish', 'portuguese', 'greek', 'german', 'austrian', 'dutch', 'belgian', 'swiss',
    'polish', 'ukrainian', 'russian', 'belarusian', 'czech', 'slovak', 'hungarian', 'croatian', 'romanian',
    'european', 'international', 'mediterranean',
  ],
);

export function isExoticCuisine(cuisine: string | null | undefined): boolean {
  if (!cuisine) return false;
  return !FAMILIAR_CUISINES.has(cuisine.trim().toLowerCase());
}

// Sums explicit durations mentioned in the method ("simmer for 25-30
// minutes", "bake 1 hour"), taking the upper bound of ranges. Returns null
// when the text mentions no durations at all, so callers can tell
// "unknown" apart from "fast".
export function minutesMentioned(steps: string[]): number | null {
  const text = steps.join(' ');
  const re = /(\d+(?:\.\d+)?)(?:\s*(?:-|–|to)\s*(\d+(?:\.\d+)?))?\s*(hours?|hrs?|minutes?|mins?)\b/gi;
  let total = 0;
  let found = false;
  for (const m of text.matchAll(re)) {
    found = true;
    const value = Number(m[2] ?? m[1]);
    total += /^h/i.test(m[3]) ? value * 60 : value;
  }
  return found ? Math.round(total) : null;
}

const HARD_TECHNIQUES = /\b(overnight|marinate for \d+ hours|proof|prove|knead|laminat|temper|deep[- ]fry|confit|sous[- ]vide|caramel|souffl[eé]|pastry|choux|ferment|smok(e|ing)|braise|bain[- ]marie|dough|stock from scratch|debone|fillet the)\w*/gi;

export function estimateTimes(input: { ingredients: Ingredient[]; steps: string[] }): {
  prepMinutes: number;
  cookMinutes: number | null;
  totalMinutes: number | null;
} {
  const prepMinutes = Math.min(45, 5 + Math.round(input.ingredients.length * 1.5));
  const cook = minutesMentioned(input.steps);
  // Cap runaway sums (e.g. "rest 12 hours" in a long braise) at 8h.
  const cookMinutes = cook === null ? null : Math.min(cook, 480);
  return { prepMinutes, cookMinutes, totalMinutes: cookMinutes === null ? null : prepMinutes + cookMinutes };
}

export function estimateDifficulty(input: {
  totalMinutes: number | null;
  ingredients: Ingredient[];
  steps: string[];
}): Difficulty {
  let score = 0;
  const n = input.ingredients.length;
  if (n >= 14) score += 2;
  else if (n >= 9) score += 1;

  const stepText = input.steps.join(' ');
  if (input.steps.length >= 9 || stepText.length > 2200) score += 2;
  else if (input.steps.length >= 5 || stepText.length > 1000) score += 1;

  const t = input.totalMinutes;
  if (t !== null) {
    if (t > 120) score += 2;
    else if (t > 45) score += 1;
    else if (t <= 25) score -= 1;
  }

  const techniques = new Set((stepText.match(HARD_TECHNIQUES) ?? []).map((s) => s.toLowerCase()));
  score += Math.min(2, techniques.size);

  if (score <= 1) return 'easy';
  if (score <= 4) return 'medium';
  return 'hard';
}

/**
 * Split a free-text method blob into clean steps: honours explicit line
 * breaks and "STEP 3"/"3." markers, drops empty/boilerplate lines, and
 * breaks a single giant paragraph into sentence groups so the site never
 * shows a wall of text.
 */
export function splitSteps(raw: string): string[] {
  const normalized = raw
    .replace(/\r/g, '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s*\b(?:step|stage)\s*\d+\s*[:.\-–]?\s*/gi, '\n')
    .replace(/(^|\n)\s*\d{1,2}\s*[.)]\s+/g, '\n')
    .replace(/(^|\n)\s*[▢•·*-]\s*/g, '\n');

  let parts = normalized
    .split(/\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 2)
    .filter((s) => !/^(enjoy!?|serve\.?|method:?|instructions:?|directions:?|done!?)$/i.test(s));

  // One long paragraph: group sentences ~2-3 per step.
  if (parts.length === 1 && parts[0].length > 400) {
    const sentences = parts[0].match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g)?.map((s) => s.trim()).filter(Boolean) ?? [parts[0]];
    const grouped: string[] = [];
    let current = '';
    for (const s of sentences) {
      if (current && (current + ' ' + s).length > 280) {
        grouped.push(current);
        current = s;
      } else {
        current = current ? `${current} ${s}` : s;
      }
    }
    if (current) grouped.push(current);
    parts = grouped;
  }
  return parts;
}
