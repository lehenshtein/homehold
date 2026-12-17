import { describe, expect, it } from 'vitest';
import { fetchMealById, mapMeal } from '../../src/apps/recipe/sources/mealdb';
import { fetchRecipeFromUrl } from '../../src/apps/recipe/sources/jsonld';

// Real network. Run before deploying scraper changes, or when the nightly
// scrape reports failures: `npm run test:live`. Sites change their markup
// — a failure here means a source needs attention, not that the code broke.
describe('live sources', () => {
  it('TheMealDB answers and maps', async () => {
    const meal = await fetchMealById('52772');
    expect(meal).toBeTruthy();
    const r = mapMeal(meal!);
    expect(r.ingredients.length).toBeGreaterThan(3);
    expect(r.image).toMatch(/^https:/);
  });

  it.each([
    'https://www.bbcgoodfood.com/recipes/easy-pancakes',
    'https://www.loveandlemons.com/hummus-recipe/',
    'https://www.budgetbytes.com/one-pot-creamy-cajun-chicken-pasta/',
  ])('schema.org import: %s', async (url) => {
    const r = await fetchRecipeFromUrl(url);
    expect(r).toBeTruthy();
    expect(r!.ingredients.length).toBeGreaterThan(3);
    expect(r!.steps.length).toBeGreaterThan(1);
    expect(r!.ingredients.every((i) => !/\$\d/.test(i.name))).toBe(true);
  });
});
