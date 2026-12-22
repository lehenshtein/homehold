// Map → one <svg> string. Used by the editor canvas and by PDF export
// (forExport inlines the colours, since svg2pdf can't resolve CSS vars).
import { drawOrder, toScreen } from './geometry';
import { MAX_LEVEL, type Cell, type MapData } from './model';
import { patternDefs, tileById } from './tiles';
import { floorBase } from './draw';

export interface RenderOpts {
  grid: boolean;
  /** current editing level; null = no level-specific styling (export) */
  level: number | null;
  forExport: boolean;
}

// generous tile extents around a cell anchor (tallest: tree / wall + ceiling)
const EXT = { left: 36, right: 36, up: 110, down: 70 };

function bounds(m: MapData, o: RenderOpts) {
  const pts: Array<{ sx: number; sy: number; up: number; down: number }> = [];
  const corners = (z: number, up: number, down: number) => {
    // include the far-edge wall row/column just outside the grid
    for (const [x, y] of [[0, 0], [m.w, 0], [0, m.h], [m.w, m.h]]) pts.push({ ...toScreen(x, y, z), up, down });
  };
  if (!o.forExport) {
    // editor: fixed frame covering every level, so the canvas never jumps
    corners(0, EXT.up, EXT.down);
    corners(MAX_LEVEL, EXT.up, EXT.down);
  } else {
    if (o.grid || !m.cells.length) {
      for (const [x, y] of [[0, 0], [m.w - 1, 0], [0, m.h - 1], [m.w - 1, m.h - 1]]) pts.push({ ...toScreen(x, y, 0), up: 34, down: 2 });
    }
    for (const c of m.cells) if (c.slot !== 'ceiling' || m.view.ceiling) pts.push({ ...toScreen(c.x, c.y, c.z), up: EXT.up, down: EXT.down });
  }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p.sx - EXT.left);
    x1 = Math.max(x1, p.sx + EXT.right);
    y0 = Math.min(y0, p.sy - p.up);
    y1 = Math.max(y1, p.sy + p.down);
  }
  return { x: Math.floor(x0), y: Math.floor(y0), w: Math.ceil(x1 - x0), h: Math.ceil(y1 - y0) };
}

function gridMarkup(m: MapData, z: number): string {
  const lines: string[] = [];
  for (let x = 0; x <= m.w; x++) {
    const a = toScreen(x - 1, -1, z), b = toScreen(x - 1, m.h - 1, z);
    lines.push(`M${a.sx},${a.sy}L${b.sx},${b.sy}`);
  }
  for (let y = 0; y <= m.h; y++) {
    const a = toScreen(-1, y - 1, z), b = toScreen(m.w - 1, y - 1, z);
    lines.push(`M${a.sx},${a.sy}L${b.sx},${b.sy}`);
  }
  return `<path class="grid" d="${lines.join('')}" fill="none" stroke="var(--ink)" stroke-width="0.6" stroke-dasharray="2 3"/>`;
}

// Tile markup depends only on (tile, rotation, slot): build each once.
const cache = new Map<string, string>();
const BASE_DEPTH = { thin: 8, tall: 32 } as const;

/** mask: bit 1 = open +u edge, bit 2 = open +v edge (floor base sides) */
function tileMarkup(id: string, rot: number, slot: Cell['slot'], base: MapData['view']['base'] = 'none', mask = 0): string {
  const k = `${id}|${rot}|${slot}|${base}|${mask}`;
  let v = cache.get(k);
  if (v === undefined) {
    const t = tileById(id);
    v = t ? t.svg(rot, slot) : '';
    if (t && base !== 'none' && mask) v = floorBase(!!(mask & 1), !!(mask & 2), BASE_DEPTH[base], base, t.baseTex) + v;
    cache.set(k, v);
  }
  return v;
}

export function renderMapSvg(m: MapData, o: RenderOpts): string {
  const b = bounds(m, o);
  const cells = m.cells.filter((c) => c.slot !== 'ceiling' || m.view.ceiling).sort(drawOrder);
  const gridZ = o.level ?? 0;
  // Editor: each tile kind is defined once in <defs> and placed with <use>
  // (a full map is ~200 KB instead of several MB). Export inlines the
  // markup, since svg2pdf's <use> support is limited.
  const defs = new Map<string, string>();
  const defIds = new Map<string, string>();
  // floor bases: sides only where no floor continues at the same level
  const base = m.view.base ?? 'none';
  const floors = new Set(base === 'none' ? [] : m.cells.filter((c) => c.slot === 'floor').map((c) => `${c.x},${c.y},${c.z}`));
  const maskOf = (c: Cell) => {
    if (base === 'none' || c.slot !== 'floor' || tileById(c.tile)?.solid) return 0;
    return (floors.has(`${c.x + 1},${c.y},${c.z}`) ? 0 : 1) | (floors.has(`${c.x},${c.y + 1},${c.z}`) ? 0 : 2);
  };
  const draw = (list: typeof cells) =>
    list.map((c) => {
      const mask = maskOf(c);
      const markup = tileMarkup(c.tile, c.rot, c.slot, base, mask);
      if (!markup) return '';
      const { sx, sy } = toScreen(c.x, c.y, c.z);
      const above = o.level !== null && c.z > o.level ? ' class="above"' : '';
      if (o.forExport) return `<g transform="translate(${sx},${sy})"${above}>${markup}</g>`;
      const key = `${c.tile}|${c.rot}|${c.slot}|${base}|${mask}`;
      let id = defIds.get(key);
      if (!id) {
        id = `t${defIds.size}`;
        defIds.set(key, id);
        defs.set(id, markup);
      }
      return `<use href="#${id}" transform="translate(${sx},${sy})"${above}/>`;
    }).join('');
  // the grid sits on its level: over everything lower, under the rest
  const parts = [draw(cells.filter((c) => c.z < gridZ)), o.grid ? gridMarkup(m, gridZ) : '', draw(cells.filter((c) => c.z >= gridZ))];

  const { ink, shade, paper } = m.colors;
  const tileDefs = [...defs].map(([id, markup]) => `<g id="${id}">${markup}</g>`).join('');
  let body = `<defs>${patternDefs()}${tileDefs}</defs><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="var(--paper)"/>${parts.join('')}`;
  if (o.forExport) {
    body = body.split('var(--ink)').join(ink).split('var(--shade)').join(shade).split('var(--paper)').join(paper);
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${b.x} ${b.y} ${b.w} ${b.h}" width="${b.w}" height="${b.h}">${body}</svg>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" class="iso-svg" viewBox="${b.x} ${b.y} ${b.w} ${b.h}" style="--ink:${ink};--shade:${shade};--paper:${paper}">${body}</svg>`;
}
