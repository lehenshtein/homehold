import { describe, expect, it } from 'vitest';
import {
  classifyCategories, estimateDifficulty, estimateTimes, isExoticCuisine, minutesMentioned, splitSteps,
} from '../../src/apps/recipe/lib/classify';

const ing = (...names: string[]) => names.map((name) => ({ name, quantity: 1, unit: null, note: null }));

describe('classifyCategories', () => {
  it('maps source categories and title keywords', () => {
    expect(classifyCategories({ title: 'Chicken Noodle Soup', sourceCategories: ['Chicken'], ingredients: ing('Chicken', 'Noodles') }))
      .toEqual(['meat', 'pasta', 'poultry', 'soup']);
    expect(classifyCategories({ title: 'Baked salmon', sourceCategories: ['Seafood'], ingredients: ing('Salmon') })).toEqual(['fish']);
  });

  it('infers vegetarian / vegan from ingredients', () => {
    expect(classifyCategories({ title: 'Lentil curry', ingredients: ing('Lentils', 'Onion', 'Coconut milk') })).toEqual(['vegan', 'vegetarian']);
    expect(classifyCategories({ title: 'Satay', ingredients: ing('Tofu', 'Peanut butter') })).toEqual(['vegan', 'vegetarian']);
    expect(classifyCategories({ title: 'Cheese omelette', ingredients: ing('Eggs', 'Cheddar cheese') })).toEqual(['breakfast', 'vegetarian']);
    expect(classifyCategories({ title: 'Stew', sourceCategories: ['Vegetarian'], ingredients: ing('Beef stock') })).toEqual(['soup']);
  });
});

describe('time & difficulty', () => {
  it('sums durations, taking range upper bounds', () => {
    expect(minutesMentioned(['Simmer for 25 to 30 minutes.', 'Bake 1 hour.', 'Rest 5 mins'])).toBe(95);
    expect(minutesMentioned(['Mix everything.'])).toBeNull();
  });

  it('estimates times from ingredients and method', () => {
    expect(estimateTimes({ ingredients: ing('a', 'b', 'c', 'd'), steps: ['Fry for 10 minutes.'] }))
      .toEqual({ prepMinutes: 11, cookMinutes: 10, totalMinutes: 21 });
  });

  it('grades difficulty', () => {
    expect(estimateDifficulty({ totalMinutes: 15, ingredients: ing('a', 'b', 'c'), steps: ['Mix.', 'Serve.'] })).toBe('easy');
    const long = Array.from({ length: 10 }, (_, i) => `Step ${i}: knead the dough, then proof overnight and laminate the pastry.`);
    expect(estimateDifficulty({ totalMinutes: 300, ingredients: ing(...'abcdefghijklmno'.split('')), steps: long })).toBe('hard');
  });

  it('flags exotic cuisines', () => {
    expect(isExoticCuisine('Italian')).toBe(false);
    expect(isExoticCuisine('Ethiopian')).toBe(true);
    expect(isExoticCuisine(null)).toBe(false);
  });
});

describe('splitSteps', () => {
  it('splits on line breaks and STEP markers, dropping boilerplate', () => {
    expect(splitSteps('STEP 1\r\nPreheat oven.\r\n\r\nSTEP 2\r\nBake.\r\nEnjoy!')).toEqual(['Preheat oven.', 'Bake.']);
    expect(splitSteps('1. Chop onions.\n2. Fry them.')).toEqual(['Chop onions.', 'Fry them.']);
  });

  it('breaks a wall of text into readable steps', () => {
    const blob = Array.from({ length: 12 }, (_, i) => `Do thing number ${i} carefully and patiently until done.`).join(' ');
    const steps = splitSteps(blob);
    expect(steps.length).toBeGreaterThan(2);
    expect(steps.every((s) => s.length <= 300)).toBe(true);
  });
});
