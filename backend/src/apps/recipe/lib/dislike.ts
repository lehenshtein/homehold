// "Not for us": recipes the household marked as bad, and how strongly any
// other recipe resembles one of them. Pure functions, unit-tested.
//
// Shared key ingredients (lib/similarity.ts) miss the point of most bad
// dishes: "milk soup with noodles" and "pasta with strawberries and sugar"
// share almost nothing once staples are dropped, yet they are the same idea:
// a SWEET dish on a PASTA/GRAIN base, often with MILK. So each recipe also
// gets a small signature (base, sweet, dairy), and a disliked recipe's
// signature is matched on its own terms: how much of what defines the bad
// dish does the candidate have? Carbonara (pasta + cream, savoury) keeps
// most of its score; sweet cream-cheese pasta or sugary buckwheat with milk
// do not.

import { Reference, similarity } from './similarity';

export interface DishInput {
  title?: string | null;
  cuisine: string | null;
  categories: string[];
  ingredientNames: string[];
}

export interface DishSignature {
  /** Specific starch bases: pasta, buckwheat, rice, oats, semolina, ... */
  bases: Set<string>;
  sweet: boolean;
  dairy: boolean;
}

const BASES: Array<[string, RegExp]> = [
  ['pasta', /\b(pasta|noodles?|vermicelli|macaroni|spaghetti|tagliatelle|penne|fusilli|farfalle|linguine|fettuccine|lokshyna|kluski|lazanki|orzo)\b/],
  ['buckwheat', /\b(buckwheat|kasha|grechka|hrechka)\b/],
  ['rice', /\b(rice|arroz|risotto)\b(?! (vinegar|wine|paper|flour))/],
  ['oats', /\b(oats?|oatmeal|porridge)\b/],
  ['semolina', /\b(semolina|manna)\b/],
  ['millet', /\b(millet|pshono)\b/],
  ['barley', /\b(barley|pearl barley)\b/],
  ['couscous', /\b(couscous|bulgur)\b/],
];

const SWEET = /\b(sugar|honey|jam|syrup|vanilla|condensed milk|chocolate|cocoa|caramel|raisins?|strawberr\w*|raspberr\w*|blueberr\w*|cherr\w*|apples?|bananas?|peach\w*|apricots?|plums?|sweet)\b/;
// "sweet" that isn't dessert-sweet
const NOT_SWEET = /\bsweet (potato\w*|chill?i\w*|peppers?|paprika|onions?|corn|and sour)\b|\bsweetcorn\b/g;
// Any of these means a savoury dish, even with a spoon of sugar in it.
const SAVOURY = /\b(meat|chicken|beef|pork|bacon|ham|sausages?|lamb|turkey|duck|fish|salmon|tuna|cod|prawns?|shrimps?|anchov\w*|onions?|garlic|shallots?|leeks?|mushrooms?|parmesan|cheddar|stock|broth|soy sauce|tomato\w*|chorizo|salami)\b/;
const DAIRY = /\b(milk|cream|kefir|yogh?urt|cottage cheese|farmer'?s cheese|ricotta|quark|tvorog|cream cheese|mascarpone)\b/;

// The starch is what the dish *is* only when the title says so ("Milk Soup
// with Drop Noodles", "Buckwheat Porridge"); a porridge/pudding title also
// takes its grain from the ingredients ("Arroz con Leche"). Baking never
// counts: oats in a flapjack or semolina in a cake don't make a grain dish.
const GRAIN_DISH = /\b(porridge|kasha|pudding|grits|congee|kheer|leche|gr[øo]d|gr[øo]t|kutia|kutya)\b/;
const BAKING = /\b(cakes?|biscuits?|cookies?|bread|tarts?|pancakes?|poffertjes|crepes?|muffins?|bars?|squares?|flapjacks?|crumble|pies?|buns?|crisp(y|ies)?|kuih|mamoul|syrniki|fritters?|waffles?|scones?|loaf)\b/;

function basesIn(text: string): Set<string> {
  const out = new Set<string>();
  for (const [name, re] of BASES) if (re.test(text)) out.add(name);
  return out;
}

export function dishSignature(r: DishInput): DishSignature {
  const title = (r.title ?? '').toLowerCase();
  const text = [title, ...r.ingredientNames].join(' \n ').toLowerCase();
  const bases = BAKING.test(title) ? new Set<string>() : basesIn(title);
  if (bases.size === 0 && GRAIN_DISH.test(title) && !BAKING.test(title)) for (const b of basesIn(text)) bases.add(b);
  const sweetText = text.replace(NOT_SWEET, ' ');
  return {
    bases,
    sweet: SWEET.test(sweetText) && !SAVOURY.test(text),
    dairy: DAIRY.test(text),
  };
}

// Weights of what defines a disliked dish.
const W_BASE = 1;
const W_BASE_FAMILY = 0.7; // a different starch (pasta vs buckwheat) still counts mostly
const W_SWEET = 2;
const W_DAIRY = 0.5;

/**
 * How much of the disliked dish's signature the candidate carries, 0..1.
 * Only for sweet dishes: a savoury dislike ("pasta with cream") must not
 * sink every pasta dish, so those are left to ingredient similarity.
 */
export function patternMatch(candidate: DishSignature, disliked: DishSignature): number {
  if (!disliked.sweet) return 0;
  const hasBase = disliked.bases.size > 0;
  const total = (hasBase ? W_BASE : 0) + W_SWEET + (disliked.dairy ? W_DAIRY : 0);
  let got = 0;
  let baseOk = !hasBase;
  if (hasBase) {
    if ([...disliked.bases].some((b) => candidate.bases.has(b))) { got += W_BASE; baseOk = true; }
    else if (candidate.bases.size > 0) { got += W_BASE_FAMILY; baseOk = true; }
  }
  if (candidate.sweet) got += W_SWEET;
  if (disliked.dairy && candidate.dairy) got += W_DAIRY;
  const score = got / total;
  // Sweet without the base is just a dessert, which is fine.
  return baseOk ? score : score * 0.3;
}

export interface DislikedRef {
  id: string;
  title: string;
  reason: string | null;
  signature: DishSignature;
  ref: Reference;
}

/** Strongest resemblance to any disliked recipe, 0..1 (1 = it is one). */
export function dislikeSimilarity(
  candidate: { id?: string; signature: DishSignature; ref: Omit<Reference, 'id'> },
  disliked: DislikedRef[],
): { score: number; refId: string | null } {
  let best = { score: 0, refId: null as string | null };
  for (const d of disliked) {
    const s = candidate.id && candidate.id === d.id ? 1 : Math.max(patternMatch(candidate.signature, d.signature), similarity(candidate.ref, d.ref));
    if (s > best.score) best = { score: s, refId: d.id };
  }
  return best;
}

/** Below this nothing happens; at EXCLUDE the dish leaves the daily menu. */
export const DISLIKE_FLOOR = 0.45;
export const DISLIKE_EXCLUDE = 0.8;
const MAX_PENALTY = 5;

/** Affinity penalty (subtract it): 0 at the floor, up to 5 for a twin. */
export function dislikePenalty(score: number): number {
  if (score <= DISLIKE_FLOOR) return 0;
  return Math.round(Math.min(MAX_PENALTY, (MAX_PENALTY * (score - DISLIKE_FLOOR)) / (0.9 - DISLIKE_FLOOR)) * 100) / 100;
}

export function describeSignature(s: DishSignature): string {
  const parts = [s.sweet ? 'sweet' : null, s.dairy ? 'with milk/cream' : null, s.bases.size ? `on ${[...s.bases].join('/')}` : null].filter(Boolean);
  return parts.join(', ');
}
