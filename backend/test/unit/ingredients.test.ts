import { describe, expect, it } from 'vitest';
import { parseIngredientLine, parseMeasure, splitNameNote } from '../../src/apps/recipe/lib/ingredients';

describe('parseMeasure (TheMealDB style)', () => {
  it.each([
    ['200g', 200, null, 'g', null],
    ['3  tablespoons', 3, null, 'tbsp', null],
    ['1 1/2 cups', 1.5, null, 'cup', null],
    ['½ tsp', 0.5, null, 'tsp', null],
    ['1½ tbs', 1.5, null, 'tbsp', null],
    ['2-3 cloves', 2, 3, 'clove', null],
    ['4 large', 4, null, 'large', null],
    ['1', 1, null, null, null],
    ['1 (400g) can', 1, null, null, '(400g) can'],
    ['0,5 l', 0.5, null, 'l', null],
  ])('%s', (measure, quantity, quantityMax, unit, note) => {
    expect(parseMeasure('X', measure)).toEqual({ name: 'X', quantity, quantityMax, unit, note });
  });

  it('keeps unscalable measures verbatim', () => {
    expect(parseMeasure('Salt', 'Pinch')).toEqual({ name: 'Salt', quantity: null, quantityMax: null, unit: null, note: 'Pinch' });
    expect(parseMeasure('Lemon', 'Juice of 1')).toMatchObject({ quantity: null, note: 'Juice of 1' });
    expect(parseMeasure('Pepper', ' ')).toMatchObject({ quantity: null, note: null });
  });
});

describe('parseIngredientLine (schema.org style)', () => {
  it('splits quantity, unit, name and note', () => {
    expect(parseIngredientLine('2 tbsp olive oil')).toMatchObject({ quantity: 2, unit: 'tbsp', name: 'olive oil', note: null });
    expect(parseIngredientLine('1 1/2 cups plain flour, sifted')).toMatchObject({ quantity: 1.5, unit: 'cup', name: 'plain flour', note: 'sifted' });
    expect(parseIngredientLine('⅓ cup smooth tahini*')).toMatchObject({ quantity: 0.333, unit: 'cup', name: 'smooth tahini' });
    expect(parseIngredientLine('3 eggs')).toMatchObject({ quantity: 3, unit: null, name: 'eggs' });
    expect(parseIngredientLine('500 g of minced beef')).toMatchObject({ quantity: 500, unit: 'g', name: 'minced beef' });
  });

  it('strips budget-blog price tags and moves parentheticals to the note', () => {
    expect(parseIngredientLine('1 lb. chicken breast (boneless & skinless, $2.57**)')).toMatchObject({
      quantity: 1, unit: 'lb', name: 'chicken breast', note: 'boneless & skinless',
    });
    expect(parseIngredientLine('1 Tbsp olive oil ($0.18*)')).toMatchObject({ name: 'olive oil', note: null });
  });

  it('leaves lines without a number unscalable', () => {
    expect(parseIngredientLine('Salt and pepper, to taste')).toEqual({
      name: 'Salt and pepper', quantity: null, quantityMax: null, unit: null, note: 'to taste',
    });
  });

  it('decodes HTML entities', () => {
    expect(parseIngredientLine('2 cups m&amp;ms').name).toBe('m&ms');
  });
});

describe('splitNameNote', () => {
  it('handles nested notes', () => {
    expect(splitNameNote('yellow onion (diced, $0.95)')).toEqual({ name: 'yellow onion', note: 'diced' });
  });
});

describe('multipack lines', () => {
  it('reads "2 x 400g cans" as 2 cans with the size as a note', () => {
    expect(parseIngredientLine('2 x 400g cans chopped tomatoes')).toEqual({
      name: 'chopped tomatoes', quantity: 2, quantityMax: null, unit: 'can', note: '400g',
    });
  });
});
