import { describe, expect, it } from 'vitest';
import { emptyMap, place } from './model';
import { renderMapSvg } from './render';
import { tileById } from './tiles';

describe('renderMapSvg', () => {
  const m0 = emptyMap(4, 4);
  const m = place(place(m0, { x: 1, y: 1, z: 0, slot: 'object', tile: 'home-table', rot: 0 }), { x: 1, y: 1, z: 0, slot: 'floor', tile: 'home-parquet', rot: 0 });

  it('draws tiles in draw order and sets the map colours', () => {
    const svg = renderMapSvg({ ...m, colors: { ink: '#112233', shade: '#445566', paper: '#fafafa' } }, { grid: false, level: 0, forExport: false });
    // editor: each tile kind defined once, cells reference it in draw order
    expect(svg.split(tileById('home-parquet')!.svg(0, 'floor')).length).toBe(2);
    const uses = [...svg.matchAll(/<use href="#(t\d+)"/g)].map((x) => x[1]);
    const defOf = (id: string, slot: 'floor' | 'object') => svg.match(new RegExp(`<g id="(t\\d+)">${tileById(id)!.svg(0, slot).slice(0, 40).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`))![1];
    expect(uses).toEqual([defOf('home-parquet', 'floor'), defOf('home-table', 'object')]);
    expect(svg).toContain('--ink:#112233');
    expect(svg).toMatch(/viewBox="-?[\d.]+ -?[\d.]+ [1-9][\d.]* [1-9][\d.]*"/);
  });

  it('export inlines colours (no CSS vars), inlines tiles in order, and hides the grid unless asked', () => {
    const svg = renderMapSvg(m, { grid: false, level: null, forExport: true });
    expect(svg).not.toContain('<use');
    expect(svg.indexOf('<g transform')).toBeGreaterThan(-1);
    expect(svg).not.toContain('var(--');
    expect(svg).toContain('#BDBDBD');
    expect(svg).not.toContain('class="grid"');
    expect(renderMapSvg(m, { grid: true, level: null, forExport: true })).toContain('class="grid"');
  });

  it('empty map and unknown tiles still give a valid svg', () => {
    const svg = renderMapSvg(place(m0, { x: 0, y: 0, z: 0, slot: 'floor', tile: 'gone', rot: 0 }), { grid: false, level: null, forExport: true });
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toMatch(/viewBox="-?[\d.]+ -?[\d.]+ [1-9][\d.]* [1-9][\d.]*"/);
  });

  it('ceilings only when the view asks for them', () => {
    const c = place(m0, { x: 0, y: 0, z: 0, slot: 'ceiling', tile: 'home-ceiling', rot: 0 });
    const mark = tileById('home-ceiling')!.svg(0, 'ceiling');
    expect(renderMapSvg(c, { grid: false, level: null, forExport: true })).not.toContain(mark.slice(0, 60));
    expect(renderMapSvg({ ...c, view: { ...c.view, ceiling: true } }, { grid: false, level: 0, forExport: false })).toContain(mark);
  });
});

describe('editor canvas bounds', () => {
  it('do not move when building on upper levels or the far edges', () => {
    const vb = (s: string) => s.match(/viewBox="([^"]+)"/)![1];
    const m0 = emptyMap(6, 6);
    const base = vb(renderMapSvg(m0, { grid: true, level: 0, forExport: false }));
    const up = place(place(m0, { x: 0, y: 0, z: 5, slot: 'object', tile: 'nat-tree', rot: 0 }), { x: 6, y: 2, z: 0, slot: 'wallW', tile: 'home-wall', rot: 0 });
    expect(vb(renderMapSvg(up, { grid: true, level: 3, forExport: false }))).toBe(base);
  });
});

describe('render size', () => {
  it('a full 48×48 floor stays small in the editor', () => {
    let m = emptyMap(48, 48);
    for (let x = 0; x < 48; x++) for (let y = 0; y < 48; y++) m = place(m, { x, y, z: 0, slot: 'floor', tile: 'home-parquet', rot: 0 });
    expect(renderMapSvg(m, { grid: true, level: 0, forExport: false }).length).toBeLessThan(250_000);
  });
});

