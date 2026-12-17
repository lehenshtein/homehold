import { describe, expect, it } from 'vitest';
import { Candidate, pickDaily } from '../../src/apps/recipe/lib/daily';

function catalog(): Candidate[] {
  const out: Candidate[] = [];
  const cats = ['soup', 'meat', 'fish', 'dessert', 'pasta', 'salad'];
  const cuisines = ['Thai', 'Ethiopian', 'Peruvian', 'Japanese', 'Italian', 'British'];
  for (let i = 0; i < 60; i++) {
    out.push({
      id: `r${String(i).padStart(2, '0')}`,
      difficulty: (['easy', 'medium', 'hard'] as const)[i % 3],
      exotic: i % 2 === 0,
      totalMinutes: i % 3 === 0 ? 20 : 60 + i,
      categories: [cats[i % cats.length]],
      cuisine: cuisines[i % cuisines.length],
      hasImage: true,
      hasCalories: i % 4 !== 0,
    });
  }
  return out;
}

describe('pickDaily', () => {
  it('picks 3 easy + 3 medium + 3 adventurous, all distinct', () => {
    const picks = pickDaily('2026-12-17', catalog(), new Set());
    expect(picks.map((p) => p.tier)).toEqual(['easy', 'easy', 'easy', 'medium', 'medium', 'medium', 'adventurous', 'adventurous', 'adventurous']);
    expect(picks.map((p) => p.slot)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(new Set(picks.map((p) => p.recipeId)).size).toBe(9);
    const byId = new Map(catalog().map((c) => [c.id, c]));
    for (const p of picks) {
      const c = byId.get(p.recipeId)!;
      if (p.tier === 'easy') expect(c.difficulty).toBe('easy');
      if (p.tier === 'medium') expect(c.difficulty).toBe('medium');
      if (p.tier === 'adventurous') expect(c.difficulty === 'hard' || c.exotic).toBe(true);
    }
  });

  it('is deterministic per day and varies across days', () => {
    const a = pickDaily('2026-12-17', catalog(), new Set());
    expect(pickDaily('2026-12-17', [...catalog()].reverse(), new Set())).toEqual(a);
    expect(pickDaily('2026-12-18', catalog(), new Set())).not.toEqual(a);
  });

  it('avoids recently shown recipes while it can', () => {
    const first = pickDaily('2026-12-17', catalog(), new Set());
    const recent = new Set(first.map((p) => p.recipeId));
    const next = pickDaily('2026-12-17', catalog(), recent);
    expect(next.some((p) => recent.has(p.recipeId))).toBe(false);
  });

  it('still fills from recent recipes when the catalog is tiny', () => {
    const tiny = catalog().slice(0, 9);
    const picks = pickDaily('2026-12-17', tiny, new Set(tiny.map((c) => c.id)));
    expect(picks.length).toBeGreaterThanOrEqual(6);
  });
});
