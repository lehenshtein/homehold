import { describe, expect, it } from 'vitest';
import { canonicalCuisine, classifySiteRecipe, parseSitemap } from '../../src/apps/recipe/sources/sites';
import type { NormalizedRecipe } from '../../src/apps/recipe/lib/types';

const base = (over: Partial<NormalizedRecipe>): NormalizedRecipe =>
  ({ source: 'web', sourceId: 'x', sourceUrl: 'https://example.com/x/', title: 'X', cuisine: null, ...over }) as NormalizedRecipe;

describe('sitemap crawler helpers', () => {
  it('parses <loc> entries, CDATA included', () => {
    const xml = '<urlset><url><loc>https://a.com/one/</loc></url><url><loc><![CDATA[https://a.com/two/]]></loc></url></urlset>';
    expect(parseSitemap(xml)).toEqual(['https://a.com/one/', 'https://a.com/two/']);
  });

  it('canonicalises cuisine names', () => {
    expect(canonicalCuisine('Russian, Ukrainian')).toBe('Ukrainian');
    expect(canonicalCuisine('polish')).toBe('Polish');
    expect(canonicalCuisine('Eastern European')).toBe('Eastern European');
    expect(canonicalCuisine('')).toBeNull();
  });

  it('slavic-scope sites keep only Slavic recipes', () => {
    const site = { scope: 'slavic' as const };
    expect(classifySiteRecipe(base({ title: 'Lemon Tart', cuisine: 'French' }), site)).toBeNull();
    expect(classifySiteRecipe(base({ title: 'Napoleon Cake', cuisine: 'European' }), site)?.cuisine).toBe('Russian');
    expect(classifySiteRecipe(base({ title: 'Easy Dumplings', cuisine: 'Polish' }), site)?.cuisine).toBe('Polish');
    expect(classifySiteRecipe(base({ title: 'Sarma (Cabbage Rolls)', cuisine: 'Croatian' }), site)?.cuisine).toBe('Croatian');
  });

  it('all-scope sites keep everything and fall back to the site cuisine', () => {
    const site = { scope: 'all' as const, defaultCuisine: 'Polish' };
    expect(classifySiteRecipe(base({ title: 'Apple Cake' }), site)?.cuisine).toBe('Polish');
    expect(classifySiteRecipe(base({ title: 'Ukrainian Borscht' }), site)?.cuisine).toBe('Ukrainian');
    expect(classifySiteRecipe(base({ title: 'Potato Babka', cuisine: 'Podlachia & Suwałki' }), site)?.cuisine).toBe('Polish');
    expect(classifySiteRecipe(base({ title: 'Kholodets', cuisine: 'Russian' }), site)?.cuisine).toBe('Russian');
  });
});