describe('render speed', () => {
  it('re-renders a full 48×48 map with walls fast enough for drag-painting', () => {
    let m = emptyMap(48, 48);
    for (let x = 0; x < 48; x++)
      for (let y = 0; y < 48; y++) {
        m = place(m, { x, y, z: 0, slot: 'floor', tile: 'home-parquet', rot: (x + y) % 4 });
        if (y % 6 === 0) m = place(m, { x, y, z: 0, slot: 'wallN', tile: 'home-wall-brick', rot: 0 });
      }
    renderMapSvg(m, { grid: true, level: 0, forExport: false }); // warm-up
    const t = performance.now();
    renderMapSvg(place(m, { x: 3, y: 3, z: 0, slot: 'object', tile: 'home-table', rot: 0 }), { grid: true, level: 0, forExport: false });
    expect(performance.now() - t).toBeLessThan(60);
  });
});

describe('floor base (side walls under the floor)', () => {
  const count = (s: string, k: string) => s.split(`class="base ${k} `).length - 1;
  const floor = (x: number, y: number, tile = 'home-tile') => ({ x, y, z: 0, slot: 'floor' as const, tile, rot: 0 });
  it('none by default; thin or tall draws sides only on open front edges', () => {
    let m = emptyMap(4, 4);
    m = place(place(m, floor(0, 0)), floor(1, 0)); // two floors side by side along x
    const r = (base: 'none' | 'thin' | 'tall') => renderMapSvg({ ...m, view: { ...m.view, base } }, { grid: false, level: null, forExport: true });
    expect(m.view.base).toBe('none');
    expect(count(r('none'), 'u') + count(r('none'), 'v')).toBe(0);
    // the shared edge between them gets no side: only the far +u edge of (1,0) and both +v edges
    expect(count(r('thin'), 'u')).toBe(1);
    expect(count(r('thin'), 'v')).toBe(2);
    expect(r('tall')).toContain('class="base u tall"');
    expect(r('thin')).toContain('class="base u thin"');
  });
  it('hills and cliffs keep their own sides', () => {
    const m = place(emptyMap(4, 4), { x: 0, y: 0, z: 1, slot: 'floor', tile: 'nat-hill', rot: 0 });
    expect(renderMapSvg({ ...m, view: { ...m.view, base: 'tall' } }, { grid: false, level: null, forExport: true })).not.toContain('class="base');
  });
});

describe('sheet vs tile colours', () => {
  it('the sheet is always white; the paper colour only paints tiles', () => {
    const m = place(emptyMap(3, 3), { x: 1, y: 1, z: 0, slot: 'floor', tile: 'home-tile', rot: 0 });
    const tinted = { ...m, colors: { ...m.colors, paper: '#ffeedd' } };
    const ex = renderMapSvg(tinted, { grid: false, level: null, forExport: true });
    expect(ex).toMatch(/<rect [^>]*fill="#FFFFFF"/);
    expect(ex).toContain('#ffeedd');
    expect(renderMapSvg(tinted, { grid: false, level: 0, forExport: false })).toMatch(/<rect [^>]*fill="#FFFFFF"/);
  });
});

describe('low walls', () => {
  it('a low wall is cut with a clip and gets a cap; a high wall is whole', () => {
    const wall = (low?: boolean) => place(emptyMap(3, 3), { x: 1, y: 1, z: 0, slot: 'wallN', tile: 'home-wall', rot: 0, ...(low ? { low } : {}) });
    const lo = renderMapSvg(wall(true), { grid: false, level: null, forExport: true });
    const hi = renderMapSvg(wall(), { grid: false, level: null, forExport: true });
    expect(lo).toContain('clip-path="url(#iso-low-wallN)"');
    expect(lo).toContain('class="cap"');
    expect(hi).not.toContain('clip-path');
    expect(renderMapSvg({ ...wall(true), cells: wall(true).cells.map((c) => ({ ...c, slot: 'wallW' as const })) }, { grid: false, level: null, forExport: true })).toContain('url(#iso-low-wallW)');
  });
});

describe('slopes', () => {
  it('a slope hides its side where the next cell continues the terrain', () => {
    const one = place(emptyMap(4, 4), { x: 1, y: 1, z: 1, slot: 'floor', tile: 'nat-slope', rot: 1 });
    const row = place(one, { x: 2, y: 1, z: 1, slot: 'floor', tile: 'nat-slope', rot: 1 });
    const count = (m: typeof one) => (renderMapSvg(m, { grid: false, level: null, forExport: true }).match(/fill="var\(--shade\)"|fill="#BDBDBD"/g) ?? []).length;
    // the right-hand cheek of the first slope disappears when a second slope sits next to it
    expect(count(row)).toBe(count(one));
  });
});
