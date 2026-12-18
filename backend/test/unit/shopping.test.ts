import { describe, expect, it } from 'vitest';
import { formatItemAmount, mergeIngredients, normaliseName, shoppingQuantity } from '../../src/apps/recipe/lib/shopping';

const ing = (name: string, quantity: number | null, unit: string | null, note: string | null = null) => ({ name, quantity, unit, note });

describe('shopping list merge', () => {
  it('normalises names and plurals without mangling words', () => {
    expect(normaliseName('Fresh Tomatoes (ripe)')).toBe('tomato');
    expect(normaliseName('Onions')).toBe('onion');
    expect(normaliseName('Blueberries')).toBe('blueberry');
    expect(normaliseName('Asparagus')).toBe('asparagus');
    expect(normaliseName('Glass noodles')).toBe('glass noodle');
  });

  it('scales to the chosen servings and merges the same product across recipes', () => {
    const items = mergeIngredients([
      { title: 'Tom Yum', servings: 4, baseServings: 2, ingredients: [ing('Prawns', 200, 'g'), ing('Onion', 1, null), ing('Fish sauce', 2, 'tbsp'), ing('Salt', null, null, 'to taste')] },
      { title: 'Goulash', servings: 4, baseServings: 4, ingredients: [ing('Beef', 0.8, 'kg'), ing('Onions', 2, null), ing('Paprika', 2, 'tbsp'), ing('salt', null, null)] },
    ]);
    const find = (n: string) => items.find((i) => normaliseName(i.name) === n)!;
    expect(find('prawn')).toMatchObject({ quantity: 400, unit: 'g', recipes: ['Tom Yum'] });
    expect(find('onion')).toMatchObject({ quantity: 4, unit: null, recipes: ['Tom Yum', 'Goulash'] });
    expect(find('beef')).toMatchObject({ quantity: 800, unit: 'g' });
    expect(find('salt')).toMatchObject({ quantity: null, recipes: ['Tom Yum', 'Goulash'], note: 'to taste' });
    expect(find('fish sauce')).toMatchObject({ quantity: 4, unit: 'tbsp' });
  });

  it('adds g to kg and shows big totals in kg; different unit families stay apart', () => {
    const items = mergeIngredients([
      { title: 'A', servings: 2, baseServings: 2, ingredients: [ing('Flour', 600, 'g'), ing('Butter', 2, 'tbsp'), ing('Milk', 0.5, 'l')] },
      { title: 'B', servings: 2, baseServings: 2, ingredients: [ing('Flour', 0.5, 'kg'), ing('Butter', 100, 'g'), ing('Milk', 700, 'ml')] },
    ]);
    expect(items.filter((i) => i.name === 'Flour')).toEqual([expect.objectContaining({ quantity: 1.1, unit: 'kg' })]);
    expect(items.filter((i) => i.name === 'Butter')).toHaveLength(2);
    expect(items.find((i) => i.name === 'Milk')).toMatchObject({ quantity: 1.2, unit: 'l' });
    expect(formatItemAmount({ quantity: 1.1, unit: 'kg' })).toBe('1.1 kg');
    expect(formatItemAmount({ quantity: 4, unit: null })).toBe('4');
    expect(formatItemAmount({ quantity: null, unit: null })).toBe('');
  });

  it('rounds up to what you can buy', () => {
    expect(shoppingQuantity(0.83, 'can')).toBe(1);
    expect(shoppingQuantity(2.5, null)).toBe(3);
    expect(shoppingQuantity(0.25, null)).toBe(1);
    expect(shoppingQuantity(3, null)).toBe(3);
    expect(shoppingQuantity(3.33, 'tbsp')).toBe(3.5);
    expect(shoppingQuantity(0.1, 'tsp')).toBe(0.5);
    expect(shoppingQuantity(0.9, 'lb')).toBe(0.9);
    expect(shoppingQuantity(123.4, 'g')).toBe(123);
    const [onion] = mergeIngredients([{ title: 'A', servings: 1, baseServings: 3, ingredients: [ing('Onion', 1, null)] }]);
    expect(onion.quantity).toBe(1);
  });
});
