import { describe, expect, it } from 'vitest';
import { emptyMap, normaliseMap } from './model';
import { placeTile } from './place';
import { tileById, THEMES, TILES } from './tiles';

describe('placeTile', () => {
  it('the car is one pick that places both halves, pointing where it is rotated', () => {
    const car = tileById('st-car')!;
    const at = (rot: number) =>
      placeTile(emptyMap(8, 8), car, { x: 3, y: 3, z: 0 }, rot, {}).cells.map((c) => `${c.tile}@${c.x},${c.y}r${c.rot}`).sort();
    expect(at(0)).toEqual(['st-car-front@4,3r0', 'st-car-rear@3,3r0']);
    expect(at(1)).toEqual(['st-car-front@3,4r1', 'st-car-rear@3,3r1']);
    expect(at(2)).toEqual(['st-car-front@2,3r2', 'st-car-rear@3,3r2']);
    expect(at(3)).toEqual(['st-car-front@3,2r3', 'st-car-rear@3,3r3']);
  });
  it('a car that would stick out of the grid is not placed by halves', () => {
    expect(placeTile(emptyMap(4, 4), tileById('st-car')!, { x: 3, y: 0, z: 0 }, 0, {}).cells).toHaveLength(0);
  });
  it('walls go to the given edge and remember the low mode', () => {
    const w = tileById('home-wall')!;
    const m = placeTile(emptyMap(4, 4), w, { x: 1, y: 1, z: 0 }, 0, { wallSlot: 'wallW', low: true });
    expect(m.cells).toEqual([{ x: 1, y: 1, z: 0, slot: 'wallW', tile: 'home-wall', rot: 0, low: true }]);
    const hi = placeTile(emptyMap(4, 4), w, { x: 1, y: 1, z: 0 }, 0, { wallSlot: 'wallN', low: false });
    expect(hi.cells[0].low).toBeUndefined();
  });
  it('low survives loading; junk values are dropped', () => {
    const m = normaliseMap({ w: 4, h: 4, cells: [{ x: 1, y: 1, z: 0, slot: 'wallN', tile: 'home-wall', rot: 0, low: true }, { x: 2, y: 1, z: 0, slot: 'wallN', tile: 'home-wall', rot: 0, low: 'yes' as never }] });
    expect(m.cells.map((c) => c.low)).toEqual([true, undefined]);
  });
});

describe('catalogue additions', () => {
  it('car halves are hidden from the picker, the whole car is offered', () => {
    expect(tileById('st-car-front')?.hidden).toBe(true);
    expect(tileById('st-car')?.parts?.length).toBe(2);
    expect(TILES.filter((t) => !t.hidden).some((t) => t.id === 'st-car-front')).toBe(false);
  });
  it('nature has slopes', () => {
    for (const id of ['nat-slope', 'nat-slope-out', 'nat-slope-in', 'nat-slope-rock', 'nat-steps']) expect(tileById(id), id).toBeTruthy();
    expect(THEMES.find((t) => t.id === 'nature')!.groups).toContain('slopes');
  });
});
