import { describe, expect, it } from 'vitest';
import { dishSignature, dislikePenalty, dislikeSimilarity, DislikedRef, patternMatch } from '../../src/apps/recipe/lib/dislike';
import { ingredientKeys } from '../../src/apps/recipe/lib/similarity';

const dish = (title: string, ingredientNames: string[], cuisine: string | null = null) => ({ title, cuisine, categories: [], ingredientNames });
const sig = (title: string, ing: string[]) => dishSignature(dish(title, ing));
const ref = (id: string, title: string, ing: string[]): DislikedRef => ({
  id, title, reason: null, signature: sig(title, ing), ref: { id, cuisine: null, categories: [], keys: ingredientKeys(ing) },
});

const milkSoup = ref('a', 'Milk Soup with Drop Noodles', ['whole milk', 'sugar; optional', 'eggs', 'all-purpose flour']);
const strawberryPasta = ref('b', 'Polish Strawberry Pasta with Cream', ['dried pasta', 'fresh strawberries', 'mild honey', 'sour cream']);
const score = (title: string, ing: string[]) =>
  dislikeSimilarity({ signature: sig(title, ing), ref: { cuisine: null, categories: [], keys: ingredientKeys(ing) } }, [milkSoup, strawberryPasta]).score;

describe('dish signature', () => {
  it('reads base, sweet and dairy', () => {
    expect(milkSoup.signature).toEqual({ bases: new Set(['pasta']), sweet: true, dairy: true });
    expect(sig('Buckwheat Porridge', ['buckwheat', 'milk', 'sugar'])).toMatchObject({ sweet: true, dairy: true });
  });

  it('a spoon of sugar does not make a savoury dish sweet', () => {
    expect(sig('Sweet and Sour Pork', ['pork', 'sugar', 'vinegar']).sweet).toBe(false);
    expect(sig('Sweet potato mash', ['sweet potatoes', 'butter']).sweet).toBe(false);
  });

  it('baking is not a grain dish', () => {
    expect(sig('Flapjack bars', ['oats', 'golden syrup']).bases.size).toBe(0);
    expect(sig('Arroz con Leche', ['short-grain rice', 'milk', 'sugar']).bases).toEqual(new Set(['rice']));
  });
});

describe('resemblance to "not for us" dishes', () => {
  it('sinks the same idea on another starch', () => {
    expect(score('Pasta in Sweet Cream Cheese Sauce', ['pasta', 'cream cheese', 'sugar'])).toBe(1);
    expect(score('Buckwheat with milk and sugar', ['buckwheat', 'milk', 'sugar'])).toBeGreaterThanOrEqual(0.8);
  });

  it('leaves savoury pasta, savoury kasha and desserts alone', () => {
    expect(score('Spaghetti Carbonara', ['spaghetti', 'bacon', 'eggs', 'parmesan', 'cream'])).toBeLessThan(0.45);
    expect(score('Buckwheat with Mushrooms', ['buckwheat', 'mushrooms', 'onion'])).toBeLessThan(0.45);
    expect(score('Apple Cake', ['flour', 'apples', 'sugar', 'milk'])).toBeLessThan(0.45);
  });

  it('only sweet signatures match by pattern', () => {
    expect(patternMatch(sig('Pasta bake', ['pasta', 'cheddar']), sig('Creamy pasta', ['pasta', 'cream', 'garlic']))).toBe(0);
  });

  it('the disliked recipe itself scores 1', () => {
    expect(dislikeSimilarity({ id: 'a', signature: sig('x', []), ref: { cuisine: null, categories: [], keys: new Set() } }, [milkSoup]).score).toBe(1);
  });

  it('penalty grows from the floor to 5', () => {
    expect(dislikePenalty(0.4)).toBe(0);
    expect(dislikePenalty(0.675)).toBeCloseTo(2.5, 1);
    expect(dislikePenalty(1)).toBe(5);
  });
});
