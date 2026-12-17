// The household taste profile ("Our taste" page) and the pure scoring that
// turns it into an affinity number per recipe. One shared profile for the
// whole household: the daily nine is shared too.
//
// Weights are levels: -3 never (excluded from the daily menu), -1 less,
// 0 neutral, 1 more, 2 love.

export const LEVELS = [-3, -1, 0, 1, 2] as const;
export type Level = (typeof LEVELS)[number];

export const CUISINE_GROUPS: Record<string, { label: string; cuisines: string[] }> = {
  slavic: {
    label: 'Slavic',
    cuisines: ['Ukrainian', 'Polish', 'Russian', 'Belarusian', 'Czech', 'Slovak', 'Croatian', 'Serbian', 'Bulgarian', 'Slovene', 'Slovenian', 'Macedonian', 'Bosnian, Herzegovinian', 'Montenegrin'],
  },
  caucasus_baltic: {
    label: 'Caucasus & Baltic',
    cuisines: ['Georgian', 'Armenian', 'Azerbaijani', 'Lithuanian', 'Latvian', 'Estonian', 'Moldovan', 'Romanian', 'Hungarian'],
  },
  mediterranean: {
    label: 'Mediterranean',
    cuisines: ['Italian', 'Greek', 'Spanish', 'Portuguese', 'French', 'Maltese', 'Cypriot', 'Croatian', 'Turkish'],
  },
  middle_eastern: {
    label: 'Middle Eastern',
    cuisines: ['Lebanese', 'Syrian', 'Israeli', 'Palestinian', 'Jordanian', 'Iranian', 'Iraqi', 'Egyptian', 'Moroccan', 'Tunisian', 'Algerian', 'Saudi Arabian', 'Emirati', 'Yemeni', 'Omani', 'Kuwaiti', 'Qatari', 'Bahraini', 'Middle Eastern'],
  },
  asian: {
    label: 'Asian',
    cuisines: ['Chinese', 'Japanese', 'Thai', 'Vietnamese', 'Korean', 'South Korean', 'Indian', 'Indonesian', 'Malaysian', 'Filipino', 'Singaporean', 'Taiwanese', 'Sri Lankan', 'Nepalese', 'Bangladeshi', 'Pakistani', 'Burmese', 'Cambodian', 'Laotian', 'Mongolian'],
  },
  latin: {
    label: 'Latin American',
    cuisines: ['Mexican', 'Peruvian', 'Brazilian', 'Argentine', 'Colombian', 'Venezuelan', 'Chilean', 'Cuban', 'Jamaican', 'Ecuadorean', 'Bolivian', 'Uruguayan', 'Paraguayan', 'Puerto Rican', 'Dominican', 'Guatemalan', 'Salvadoran', 'Honduran', 'Nicaraguan', 'Costa Rican', 'Panamanian'],
  },
};

export interface TasteProfileData {
  // Keys: a cuisine name ("Ukrainian") or "group:<id>" ("group:slavic").
  // A specific cuisine's own level wins over its group's.
  cuisineWeights: Record<string, number>;
  categoryWeights: Record<string, number>;
  lovedIngredients: string[];
  avoidIngredients: string[];
  notes: string;
}

export const DEFAULT_TASTE: TasteProfileData = {
  cuisineWeights: { 'group:slavic': 2 },
  categoryWeights: {},
  lovedIngredients: [],
  avoidIngredients: [],
  notes: '',
};

export function clampLevel(v: unknown): Level {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return 0;
  if (n <= -2) return -3;
  if (n >= 2) return 2;
  return n as Level;
}

/** Clean and bound a profile coming from the API. */
export function sanitizeTaste(input: Partial<TasteProfileData>): TasteProfileData {
  const weights = (obj: unknown, allowKey: (k: string) => boolean) => {
    const out: Record<string, number> = {};
    if (obj && typeof obj === 'object') {
      for (const [k, v] of Object.entries(obj as Record<string, unknown>).slice(0, 200)) {
        const key = k.trim().slice(0, 60);
        const level = clampLevel(v);
        if (key && allowKey(key) && level !== 0) out[key] = level;
      }
    }
    return out;
  };
  const words = (list: unknown) =>
    [...new Set((Array.isArray(list) ? list : []).map((w) => String(w).trim().toLowerCase().slice(0, 40)).filter((w) => w.length >= 2))].slice(0, 40);

  return {
    cuisineWeights: weights(input.cuisineWeights, (k) => !k.startsWith('group:') || k.slice(6) in CUISINE_GROUPS),
    categoryWeights: weights(input.categoryWeights, () => true),
    lovedIngredients: words(input.lovedIngredients),
    avoidIngredients: words(input.avoidIngredients),
    notes: String(input.notes ?? '').trim().slice(0, 1000),
  };
}

