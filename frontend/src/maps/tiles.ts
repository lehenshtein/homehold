// Iso Maps tile catalogue (MVP set, drawn in code). Each tile renders
// SVG markup relative to its cell anchor using only the three map paints
// (see draw.ts). Walls are drawn along the cell's N edge; the W slot
// mirrors them onto the W edge.
import type { Slot } from './model';
import { HATCH, PAPER, Pen, rng, SHADE, STIPPLE, STIPPLE_DENSE, INK } from './draw';
export { patternDefs } from './draw';

export type ThemeId = 'home' | 'industrial' | 'nature';
export type Group = 'floor' | 'wall' | 'door' | 'window' | 'stairs' | 'furniture' | 'props' | 'ceiling' | 'ground' | 'rocks' | 'plants';
export type TileSlot = 'floor' | 'wall' | 'object' | 'ceiling';

export interface TileDef {
  id: string;
  theme: ThemeId;
  group: Group;
  name: string;
  slot: TileSlot;
  svg: (rot: number, slot: Slot) => string;
  /** terrain block that already draws its own sides (no floor base) */
  solid?: boolean;
  /** texture for the floor base sides */
  baseTex?: 'stipple' | 'dense' | 'plain';
}

export const GROUP_NAMES: Record<Group, string> = {
  floor: 'Підлога',
  wall: 'Стіни',
  door: 'Двері',
  window: 'Вікна',
  stairs: 'Сходи',
  furniture: 'Меблі',
  props: 'Речі',
  ceiling: 'Стеля',
  ground: 'Земля',
  rocks: 'Скелі й печери',
  plants: 'Рослини',
};

export const THEMES: Array<{ id: ThemeId; name: string; groups: Group[] }> = [
  { id: 'home', name: 'Житло', groups: ['floor', 'wall', 'door', 'window', 'stairs', 'furniture', 'props', 'ceiling'] },
  { id: 'industrial', name: 'Індустріальне', groups: ['floor', 'wall', 'door', 'window', 'stairs', 'props'] },
  { id: 'nature', name: 'Природа', groups: ['ground', 'wall', 'rocks', 'plants'] },
];

const WALL_H = 64; // one storey = two levels
const WALL_T = 0.12; // wall thickness, cell units

// walls never leave their edge: rotation only mirrors them along it
const pen = (rot: number, slot: Slot) => new Pen(0, slot === 'wallW', rot % 2 === 1, false);

// ---------- floors ----------

function floorPlanks(rot: number): string {
  const p = new Pen(rot).diamond(0, PAPER);
  for (let i = 1; i < 6; i++) p.seg(0, i / 6, 0, 1, i / 6, 0, 0.8);
  for (let i = 0; i < 6; i++) {
    const at = ((i * 0.37) % 1) * 0.8 + 0.1;
    p.seg(at, i / 6, 0, at, (i + 1) / 6, 0, 0.8);
  }
  return p.toString();
}

function floorTiles(rot: number, n = 3, fill = PAPER): string {
  const p = new Pen(rot).diamond(0, fill);
  for (let i = 1; i < n; i++) {
    p.seg(i / n, 0, 0, i / n, 1, 0, 0.8);
    p.seg(0, i / n, 0, 1, i / n, 0, 0.8);
  }
  return p.toString();
}

function floorConcrete(rot: number): string {
  const p = new Pen(rot).diamond(0, PAPER);
  p.shade([p.p(0, 0), p.p(1, 0), p.p(1, 1), p.p(0, 1)], STIPPLE);
  p.seg(0.15, 0.62, 0, 0.32, 0.7, 0, 0.8).seg(0.32, 0.7, 0, 0.4, 0.86, 0, 0.8);
  return p.toString();
}

function floorGrating(rot: number): string {
  const p = new Pen(rot).diamond(0, SHADE);
  for (let i = 1; i < 8; i++) p.seg(i / 8, 0, 0, i / 8, 1, 0, 0.7);
  return p.toString();
}

