import { describe, expect, it } from 'vitest';
import { affinity, cuisineLevel, describeTaste, isExcluded, sanitizeTaste, DEFAULT_TASTE } from '../../src/apps/recipe/lib/taste';
import { bestSimilarity, ingredientKeys, similarity } from '../../src/apps/recipe/lib/similarity';
import { Candidate, pickDaily } from '../../src/apps/recipe/lib/daily';

const r = (cuisine: string | null, categories: string[] = [], ingredientNames: string[] = []) => ({ cuisine, categories, ingredientNames });

describe('taste profile', () => {
  it('defaults to loving Slavic cuisines', () => {
    expect(cuisineLevel(DEFAULT_TASTE, 'Ukrainian')).toBe(2);
    expect(cuisineLevel(DEFAULT_TASTE, 'Polish')).toBe(2);
    expect(cuisineLevel(DEFAULT_TASTE, 'Thai')).toBe(0);
  });

  it('a specific cuisine overrides its group', () => {
    const p = sanitizeTaste({ cuisineWeights: { 'group:slavic': 2, Russian: -1 } });
    expect(cuisineLevel(p, 'Russian')).toBe(-1);
    expect(cuisineLevel(p, 'Czech')).toBe(2);
  });

  it('sanitizes input', () => {
    const p = sanitizeTaste({
      cuisineWeights: { 'group:nope': 2, Thai: 7, Greek: 0, French: -9 } as Record<string, number>,
      lovedIngredients: ['  Dill ', 'dill', 'x', 'Sour Cream'],
      notes: 'a'.repeat(5000),
    });
    expect(p.cuisineWeights).toEqual({ Thai: 2, French: -3 });
    expect(p.lovedIngredients).toEqual(['dill', 'sour cream']);
    expect(p.notes).toHaveLength(1000);
  });

  it('scores: loved cuisine > neutral > disliked; ingredients nudge', () => {
    const p = sanitizeTaste({ cuisineWeights: { 'group:slavic': 2, Thai: -1 }, lovedIngredients: ['dill', 'beetroot'], categoryWeights: { soup: 1 } });
    const borscht = affinity(r('Ukrainian', ['soup'], ['Beetroot', 'Fresh dill', 'Potatoes']), p);
    const pasta = affinity(r('Italian', ['pasta'], ['Spaghetti']), p);
    const curry = affinity(r('Thai', [], ['Coconut milk']), p);
    expect(borscht).toBeGreaterThan(pasta);
    expect(pasta).toBeGreaterThan(curry);
    expect(affinity(r('Italian', [], ['pickled cucumber']), p)).toBe(0); // "dill" must not match inside "pickled"
  });

  it('excludes never-cuisines, never-types and avoided ingredients', () => {
    const p = sanitizeTaste({ cuisineWeights: { Japanese: -3 }, categoryWeights: { dessert: -3 }, avoidIngredients: ['coriander'] });
    expect(isExcluded(r('Japanese'), p)).toBe(true);
    expect(isExcluded(r('French', ['dessert']), p)).toBe(true);
    expect(isExcluded(r('Mexican', [], ['Fresh Coriander leaves']), p)).toBe(true);
    expect(isExcluded(r('Mexican', [], ['Lime']), p)).toBe(false);
  });

  it('describes taste for the AI', () => {
    const text = describeTaste(sanitizeTaste({ cuisineWeights: { 'group:slavic': 2 }, avoidIngredients: ['mushrooms'], notes: 'Not too spicy' }), ['Syrniki']);
    expect(text).toContain('Loves: Slavic cuisines');
    expect(text).toContain('Must avoid ingredients: mushrooms');
    expect(text).toContain('Not too spicy');
    expect(text).toContain('Syrniki');
  });
});

describe('similarity to our own recipes', () => {
  const ours = { id: 'own1', cuisine: 'Ukrainian', categories: ['soup'], keys: ingredientKeys(['Beetroot', 'Cabbage', 'Potatoes', 'Carrots', 'Fresh dill', 'Salt', 'Water']) };

  it('ignores staples and normalizes plurals', () => {
    expect([...ingredientKeys(['2 Red Onions', 'Salt', 'Tomatoes', 'finely chopped Parsley'])].sort()).toEqual(['parsley', 'red onion', 'tomato']);
  });

  it('a similar soup beats an unrelated dish', () => {
    const shchi = { cuisine: 'Russian', categories: ['soup'], keys: ingredientKeys(['Cabbage', 'Potato', 'Carrot', 'Dill', 'Beef']) };
    const tiramisu = { cuisine: 'Italian', categories: ['dessert'], keys: ingredientKeys(['Mascarpone', 'Coffee', 'Ladyfingers']) };
    expect(similarity(shchi, ours)).toBeGreaterThan(0.4);
    expect(similarity(tiramisu, ours)).toBe(0);
  });

  it('never matches a recipe against itself', () => {
    expect(bestSimilarity(ours, [ours]).score).toBe(0);
  });
});

describe('daily picker with affinity', () => {
  it('loved recipes win most slots, while tiers and variety hold', () => {
    const cands: Candidate[] = Array.from({ length: 60 }, (_, i) => ({
      id: `r${String(i).padStart(2, '0')}`,
      difficulty: (['easy', 'medium', 'hard'] as const)[i % 3],
      exotic: i % 5 === 0,
      totalMinutes: 25,
      categories: [['soup', 'meat', 'fish', 'pasta', 'salad', 'baking'][i % 6]],
      cuisine: i < 18 ? ['Ukrainian', 'Polish', 'Czech'][i % 3] : `Other${i}`,
      hasImage: true,
      hasCalories: true,
      affinity: i < 18 ? 2.4 : 0,
    }));
    let loved = 0;
    for (const day of ['2027-01-01', '2027-01-02', '2027-01-03']) {
      const picks = pickDaily(day, cands, new Set());
      loved += picks.filter((p) => Number(p.recipeId.slice(1)) < 18).length;
      // never the same cuisine twice within a tier
      for (const tier of ['easy', 'medium']) {
        const cs = picks.filter((p) => p.tier === tier).map((p) => cands.find((c) => c.id === p.recipeId)!.cuisine);
        expect(new Set(cs).size).toBe(cs.length);
      }
    }
    expect(loved).toBeGreaterThanOrEqual(12); // of 27 slots, Slavic is only 18/60 of the catalog
  });
});
