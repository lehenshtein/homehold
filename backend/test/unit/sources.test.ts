import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { mapMeal, MealDbMeal } from '../../src/apps/recipe/sources/mealdb';
import { isoDurationToMinutes, parseRecipeHtml } from '../../src/apps/recipe/sources/jsonld';

const fixture = (name: string) => fs.readFileSync(path.join(__dirname, '..', 'fixtures', name), 'utf8');

// Recorded TheMealDB responses: the mapper's output for them is pinned as
// snapshots, so any change in how scraped recipes come out is visible in review.
describe('TheMealDB mapper', () => {
  for (const id of ['52772', '52874', '53094', '52959', '52819']) {
    it(`maps meal ${id}`, () => {
      const recipe = mapMeal(JSON.parse(fixture(`mealdb-${id}.json`)) as MealDbMeal);
      expect(recipe.title).toBeTruthy();
      expect(recipe.ingredients.length).toBeGreaterThan(2);
      expect(recipe.steps.length).toBeGreaterThan(1);
      expect(recipe.sourceUrl).toMatch(/^https?:\/\//);
      expect(recipe).toMatchSnapshot();
    });
  }
});

describe('schema.org JSON-LD parser', () => {
  it('extracts only the structured recipe from a noisy page', () => {
    const recipe = parseRecipeHtml(fixture('jsonld-page.html'), 'https://cooking.example/shakshuka?utm=x');
    expect(recipe).toMatchSnapshot();
    expect(recipe!.steps.join(' ')).not.toMatch(/grandmother|subscribe/i);
  });

  it('returns null when a page has no Recipe', () => {
    expect(parseRecipeHtml('<html><script type="application/ld+json">{"@type":"Article"}</script></html>', 'https://x.test')).toBeNull();
  });

  it('parses ISO durations', () => {
    expect(isoDurationToMinutes('PT1H30M')).toBe(90);
    expect(isoDurationToMinutes('P0DT0H45M')).toBe(45);
    expect(isoDurationToMinutes('PT0S')).toBeNull();
    expect(isoDurationToMinutes('soon')).toBeNull();
  });
});
