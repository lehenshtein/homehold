import { describe, expect, it } from 'vitest';
import { formatAmount, formatQuantity, scaleFactor, scaleIngredient } from './scale';

const ing = (quantity: number | null, unit: string | null, quantityMax: number | null = null) => ({ name: 'x', quantity, quantityMax, unit, note: null });

describe('formatQuantity', () => {
  it('uses kitchen fractions for spoons, cups and counts', () => {
    expect(formatQuantity(0.5, 'cup')).toBe('½');
    expect(formatQuantity(1.5, 'tbsp')).toBe('1½');
    expect(formatQuantity(0.333, 'cup')).toBe('⅓');
    expect(formatQuantity(2.97, null)).toBe('3');
    expect(formatQuantity(0.05, 'tsp')).toBe('⅛');
  });

  it('rounds metric sensibly', () => {
    expect(formatQuantity(333.33, 'g')).toBe('335');
    expect(formatQuantity(12.4, 'ml')).toBe('12');
    expect(formatQuantity(1.25, 'kg')).toBe('1.25');
    expect(formatQuantity(2.5, 'g')).toBe('2.5');
  });
});

describe('scaling', () => {
  it('scales quantity and range together', () => {
    const scaled = scaleIngredient(ing(2, 'clove', 3), scaleFactor(4, 6));
    expect(formatAmount(scaled)).toBe('3–4½ cloves');
  });

  it('never touches unscalable entries', () => {
    expect(scaleIngredient(ing(null, null), 3)).toEqual(ing(null, null));
    expect(formatAmount(ing(null, null))).toBe('');
  });

  it('pluralizes only when more than one', () => {
    expect(formatAmount(ing(1, 'cup'))).toBe('1 cup');
    expect(formatAmount(ing(2, 'cup'))).toBe('2 cups');
    expect(formatAmount(ing(200, 'g'))).toBe('200 g');
    expect(formatAmount(ing(2, 'tbsp'))).toBe('2 tbsp');
  });
});