export function cuisineLevel(profile: TasteProfileData, cuisine: string | null): number {
  if (!cuisine) return 0;
  if (profile.cuisineWeights[cuisine] !== undefined) return profile.cuisineWeights[cuisine];
  let best: number | null = null;
  for (const [id, group] of Object.entries(CUISINE_GROUPS)) {
    const w = profile.cuisineWeights[`group:${id}`];
    if (w !== undefined && group.cuisines.includes(cuisine)) best = best === null ? w : Math.max(best, w);
  }
  return best ?? 0;
}

export interface ScorableRecipe {
  cuisine: string | null;
  categories: string[];
  ingredientNames: string[];
}

function mentions(names: string[], word: string): boolean {
  // whole-word-ish, so "dill" doesn't match "pickled" but "dill" matches "fresh dill"
  const re = new RegExp(`(^|[^a-z])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i');
  return names.some((n) => re.test(n));
}

/** True if the household never wants to see this recipe in the daily menu. */
export function isExcluded(r: ScorableRecipe, profile: TasteProfileData): boolean {
  if (cuisineLevel(profile, r.cuisine) <= -3) return true;
  if (r.categories.some((c) => (profile.categoryWeights[c] ?? 0) <= -3)) return true;
  return profile.avoidIngredients.some((w) => mentions(r.ingredientNames, w));
}

/**
 * Affinity, roughly -4..+5. Cuisine dominates; categories, loved
 * ingredients and what the household already favourited nudge it.
 * `favoriteCuisines` = how many favourited recipes per cuisine.
 */
export function affinity(r: ScorableRecipe, profile: TasteProfileData, favoriteCuisines: Map<string, number> = new Map()): number {
  let score = cuisineLevel(profile, r.cuisine) * 1.2;

  const catLevels = r.categories.map((c) => profile.categoryWeights[c] ?? 0).filter((w) => w !== 0);
  if (catLevels.length) score += Math.max(-2, Math.min(2, catLevels.reduce((a, b) => a + b, 0) / catLevels.length));

  const loved = profile.lovedIngredients.filter((w) => mentions(r.ingredientNames, w)).length;
  score += Math.min(1.5, loved * 0.5);

  if (r.cuisine) score += Math.min(1, (favoriteCuisines.get(r.cuisine) ?? 0) * 0.25);
  return Math.round(score * 100) / 100;
}

/** Plain-language summary for the AI prompts. Empty string if neutral. */
export function describeTaste(profile: TasteProfileData, favoriteTitles: string[] = []): string {
  const lines: string[] = [];
  const label = (k: string) => (k.startsWith('group:') ? `${CUISINE_GROUPS[k.slice(6)]?.label ?? k} cuisines` : k);
  const byLevel = (level: number) => Object.entries(profile.cuisineWeights).filter(([, w]) => w === level).map(([k]) => label(k));
  const love = byLevel(2);
  const more = byLevel(1);
  const less = byLevel(-1);
  const never = byLevel(-3);
  if (love.length) lines.push(`Loves: ${love.join(', ')} (prefer these strongly).`);
  if (more.length) lines.push(`Likes: ${more.join(', ')}.`);
  if (less.length) lines.push(`Less keen on: ${less.join(', ')}.`);
  if (never.length) lines.push(`Never: ${never.join(', ')}.`);
  const cats = (pred: (w: number) => boolean) => Object.entries(profile.categoryWeights).filter(([, w]) => pred(w)).map(([k]) => k);
  if (cats((w) => w > 0).length) lines.push(`Enjoys dish types: ${cats((w) => w > 0).join(', ')}.`);
  if (cats((w) => w < 0).length) lines.push(`Fewer/no: ${cats((w) => w < 0).join(', ')}.`);
  if (profile.lovedIngredients.length) lines.push(`Favourite ingredients: ${profile.lovedIngredients.join(', ')}.`);
  if (profile.avoidIngredients.length) lines.push(`Must avoid ingredients: ${profile.avoidIngredients.join(', ')}.`);
  if (profile.notes) lines.push(`In their own words: ${profile.notes}`);
  if (favoriteTitles.length) lines.push(`Recipes they saved as favourites: ${favoriteTitles.slice(0, 25).join('; ')}.`);
  return lines.join('\n');
}
