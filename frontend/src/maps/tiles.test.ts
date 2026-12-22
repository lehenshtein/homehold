import { describe, expect, it } from 'vitest';
import { patternDefs, THEMES, TILES, tileById } from './tiles';

const PAINT = /^(var\(--(ink|shade|paper)\)|none|url\(#[a-z0-9-]+\))$/;

function paints(markup: string): string[] {
  return [...markup.matchAll(/\b(fill|stroke)="([^"]*)"/g)].map((m) => m[2]);
}

describe('tile catalogue', () => {
  it('ids are unique and resolvable', () => {
    const ids = TILES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(tileById(id)?.id).toBe(id);
    expect(tileById('nope')).toBeUndefined();
  });

  it('every theme has at least one floor and one wall', () => {
    expect(THEMES.map((t) => t.id)).toEqual(['home', 'industrial', 'nature', 'street']);
    for (const th of THEMES) {
      const own = TILES.filter((t) => t.theme === th.id);
      expect(own.some((t) => t.slot === 'floor'), th.id).toBe(true);
      expect(own.some((t) => t.slot === 'wall'), th.id).toBe(true);
    }
  });

  it('tiles only use the three map colours, no scripts, images or external refs', () => {
    for (const t of TILES)
      for (const slot of t.slot === 'wall' ? (['wallN', 'wallW'] as const) : ([t.slot] as const))
        for (let rot = 0; rot < 4; rot++) {
          const svg = t.svg(rot, slot);
          expect(svg.length, t.id).toBeGreaterThan(20);
          for (const p of paints(svg)) expect(p, `${t.id} ${slot} r${rot}`).toMatch(PAINT);
          expect(svg).not.toMatch(/<script|<image|href="http|opacity|style=/i);
        }
    for (const p of paints(patternDefs())) expect(p).toMatch(PAINT);
  });
});
