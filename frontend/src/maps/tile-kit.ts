// Shared kit for tile modules: types, the T() catalogue helper and the
// wall builder. Tile modules (tiles.ts and tiles/*.ts) import from here.
import type { Slot } from './model';
import { INK, PAPER, Pen, SHADE } from './draw';

export type ThemeId = 'home' | 'industrial' | 'nature' | 'street';
export type Group = 'floor' | 'wall' | 'door' | 'window' | 'stairs' | 'furniture' | 'kitchen' | 'bathroom' | 'props' | 'ceiling' | 'ground' | 'water' | 'rocks' | 'plants' | 'fences' | 'vehicles' | 'machines' | 'slopes';
export type TileSlot = 'floor' | 'wall' | 'object' | 'ceiling';

export interface TileDef {
  id: string;
  theme: ThemeId;
  group: Group;
  name: string;
  slot: TileSlot;
  /** open: bit 1 = nothing at the same level on the screen-right (+x), bit 2 = on the screen-left (+y); only for `sides` tiles */
  svg: (rot: number, slot: Slot, open?: number) => string;
  /** the tile draws its own side faces only where they are exposed (slopes) */
  sides?: boolean;
  /** terrain block that already draws its own sides (no floor base) */
  solid?: boolean;
  /** texture for the floor base sides */
  baseTex?: 'stipple' | 'dense' | 'plain';
  /** not offered in the picker (e.g. halves of a two-cell object) */
  hidden?: boolean;
  /** a multi-cell object: placing it places these tiles at offsets (rotated with it) */
  parts?: Array<{ tile: string; du: number; dv: number }>;
}


export const WALL_H = 64; // one storey = two levels
export const WALL_T = 0.12; // wall thickness, cell units

// walls never leave their edge: rotation only mirrors them along it
export const wallPen = (rot: number, slot: Slot) => new Pen(0, slot === 'wallW', rot % 2 === 1, false);

export function bricks(p: Pen, u0: number, u1: number, h: number, rows: number) {
  // brick courses on the +v face of a wall running along u at v=WALL_T
  for (let r = 1; r < rows; r++) p.seg(u0, WALL_T, (h * r) / rows, u1, WALL_T, (h * r) / rows, 0.7);
  for (let r = 0; r < rows; r++)
    for (let u = u0 + (r % 2 ? 0.1 : 0.2); u < u1 - 0.02; u += 0.2) p.seg(u, WALL_T, (h * r) / rows, u, WALL_T, (h * (r + 1)) / rows, 0.7);
}

export interface WallOpts {
  hole?: { u0: number; u1: number; w0: number; w1: number; kind: 'door' | 'window' | 'rollup' | 'metal' };
  texture?: 'plaster' | 'brick' | 'corrugated' | 'rock';
}

export function wall(rot: number, slot: Slot, o: WallOpts = {}): string {
  const p = wallPen(rot, slot);
  const H = WALL_H;
  const seg = (u0: number, u1: number, w0: number, w1: number) => {
    if (u1 - u0 <= 0.001 || w1 - w0 <= 0.001) return;
    p.box(u0, 0, u1, WALL_T, w0, w1, { left: PAPER, right: SHADE, texLeft: o.texture === 'plaster' ? undefined : undefined });
    if (o.texture === 'brick') bricks(p, u0, u1, w1 - w0, Math.round((w1 - w0) / 8));
    if (o.texture === 'corrugated') for (let u = u0 + 0.06; u < u1; u += 0.08) p.seg(u, WALL_T, w0 + 1, u, WALL_T, w1 - 1, 0.7);
  };
  const h = o.hole;
  if (!h) seg(0, 1, 0, H);
  else {
    // pieces behind-first (lower screen-u first) so each overlaps the one behind it
    const pieces: Array<[number, number, number, number]> = [[0, h.u0, 0, H], [h.u0, h.u1, 0, h.w0], [h.u0, h.u1, h.w1, H], [h.u1, 1, 0, H]];
    for (const q of rot % 2 ? [pieces[3], pieces[1], pieces[2], pieces[0]] : pieces) seg(...q);
    // reveal: the opening's inner faces
    p.quad([[h.u0, 0, h.w1], [h.u1, 0, h.w1], [h.u1, WALL_T, h.w1], [h.u0, WALL_T, h.w1]], SHADE, 1);
    if (h.kind === 'door') {
      // door leaf ajar into the room
      p.quad([[h.u0 + 0.02, WALL_T, h.w0], [h.u0 + 0.09, WALL_T + 0.3, h.w0], [h.u0 + 0.09, WALL_T + 0.3, h.w1 - 2], [h.u0 + 0.02, WALL_T, h.w1 - 2]], PAPER, 1.5);
      const [kx, ky] = p.p(h.u0 + 0.08, WALL_T + 0.25, 22);
      p.ellipse(kx, ky, 1.2, 1.2, INK, 0);
    }
    if (h.kind === 'window') {
      p.quad([[h.u0, WALL_T / 2, h.w0], [h.u1, WALL_T / 2, h.w0], [h.u1, WALL_T / 2, h.w1], [h.u0, WALL_T / 2, h.w1]], PAPER, 1);
      const mu = (h.u0 + h.u1) / 2, mw = (h.w0 + h.w1) / 2;
      p.seg(mu, WALL_T / 2, h.w0, mu, WALL_T / 2, h.w1, 1).seg(h.u0, WALL_T / 2, mw, h.u1, WALL_T / 2, mw, 1);
      p.quad([[h.u0 - 0.03, WALL_T, h.w0], [h.u1 + 0.03, WALL_T, h.w0], [h.u1 + 0.03, WALL_T + 0.06, h.w0], [h.u0 - 0.03, WALL_T + 0.06, h.w0]], PAPER, 1);
    }
    if (h.kind === 'rollup' || h.kind === 'metal') {
      p.quad([[h.u0, WALL_T / 2, h.w0], [h.u1, WALL_T / 2, h.w0], [h.u1, WALL_T / 2, h.w1], [h.u0, WALL_T / 2, h.w1]], h.kind === 'rollup' ? PAPER : SHADE, 1.5);
      if (h.kind === 'rollup') for (let w = h.w0 + 4; w < h.w1; w += 4) p.seg(h.u0, WALL_T / 2, w, h.u1, WALL_T / 2, w, 0.7);
      else p.seg(h.u1 - 0.06, WALL_T / 2, 24, h.u1 - 0.02, WALL_T / 2, 24, 1.5);
    }
  }
  return p.toString();
}

export function crateInto(p: Pen, u0: number, v0: number, s: number, h: number): Pen {
  return p.box(u0, v0, u0 + s, v0 + s, 0, h, { cross: true });
}


export const T = (id: string, theme: ThemeId, group: Group, name: string, slot: TileSlot, svg: (rot: number, slot: Slot, open?: number) => string, extra: Partial<TileDef> = {}): TileDef => ({ id, theme, group, name, slot, svg, ...extra });

