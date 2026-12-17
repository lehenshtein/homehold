import { Difficulty } from './types';

// Pure daily-menu selection: given candidates and recent history, pick
// 3 easy + 3 medium + 3 adventurous. Deterministic for a given day (seeded
// by the date string), so re-running the job on the same day — or the test
// suite — always yields the same nine.

export type Tier = 'easy' | 'medium' | 'adventurous';
export const TIERS: Tier[] = ['easy', 'medium', 'adventurous'];
export const PER_TIER = 3;

export interface Candidate {
  id: string;
  difficulty: Difficulty;
  exotic: boolean;
  totalMinutes: number | null;
  categories: string[];
  cuisine: string | null;
  hasImage: boolean;
  hasCalories: boolean;
  // Household taste (lib/taste.ts affinity), roughly -4..+5; 0 = neutral.
  affinity?: number;
}

export interface Pick {
  slot: number;
  tier: Tier;
  recipeId: string;
}

// mulberry32 seeded by a string hash
export function seededRandom(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function tierScore(c: Candidate, tier: Tier): number {
  // Higher = better fit. -Infinity = not eligible for this tier at all.
  const t = c.totalMinutes;
  switch (tier) {
    case 'easy':
      if (c.difficulty !== 'easy') return -Infinity;
      if (t !== null && t > 40) return -Infinity;
      return t !== null && t <= 30 ? 2 : 1;
    case 'medium':
      if (c.difficulty !== 'medium') return -Infinity;
      return c.exotic ? 0.5 : 1;
    case 'adventurous':
      if (c.difficulty === 'hard') return c.exotic ? 3 : 2;
      if (c.exotic && c.difficulty === 'medium') return 1;
      return -Infinity;
  }
}

function mainCategory(c: Candidate): string {
  const order = ['soup', 'dessert', 'fish', 'poultry', 'meat', 'pasta', 'salad', 'breakfast', 'baking', 'side', 'starter', 'vegan', 'vegetarian'];
  return order.find((o) => c.categories.includes(o)) ?? 'other';
}

/**
 * @param recentIds recipes shown in the last N days — avoided unless the
 *   catalog is too small to fill a tier without them.
 */
export function pickDaily(day: string, candidates: Candidate[], recentIds: Set<string>): Pick[] {
  const rand = seededRandom(`homehold-recipes:${day}`);
  // Stable shuffle with a random key per candidate (sorted by id first so
  // DB row order can't influence the outcome).
  const pool = [...candidates]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((c) => ({ c, r: rand() }));

  const taken = new Set<string>();
  const picks: Pick[] = [];
  let slot = 0;

  for (const tier of TIERS) {
    const ranked = pool
      .map(({ c, r }) => {
        const fit = tierScore(c, tier);
        // quality bonuses: has a photo (it's a picture-first site), has
        // nutrition; then the day's random key breaks ties.
        const quality = (c.hasImage ? 1.5 : 0) + (c.hasCalories ? 0.5 : 0);
        // Taste outweighs quality and most of the daily randomness, so a
        // "love" cuisine shows up most days without making menus identical.
        return { c, score: fit + quality + (c.affinity ?? 0) * 0.9 + r * 1.2 };
      })
      .filter((x) => Number.isFinite(x.score) && !taken.has(x.c.id))
      .sort((a, b) => b.score - a.score);

    const chosen: Candidate[] = [];
    const usedCats = new Set<string>();
    const usedCuisines = new Set<string>(); // per tier
    // Pass 1: fresh + varied (no repeated main category or cuisine within
    // the tier). Pass 2: fresh, distinct cuisines. Pass 3: fresh only. Pass 4:
    // allow repeats from recent days if the catalog is that thin.
    const passes: Array<(c: Candidate) => boolean> = [
      (c) =>
        !recentIds.has(c.id) &&
        !usedCats.has(mainCategory(c)) &&
        // never the same cuisine twice in a tier on the first pass
        (!c.cuisine || !usedCuisines.has(c.cuisine)),
      // then allow a repeated category, but still no repeated cuisine
      (c) => !recentIds.has(c.id) && (!c.cuisine || !usedCuisines.has(c.cuisine)),
      (c) => !recentIds.has(c.id),
      () => true,
    ];
    for (const accept of passes) {
      for (const { c } of ranked) {
        if (chosen.length >= PER_TIER) break;
        if (chosen.includes(c) || !accept(c)) continue;
        chosen.push(c);
        usedCats.add(mainCategory(c));
        if (c.cuisine) usedCuisines.add(c.cuisine);
      }
    }

    for (const c of chosen) {
      taken.add(c.id);
      picks.push({ slot: slot++, tier, recipeId: c.id });
    }
    // Keep slot numbering aligned to tiers (easy 0-2, medium 3-5, adv 6-8)
    // even when a tier comes up short.
    slot = (TIERS.indexOf(tier) + 1) * PER_TIER;
  }
  return picks;
}