function ground(rot: number, kind: 'grass' | 'dirt' | 'gravel', seed: number): string {
  const p = new Pen(rot).diamond(0, PAPER, 1);
  const rnd = rng(seed);
  if (kind === 'dirt') p.shade([p.p(0, 0), p.p(1, 0), p.p(1, 1), p.p(0, 1)], STIPPLE);
  if (kind === 'grass')
    for (let i = 0; i < 9; i++) {
      const u = 0.12 + rnd() * 0.76, v = 0.12 + rnd() * 0.76;
      const [x, y] = p.p(u, v);
      p.path(`M${x - 3},${y} l1.5,-4 M${x},${y} l0,-5 M${x + 3},${y} l-1.5,-4`, 'none', 0.9);
    }
  if (kind === 'gravel')
    for (let i = 0; i < 10; i++) {
      const [x, y] = p.p(0.1 + rnd() * 0.8, 0.1 + rnd() * 0.8);
      p.ellipse(x, y, 1.6 + rnd() * 1.4, 1 + rnd() * 0.8, PAPER, 0.8);
    }
  return p.toString();
}

// ---------- terrain blocks (fill down to the level below) ----------

function hill(_rot: number): string {
  const p = new Pen(0);
  p.box(0, 0, 1, 1, -32, 0, { left: PAPER, right: SHADE, texLeft: STIPPLE, texRight: STIPPLE });
  const rnd = rng(7);
  for (let i = 0; i < 6; i++) {
    const [x, y] = p.p(0.15 + rnd() * 0.7, 0.15 + rnd() * 0.7);
    p.path(`M${x - 2.5},${y} l1.2,-3.5 M${x + 0.5},${y} l0,-4.5 M${x + 3},${y} l-1.2,-3.5`, 'none', 0.9);
  }
  return p.toString();
}

function cliff(_rot: number): string {
  const p = new Pen(0);
  const H = 64;
  p.box(0, 0, 1, 1, -H, 0, { left: PAPER, right: SHADE, texLeft: STIPPLE, texRight: STIPPLE_DENSE });
  // vertical cracks on both visible faces
  const rnd = rng(11);
  for (let i = 0; i < 3; i++) {
    const t = 0.2 + i * 0.28 + rnd() * 0.08;
    p.seg(t, 1, -4, t + 0.04, 1, -H * (0.5 + rnd() * 0.4), 1.2);
    p.seg(1, t, -6, 1, t - 0.05, -H * (0.4 + rnd() * 0.4), 1.2);
  }
  // ledge line on the top
  p.seg(0.1, 0.55, 0, 0.5, 0.75, 0, 0.8);
  return p.toString();
}

// ---------- walls ----------

function bricks(p: Pen, u0: number, u1: number, h: number, rows: number) {
  // brick courses on the +v face of a wall running along u at v=WALL_T
  for (let r = 1; r < rows; r++) p.seg(u0, WALL_T, (h * r) / rows, u1, WALL_T, (h * r) / rows, 0.7);
  for (let r = 0; r < rows; r++)
    for (let u = u0 + (r % 2 ? 0.1 : 0.2); u < u1 - 0.02; u += 0.2) p.seg(u, WALL_T, (h * r) / rows, u, WALL_T, (h * (r + 1)) / rows, 0.7);
}

interface WallOpts {
  hole?: { u0: number; u1: number; w0: number; w1: number; kind: 'door' | 'window' | 'rollup' | 'metal' };
  texture?: 'plaster' | 'brick' | 'corrugated' | 'rock';
}

