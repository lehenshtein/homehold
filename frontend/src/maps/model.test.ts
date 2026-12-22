import { describe, expect, it } from 'vitest';
import { emptyMap, erase, History, normaliseMap, place, rotate, MAX_LEVEL } from './model';

const cell = (x: number, y: number, z = 0, slot: 'floor' | 'object' = 'floor', tile = 'a') => ({ x, y, z, slot, tile, rot: 0 });

describe('map model', () => {
  it('emptyMap defaults', () => {
    const m = emptyMap();
    expect(m).toMatchObject({ w: 16, h: 16, cells: [], colors: { ink: '#000000', shade: '#BDBDBD', paper: '#FFFFFF' }, view: { grid: true, ceiling: false } });
  });
  it('place replaces the same slot and keeps other slots', () => {
    let m = place(emptyMap(4, 4), cell(1, 1));
    m = place(m, cell(1, 1, 0, 'floor', 'b'));
    m = place(m, cell(1, 1, 0, 'object', 'c'));
    expect(m.cells).toHaveLength(2);
    expect(m.cells.find((c) => c.slot === 'floor')!.tile).toBe('b');
  });
  it('place ignores out-of-bounds cells and levels', () => {
    const m = emptyMap(4, 4);
    for (const c of [cell(-1, 0), cell(4, 0), cell(0, 4), cell(0, 0, -1), cell(0, 0, MAX_LEVEL + 1), cell(0.5, 0)]) expect(place(m, c)).toBe(m);
    expect(place(m, cell(0, 0, MAX_LEVEL)).cells).toHaveLength(1);
  });
  it('erase one slot or the whole cell', () => {
    let m = place(place(emptyMap(4, 4), cell(1, 1)), cell(1, 1, 0, 'object'));
    expect(erase(m, 1, 1, 0, 'object').cells).toHaveLength(1);
    m = erase(m, 1, 1, 0);
    expect(m.cells).toHaveLength(0);
  });
  it('rotate cycles 0..3', () => {
    let m = place(emptyMap(4, 4), cell(1, 1, 0, 'object'));
    for (let i = 0; i < 4; i++) m = rotate(m, 1, 1, 0, 'object');
    expect(m.cells[0].rot).toBe(0);
    expect(rotate(m, 1, 1, 0, 'object').cells[0].rot).toBe(1);
  });
  it('history undo/redo, capped at 100', () => {
    const h = new History();
    const a = emptyMap(4, 4);
    const b = place(a, cell(1, 1));
    const c = place(b, cell(2, 2));
    h.push(a); h.push(b); h.push(c);
    expect(h.undo()).toBe(b);
    expect(h.undo()).toBe(a);
    expect(h.undo()).toBeNull();
    expect(h.redo()).toBe(b);
    h.push(c); // a new edit drops the redo tail
    expect(h.redo()).toBeNull();
    const big = new History();
    for (let i = 0; i < 150; i++) big.push(emptyMap(i + 1, 1));
    let n = 0;
    while (big.undo()) n++;
    expect(n).toBe(99);
  });
});

describe('far edges and loading', () => {
  it('walls may sit on the two front edges of the grid, other slots may not', () => {
    const m = emptyMap(4, 3);
    const w = (x: number, y: number, slot: 'wallN' | 'wallW' | 'floor') => place(m, { x, y, z: 0, slot, tile: 't', rot: 0 }).cells.length;
    expect(w(4, 1, 'wallW')).toBe(1);
    expect(w(1, 3, 'wallN')).toBe(1);
    expect(w(4, 1, 'floor')).toBe(0);
    expect(w(4, 1, 'wallN')).toBe(0);
    expect(w(1, 3, 'wallW')).toBe(0);
    expect(w(4, 3, 'wallW')).toBe(0);
  });
  it('normaliseMap fills defaults and drops unsafe colours and junk cells', () => {
    const m = normaliseMap({ w: 5, h: 5, cells: [{ x: 1, y: 1, z: 0, slot: 'floor', tile: 'a', rot: 0 }, { x: 'bad' } as never], colors: { ink: '#123456', shade: 'red;"><script>', paper: '#fff' } as never });
    expect(m.cells).toHaveLength(1);
    expect(m.colors).toEqual({ ink: '#123456', shade: '#BDBDBD', paper: '#fff' });
    expect(normaliseMap(null as never)).toMatchObject({ w: 16, h: 16, cells: [] });
  });
});
