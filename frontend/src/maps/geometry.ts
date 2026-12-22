import type { Cell, Slot } from './model';

// 2:1 isometric grid. A cell's anchor is the bottom vertex of its floor
// diamond; tiles are drawn relative to it.
export const CELL_W = 64;
export const CELL_H = 32;
export const LEVEL_H = 32;
const HW = CELL_W / 2;
const HH = CELL_H / 2;

export function toScreen(x: number, y: number, z: number): { sx: number; sy: number } {
  return { sx: (x - y) * HW, sy: (x + y) * HH + CELL_H - z * LEVEL_H };
}

/** Cell under a screen point, on level z. */
export function toCell(sx: number, sy: number, z: number): { x: number; y: number } {
  const a = sx / HW; // x - y
  const b = (sy - HH + z * LEVEL_H) / HH; // x + y
  return { x: Math.floor((a + b) / 2 + 0.5), y: Math.floor((b - a) / 2 + 0.5) };
}

const RANK: Record<Slot, number> = { floor: 0, wallN: 1, wallW: 2, object: 3, ceiling: 4 };

/** Painter's order: far cells first, then lower levels, then slot. Depth
 *  comes before level because raised terrain draws down over the levels
 *  below it and must not cover things standing in front of it. */
export function drawOrder(a: Cell, b: Cell): number {
  return a.x + a.y - (b.x + b.y) || a.z - b.z || RANK[a.slot] - RANK[b.slot] || a.x - b.x;
}