function wall(rot: number, slot: Slot, o: WallOpts = {}): string {
  const p = pen(rot, slot);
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

function caveWall(rot: number, slot: Slot): string {
  const p = pen(rot, slot);
  const rnd = rng(slot === 'wallW' ? 5 : 3);
  // a lumpy rock mass along the edge: front outline jagged
  const pts: Array<[number, number, number]> = [];
  pts.push([0, 0, 0], [1, 0, 0]);
  const front: Array<[number, number, number]> = [];
  for (let i = 0; i <= 5; i++) front.push([1 - i / 5, 0.22 + rnd() * 0.1, 0]);
  const top: Array<[number, number, number]> = [];
  for (let i = 0; i <= 5; i++) top.push([i / 5, 0.08 + rnd() * 0.06, 56 + rnd() * 14]);
  // front face: from bottom front edge up to the top edge
  p.quad([...front, ...top.map(([u, v, w]) => [u, v, w] as [number, number, number])], PAPER, 2);
  const face = [...front, ...top].map(([u, v, w]) => p.p(u, v, w));
  p.shade(face, STIPPLE);
  for (let i = 0; i < 3; i++) {
    const u = 0.2 + i * 0.3 + rnd() * 0.05;
    p.seg(u, 0.22, 4, u + 0.03, 0.12, 40 + rnd() * 10, 1.2);
  }
  return p.toString();
}

// ---------- objects ----------

function stairs(rot: number, metal = false): string {
  const p = new Pen(rot);
  const n = 4;
  // steps rise towards -u (away from the viewer at rot 0); draw back first
  for (let i = n - 1; i >= 0; i--) {
    const u0 = 1 - (i + 1) / n, u1 = 1 - i / n;
    p.box(u0, 0.1, u1, 0.9, metal ? ((i + 1) * 32) / n - 3 : 0, ((i + 1) * 32) / n, { left: PAPER, right: metal ? SHADE : SHADE, texRight: metal ? HATCH : undefined });
  }
  return p.toString();
}

function ladder(rot: number): string {
  const p = new Pen(rot);
  const top = 64;
  for (const v of [0.3, 0.7]) p.seg(0.42, v, 0, 0.06, v, top, 2);
  for (let i = 1; i < 8; i++) {
    const t = i / 8;
    const u = 0.42 - 0.36 * t;
    p.seg(u, 0.3, top * t, u, 0.7, top * t, 1.4);
  }
  return p.toString();
}

function table(rot: number): string {
  const p = new Pen(rot);
  for (const [u, v] of [[0.2, 0.25], [0.74, 0.25], [0.2, 0.69], [0.74, 0.69]]) p.box(u, v, u + 0.06, v + 0.06, 0, 22, { sw: 1.2 });
  p.box(0.15, 0.2, 0.85, 0.8, 22, 26);
  return p.toString();
}

function chair(rot: number): string {
  const p = new Pen(rot);
  for (const [u, v] of [[0.35, 0.35], [0.6, 0.35], [0.35, 0.6], [0.6, 0.6]]) p.box(u, v, u + 0.05, v + 0.05, 0, 13, { sw: 1 });
  p.box(0.33, 0.33, 0.67, 0.67, 13, 16, { sw: 1.5 });
  p.box(0.33, 0.33, 0.38, 0.67, 16, 34, { sw: 1.5 });
  return p.toString();
}

function bed(rot: number): string {
  const p = new Pen(rot);
  p.box(0.08, 0.15, 0.95, 0.85, 0, 12, { right: SHADE });
  p.box(0.1, 0.17, 0.93, 0.83, 12, 18, { left: PAPER });
  p.box(0.12, 0.25, 0.32, 0.75, 18, 22);
  p.box(0.4, 0.17, 0.93, 0.83, 18, 20, { left: SHADE, top: PAPER });
  p.box(0.02, 0.15, 0.08, 0.85, 0, 30);
  return p.toString();
}

function sofa(rot: number): string {
  const p = new Pen(rot);
  p.box(0.1, 0.05, 0.3, 0.95, 0, 30);
  p.box(0.3, 0.05, 0.85, 0.2, 0, 20);
  p.box(0.3, 0.8, 0.85, 0.95, 0, 20);
  p.box(0.3, 0.2, 0.85, 0.8, 0, 14, { top: PAPER });
  p.seg(0.3, 0.5, 14, 0.85, 0.5, 14, 1);
  return p.toString();
}

function wardrobe(rot: number): string {
  const p = new Pen(rot);
  p.box(0.08, 0.15, 0.4, 0.85, 0, 60);
  if (p.visible('+u')) {
    p.seg(0.4, 0.5, 4, 0.4, 0.5, 56, 1);
    p.seg(0.4, 0.42, 28, 0.4, 0.45, 28, 2).seg(0.4, 0.55, 28, 0.4, 0.58, 28, 2);
  }
  return p.toString();
}

function crate(rot: number, u0 = 0.2, v0 = 0.2, s = 0.6, h = 28): string {
  return crateInto(new Pen(rot), u0, v0, s, h).toString();
}

function crateInto(p: Pen, u0: number, v0: number, s: number, h: number): Pen {
  return p.box(u0, v0, u0 + s, v0 + s, 0, h, { cross: true });
}

function shelving(rot: number): string {
  const p = new Pen(rot);
  for (const [u, v] of [[0.1, 0.15], [0.32, 0.15], [0.1, 0.79], [0.32, 0.79]]) p.box(u, v, u + 0.04, v + 0.04, 0, 62, { sw: 1 });
  for (const w of [4, 24, 44, 62]) {
    p.box(0.1, 0.15, 0.36, 0.83, w - 2, w, { sw: 1.2 });
    if (w < 60) crateInto(p, 0.14, 0.3, 0.18, 12).box(0.14, 0.55, 0.3, 0.75, w, w + 9, { sw: 1 });
  }
  return p.toString();
}

function pallet(rot: number): string {
  const p = new Pen(rot);
  p.box(0.08, 0.08, 0.92, 0.92, 0, 6, { right: SHADE, texRight: HATCH });
  crateInto(p, 0.12, 0.12, 0.36, 18);
  crateInto(p, 0.12, 0.52, 0.36, 18);
  crateInto(p, 0.52, 0.12, 0.36, 18);
  return p.toString();
}

function barrel(rot: number): string {
  const p = new Pen(rot);
  p.cylinder(0.5, 0.5, 0.28, 0, 34);
  const [cx, cy] = p.p(0.5, 0.5, 0);
  for (const w of [9, 25]) p.path(`M${(cx - 12.7).toFixed(1)},${cy - w} A12.7,6.3 0 0 0 ${(cx + 12.7).toFixed(1)},${cy - w}`, 'none', 1);
  return p.toString();
}

function workbench(rot: number): string {
  const p = new Pen(rot);
  for (const [u, v] of [[0.1, 0.1], [0.84, 0.1], [0.1, 0.84], [0.84, 0.84]]) p.box(u, v, u + 0.06, v + 0.06, 0, 24, { sw: 1.2 });
  p.box(0.12, 0.12, 0.88, 0.88, 6, 9, { right: SHADE, sw: 1.2 });
  p.box(0.08, 0.08, 0.94, 0.94, 24, 28);
  p.box(0.6, 0.2, 0.8, 0.45, 28, 36, { right: SHADE });
  return p.toString();
}

function boulder(rot: number, seed = 21, scale = 1): string {
  const p = new Pen(rot);
  const rnd = rng(seed + rot);
  const [cx, cy] = p.p(0.5, 0.5, 0);
  const rx = 22 * scale, ry = 26 * scale;
  const pts: string[] = [];
  for (let i = 0; i < 9; i++) {
    const a = Math.PI + (i / 8) * Math.PI;
    const k = 0.8 + rnd() * 0.25;
    pts.push(`${(cx + Math.cos(a) * rx * k).toFixed(1)},${(cy - 4 + Math.sin(a) * ry * k).toFixed(1)}`);
  }
  const outline = `M${(cx - rx).toFixed(1)},${cy - 2} L${pts.join(' L')} L${(cx + rx).toFixed(1)},${cy - 2} Q${cx},${cy + 8 * scale} ${(cx - rx).toFixed(1)},${cy - 2} Z`;
  p.path(outline, PAPER, 2);
  // shaded right half
  p.path(`M${cx},${(cy - ry * 0.85).toFixed(1)} Q${(cx + rx * 0.3).toFixed(1)},${cy - 8} ${cx + 2},${cy + 3} Q${(cx + rx * 0.8).toFixed(1)},${cy} ${(cx + rx).toFixed(1)},${cy - 2} L${pts.slice(5).reverse().join(' L')} Z`, SHADE, 0);
  p.path(outline, STIPPLE, 0);
  p.path(outline, 'none', 2);
  p.path(`M${cx},${(cy - ry * 0.85).toFixed(1)} Q${(cx + rx * 0.3).toFixed(1)},${cy - 8} ${cx + 2},${cy + 3}`, 'none', 1.2);
  return p.toString();
}

function bush(rot: number): string {
  const p = new Pen(rot);
  const [cx, cy] = p.p(0.5, 0.5, 0);
  const rnd = rng(3 + rot);
  const blobs: Array<[number, number, number]> = [[-10, -10, 10], [9, -11, 10], [0, -19, 11], [-3, -6, 9], [7, -5, 8]];
  for (const [dx, dy, r] of blobs) p.ellipse(cx + dx, cy + dy, r, r * 0.85, PAPER, 1.8);
  for (let i = 0; i < 10; i++) {
    const x = cx - 12 + rnd() * 24, y = cy - 22 + rnd() * 18;
    p.path(`M${x.toFixed(1)},${y.toFixed(1)} q2,-2 4,0`, 'none', 0.9);
  }
  p.ellipse(cx + 8, cy - 6, 6, 4, SHADE, 0);
  return p.toString();
}

function tree(rot: number): string {
  const p = new Pen(rot);
  p.cylinder(0.5, 0.5, 0.06, 0, 34, SHADE);
  const [cx, cy] = p.p(0.5, 0.5, 0);
  const rnd = rng(9 + rot);
  const crown: Array<[number, number, number]> = [[-14, -48, 14], [12, -50, 13], [0, -64, 15], [-6, -40, 11], [8, -38, 11], [0, -52, 13]];
  for (const [dx, dy, r] of crown) p.ellipse(cx + dx, cy + dy, r, r * 0.9, PAPER, 1.8);
  for (let i = 0; i < 14; i++) {
    const x = cx - 18 + rnd() * 36, y = cy - 72 + rnd() * 38;
    p.path(`M${x.toFixed(1)},${y.toFixed(1)} q2.5,-2 5,0`, 'none', 0.9);
  }
  p.ellipse(cx + 10, cy - 42, 8, 6, SHADE, 0);
  return p.toString();
}

function ceilingSlab(rot: number): string {
  const p = new Pen(rot);
  p.box(0, 0, 1, 1, WALL_H, WALL_H + 4, { top: PAPER, sw: 1.5 });
  p.shade([p.p(0, 0, WALL_H + 4), p.p(1, 0, WALL_H + 4), p.p(1, 1, WALL_H + 4), p.p(0, 1, WALL_H + 4)], HATCH);
  return p.toString();
}

// ---------- catalogue ----------

const T = (id: string, theme: ThemeId, group: Group, name: string, slot: TileSlot, svg: (rot: number, slot: Slot) => string, extra: Partial<TileDef> = {}): TileDef => ({ id, theme, group, name, slot, svg, ...extra });

export const TILES: TileDef[] = [
  // Житло
  T('home-parquet', 'home', 'floor', 'Паркет', 'floor', (r) => floorPlanks(r)),
  T('home-tile', 'home', 'floor', 'Плитка', 'floor', (r) => floorTiles(r, 3)),
  T('home-wall', 'home', 'wall', 'Стіна', 'wall', (r, s) => wall(r, s, { texture: 'plaster' })),
  T('home-wall-brick', 'home', 'wall', 'Цегляна стіна', 'wall', (r, s) => wall(r, s, { texture: 'brick' })),
  T('home-door', 'home', 'door', 'Стіна з дверима', 'wall', (r, s) => wall(r, s, { texture: 'plaster', hole: { u0: 0.3, u1: 0.72, w0: 0, w1: 46, kind: 'door' } })),
  T('home-window', 'home', 'window', 'Стіна з вікном', 'wall', (r, s) => wall(r, s, { texture: 'plaster', hole: { u0: 0.25, u1: 0.75, w0: 22, w1: 48, kind: 'window' } })),
  T('home-stairs', 'home', 'stairs', 'Сходи', 'object', (r) => stairs(r)),
  T('home-ladder', 'home', 'stairs', 'Драбина', 'object', (r) => ladder(r)),
  T('home-table', 'home', 'furniture', 'Стіл', 'object', (r) => table(r)),
  T('home-chair', 'home', 'furniture', 'Стілець', 'object', (r) => chair(r)),
  T('home-bed', 'home', 'furniture', 'Ліжко', 'object', (r) => bed(r)),
  T('home-sofa', 'home', 'furniture', 'Диван', 'object', (r) => sofa(r)),
  T('home-wardrobe', 'home', 'furniture', 'Шафа', 'object', (r) => wardrobe(r)),
  T('home-box', 'home', 'props', 'Коробка', 'object', (r) => crate(r, 0.3, 0.3, 0.4, 18)),
  T('home-ceiling', 'home', 'ceiling', 'Стеля', 'ceiling', (r) => ceilingSlab(r)),
  // Індустріальне
  T('ind-concrete', 'industrial', 'floor', 'Бетон', 'floor', (r) => floorConcrete(r), { baseTex: 'stipple' }),
  T('ind-grating', 'industrial', 'floor', 'Решітка', 'floor', (r) => floorGrating(r)),
  T('ind-slabs', 'industrial', 'floor', 'Плити', 'floor', (r) => floorTiles(r, 2), { baseTex: 'stipple' }),
  T('ind-wall-brick', 'industrial', 'wall', 'Цегла', 'wall', (r, s) => wall(r, s, { texture: 'brick' })),
  T('ind-wall-metal', 'industrial', 'wall', 'Профлист', 'wall', (r, s) => wall(r, s, { texture: 'corrugated' })),
  T('ind-rollup', 'industrial', 'door', 'Ролета', 'wall', (r, s) => wall(r, s, { texture: 'corrugated', hole: { u0: 0.12, u1: 0.88, w0: 0, w1: 50, kind: 'rollup' } })),
  T('ind-door', 'industrial', 'door', 'Металеві двері', 'wall', (r, s) => wall(r, s, { texture: 'brick', hole: { u0: 0.32, u1: 0.7, w0: 0, w1: 46, kind: 'metal' } })),
  T('ind-window', 'industrial', 'window', 'Вікно цеху', 'wall', (r, s) => wall(r, s, { texture: 'brick', hole: { u0: 0.15, u1: 0.85, w0: 30, w1: 56, kind: 'window' } })),
  T('ind-stairs', 'industrial', 'stairs', 'Металеві сходи', 'object', (r) => stairs(r, true)),
  T('ind-ladder', 'industrial', 'stairs', 'Драбина', 'object', (r) => ladder(r)),
  T('ind-shelving', 'industrial', 'props', 'Стелаж', 'object', (r) => shelving(r)),
  T('ind-pallet', 'industrial', 'props', 'Палета з ящиками', 'object', (r) => pallet(r)),
  T('ind-crate', 'industrial', 'props', 'Ящик', 'object', (r) => crate(r)),
  T('ind-barrel', 'industrial', 'props', 'Бочка', 'object', (r) => barrel(r)),
  T('ind-bench', 'industrial', 'props', 'Верстак', 'object', (r) => workbench(r)),
  // Природа
  T('nat-grass', 'nature', 'ground', 'Трава', 'floor', (r) => ground(r, 'grass', 1), { baseTex: 'dense' }),
  T('nat-dirt', 'nature', 'ground', 'Земля', 'floor', (r) => ground(r, 'dirt', 2), { baseTex: 'dense' }),
  T('nat-gravel', 'nature', 'ground', 'Гравій', 'floor', (r) => ground(r, 'gravel', 3), { baseTex: 'dense' }),
  T('nat-hill', 'nature', 'ground', 'Пагорб (рівень)', 'floor', (r) => hill(r), { solid: true }),
  T('nat-cliff', 'nature', 'rocks', 'Скеля (2 рівні)', 'floor', (r) => cliff(r), { solid: true }),
  T('nat-cave-wall', 'nature', 'wall', 'Стіна печери', 'wall', (r, s) => caveWall(r, s)),
  T('nat-boulder', 'nature', 'rocks', 'Валун', 'object', (r) => boulder(r)),
  T('nat-stones', 'nature', 'rocks', 'Каміння', 'object', (r) => boulder(r, 40, 0.5)),
  T('nat-bush', 'nature', 'plants', 'Кущ', 'object', (r) => bush(r)),
  T('nat-tree', 'nature', 'plants', 'Дерево', 'object', (r) => tree(r)),
];

const BY_ID = new Map(TILES.map((t) => [t.id, t]));
export function tileById(id: string): TileDef | undefined {
  return BY_ID.get(id);
}

/** which model slot a tile goes in; walls go to the side the user picked */
export function slotFor(t: TileDef, wallSide: 'wallN' | 'wallW'): Slot {
  return t.slot === 'wall' ? wallSide : t.slot;
}
