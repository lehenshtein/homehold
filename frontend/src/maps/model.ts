// Iso Maps data model: pure functions over an immutable MapData.
// A cell holds at most one tile per slot; walls sit on a cell's back
// edges (N = top-right edge, W = top-left edge), so two wall slots cover
// every edge between cells.

export type Slot = 'floor' | 'wallN' | 'wallW' | 'object' | 'ceiling';
export const SLOTS: Slot[] = ['floor', 'wallN', 'wallW', 'object', 'ceiling'];

export interface Cell {
  x: number;
  y: number;
  z: number;
  slot: Slot;
  tile: string;
  rot: number;
  /** walls only: drawn cut low so you can see past them */
  low?: boolean;
}

export type FloorBase = 'none' | 'thin' | 'tall';
export const FLOOR_BASES: FloorBase[] = ['none', 'thin', 'tall'];

export interface MapColors {
  ink: string;
  shade: string;
  paper: string;
}

export interface MapData {
  w: number;
  h: number;
  cells: Cell[];
  colors: MapColors;
  /** base: side walls under floors on open edges — none, thin slab or a full level */
  view: { grid: boolean; ceiling: boolean; base: FloorBase };
}

export const MAX_SIZE = 48;
export const MAX_LEVEL = 5;
export const DEFAULT_COLORS: MapColors = { ink: '#000000', shade: '#BDBDBD', paper: '#FFFFFF' };

export function emptyMap(w = 16, h = 16): MapData {
  const clamp = (n: number) => Math.max(1, Math.min(MAX_SIZE, Math.round(n) || 1));
  return { w: clamp(w), h: clamp(h), cells: [], colors: { ...DEFAULT_COLORS }, view: { grid: true, ceiling: false, base: 'none' } };
}

const same = (c: Cell, x: number, y: number, z: number) => c.x === x && c.y === y && c.z === z;

export function inBounds(m: MapData, x: number, y: number, z: number, slot?: Slot): boolean {
  if (![x, y, z].every(Number.isInteger) || x < 0 || y < 0 || z < 0 || z > MAX_LEVEL) return false;
  if (x < m.w && y < m.h) return true;
  // the grid's two front edges belong to cells just outside it
  if (slot === 'wallW') return x === m.w && y < m.h;
  if (slot === 'wallN') return y === m.h && x < m.w;
  return false;
}

const HEX = /^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/;

/** Map data from the server: defaults filled in, junk cells and non-hex colours dropped. */
export function normaliseMap(d: Partial<MapData> | null | undefined): MapData {
  const src = d && typeof d === 'object' ? d : {};
  const base = emptyMap(src.w ?? 16, src.h ?? 16);
  const colors = { ...base.colors };
  for (const k of ['ink', 'shade', 'paper'] as const) {
    const v = src.colors?.[k];
    if (typeof v === 'string' && HEX.test(v)) colors[k] = v;
  }
  const cells = (Array.isArray(src.cells) ? src.cells : [])
    .filter(
      (c): c is Cell =>
        !!c && typeof c.tile === 'string' && SLOTS.includes(c.slot) && Number.isInteger(c.rot) && inBounds(base, c.x, c.y, c.z, c.slot),
    )
    .map(({ x, y, z, slot, tile, rot, low }) => ({ x, y, z, slot, tile, rot, ...(low === true ? { low: true } : {}) }));
  return { ...base, cells, colors, view: {
      grid: src.view?.grid ?? base.view.grid,
      ceiling: src.view?.ceiling ?? base.view.ceiling,
      base: FLOOR_BASES.includes(src.view?.base as FloorBase) ? (src.view!.base as FloorBase) : base.view.base,
    },
  };
}

export function place(m: MapData, cell: Cell): MapData {
  if (!inBounds(m, cell.x, cell.y, cell.z, cell.slot)) return m;
  const cells = m.cells.filter((c) => !(same(c, cell.x, cell.y, cell.z) && c.slot === cell.slot));
  return { ...m, cells: [...cells, { ...cell, rot: ((cell.rot % 4) + 4) % 4 }] };
}

export function erase(m: MapData, x: number, y: number, z: number, slot?: Slot): MapData {
  const cells = m.cells.filter((c) => !(same(c, x, y, z) && (!slot || c.slot === slot)));
  return cells.length === m.cells.length ? m : { ...m, cells };
}

export function rotate(m: MapData, x: number, y: number, z: number, slot: Slot): MapData {
  let hit = false;
  const cells = m.cells.map((c) => {
    if (!same(c, x, y, z) || c.slot !== slot) return c;
    hit = true;
    return { ...c, rot: (c.rot + 1) % 4 };
  });
  return hit ? { ...m, cells } : m;
}

export function cellsAt(m: MapData, x: number, y: number, z: number): Cell[] {
  return m.cells.filter((c) => same(c, x, y, z));
}

/** Drop cells that fell outside after a resize. */
export function resize(m: MapData, w: number, h: number): MapData {
  const n = emptyMap(w, h);
  return { ...m, w: n.w, h: n.h, cells: m.cells.filter((c) => inBounds(n, c.x, c.y, c.z, c.slot)) };
}

/** Snapshot undo/redo: push every state after an edit (and the initial one). */
export class History {
  private states: MapData[] = [];
  private i = -1;
  constructor(private cap = 100) {}

  push(m: MapData): void {
    this.states = this.states.slice(0, this.i + 1);
    this.states.push(m);
    if (this.states.length > this.cap) this.states.shift();
    this.i = this.states.length - 1;
  }

  undo(): MapData | null {
    if (this.i <= 0) return null;
    return this.states[--this.i];
  }

  redo(): MapData | null {
    if (this.i >= this.states.length - 1) return null;
    return this.states[++this.i];
  }
}
