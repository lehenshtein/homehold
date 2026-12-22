// Street theme: roads, facades, vehicles and street furniture.
import type { Slot } from '../model';
import { HATCH, INK, PAPER, Pen, rng, SHADE, STIPPLE, STIPPLE_DENSE, type Fill, type Pt } from '../draw';
import { T, wallPen, WALL_H, WALL_T, type TileDef } from '../tile-kit';

// ---------- helpers ----------

const PX = 39; // px height that looks as long as one cell edge
const n1 = (n: number) => Math.round(n * 10) / 10;

/** fill of a face whose normal runs along local u / v after rotation (right = shaded) */
const faceU = (rot: number): Fill => (rot % 2 ? PAPER : SHADE);
const faceV = (rot: number): Fill => (rot % 2 ? SHADE : PAPER);

/** start an empty depth-sorted part, for shapes that are not boxes */
const part = (p: Pen, u: number, v: number, w: number): Pen => p.box(u, v, u, v, w, w, { top: 'none', sw: 0 });

/** upright disc whose axis runs along local u or v */
function disc(p: Pen, axis: 'u' | 'v', u: number, v: number, w: number, r: number, fill: Fill, sw = 1): Pen {
  const pts: Pt[] = [];
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    const d = Math.cos(a) * r, h = w + Math.sin(a) * r * PX;
    pts.push(axis === 'v' ? p.p(u + d, v, h) : p.p(u, v + d, h));
  }
  return p.poly(pts, fill, sw);
}

type Prof = Array<[number, number]>;

/**
 * Convex (u,w) profile, listed counter-clockwise, extruded from v0 to v1.
 * Edges lying on u = seam are a cut face (half of a two-cell object) and get
 * only a thin outline. Returns the v of the side the viewer sees.
 */
function extrude(p: Pen, rot: number, prof: Prof, v0: number, v1: number, o: { seam?: number; sw?: number; fill?: Fill } = {}): number {
  const sw = o.sw ?? 2;
  const su = p.visible('+u') ? 1 : -1;
  const V = p.visible('+v') ? v1 : v0;
  const onSeam = (u: number) => o.seam !== undefined && Math.abs(u - o.seam) < 0.001;
  const edges = prof.map((a, i) => [a, prof[(i + 1) % prof.length]] as const);
  for (const [[ua, wa], [ub, wb]] of edges) {
    const du = ub - ua, dw = wb - wa;
    if (dw * su - du * 32 <= 0.01) continue;
    const fill = o.fill ?? (Math.abs(dw) / PX > Math.abs(du) ? faceU(rot) : PAPER);
    const q: Array<[number, number, number]> = [[ua, v0, wa], [ub, v0, wb], [ub, v1, wb], [ua, v1, wa]];
    if (onSeam(ua) && onSeam(ub)) {
      p.quad(q, fill, 0.8);
      continue;
    }
    p.shade(q.map(([u, v, w]) => p.p(u, v, w)), fill);
    p.seg(ua, v0, wa, ub, v0, wb, sw).seg(ua, v1, wa, ub, v1, wb, sw);
    if (!onSeam(ua)) p.seg(ua, v0, wa, ua, v1, wa, sw);
    if (!onSeam(ub)) p.seg(ub, v0, wb, ub, v1, wb, sw);
  }
  p.shade(prof.map(([u, w]) => p.p(u, V, w)), o.fill ?? faceV(rot));
  for (const [[ua, wa], [ub, wb]] of edges) p.seg(ua, V, wa, ub, V, wb, onSeam(ua) && onSeam(ub) ? 0.8 : sw);
  return V;
}

/** vertical lines on the visible half of an upright cylinder */
function staves(p: Pen, cu: number, cv: number, r: number, w0: number, w1: number, n: number, sw = 0.8): void {
  const [cx, cy] = p.p(cu, cv, 0);
  for (let i = 1; i < n; i++) {
    const a = (i / n) * Math.PI;
    const x = n1(cx - Math.cos(a) * r * 45.25), y = cy + Math.sin(a) * r * 22.63;
    p.line([x, n1(y - w0)], [x, n1(y - w1)], sw);
  }
}

/** horizontal ring line on the visible half of an upright cylinder */
function ring(p: Pen, cu: number, cv: number, r: number, w: number, sw = 1): void {
  const [cx, cy] = p.p(cu, cv, w);
  const rx = n1(r * 45.25), ry = n1(r * 22.63);
  p.path(`M${n1(cx - rx)},${n1(cy)} A${rx},${ry} 0 0 0 ${n1(cx + rx)},${n1(cy)}`, 'none', sw);
}

// ---------- floors ----------

function asphalt(rot: number): Pen {
  const p = new Pen(rot).diamond(0, SHADE, 0.5);
  return p.shade([p.p(0, 0), p.p(1, 0), p.p(1, 1), p.p(0, 1)], STIPPLE);
}

const mark = (p: Pen, u0: number, v0: number, u1: number, v1: number): Pen =>
  p.shade([p.p(u0, v0), p.p(u1, v0), p.p(u1, v1), p.p(u0, v1)], PAPER);

function asphaltPlain(rot: number): string {
  const p = asphalt(rot);
  p.seg(0.2, 0.3, 0, 0.34, 0.36, 0, 0.8).seg(0.34, 0.36, 0, 0.4, 0.5, 0, 0.8).seg(0.34, 0.36, 0, 0.46, 0.33, 0, 0.8);
  return p.toString();
}

function asphaltLine(rot: number): string {
  return mark(asphalt(rot), 0.18, 0.45, 0.82, 0.55).toString();
}

function crosswalk(rot: number): string {
  const p = asphalt(rot);
  for (let i = 0; i < 3; i++) mark(p, 0.05, (i + 0.24) / 3, 0.95, (i + 0.76) / 3);
  return p.toString();
}

function sidewalk(rot: number): string {
  const p = new Pen(rot).diamond(0, PAPER, 1);
  const rows = 4;
  for (const [u0, r, len] of [[0.5, 0, 0.5], [0.25, 1, 0.5], [0, 2, 0.5], [0.75, 3, 0.25]]) {
    const v0 = r / rows, v1 = (r + 1) / rows;
    p.shade([p.p(u0, v0), p.p(u0 + len, v0), p.p(u0 + len, v1), p.p(u0, v1)], STIPPLE);
  }
  for (let r = 0; r < rows; r++) {
    if (r) p.seg(0, r / rows, 0, 1, r / rows, 0, 0.8);
    for (const u of r % 2 ? [0.25, 0.75] : [0.5]) p.seg(u, r / rows, 0, u, (r + 1) / rows, 0, 0.8);
  }
  return p.toString();
}

function curb(rot: number): string {
  const p = new Pen(rot);
  const H = 4, K = 0.84;
  p.box(0, 0, 1, K, 0, H, { sw: 1 });
  p.seg(0, K / 2, H, 1, K / 2, H, 0.8).seg(0.5, 0, H, 0.5, K / 2, H, 0.8);
  p.seg(0.25, K / 2, H, 0.25, K, H, 0.8).seg(0.75, K / 2, H, 0.75, K, H, 0.8);
  p.box(0, K, 1, 1, 0, H, { sw: 1.5 });
  p.seg(0.5, K, H, 0.5, 1, H, 1);
  if (p.visible('+v')) p.seg(0.5, 1, 0, 0.5, 1, H, 1);
  return p.toString();
}

function cobble(rot: number): string {
  const p = new Pen(rot).diamond(0, SHADE, 1);
  const rnd = rng(17);
  const n = 6, g = 0.014;
  for (let r = 0; r < n; r++) {
    // odd rows are shifted by half a stone, with half stones at both ends
    const cuts = r % 2 ? [0, 0.5, 1.5, 2.5, 3.5, 4.5, 5] : [0, 1, 2, 3, 4, 5];
    for (let i = 0; i + 1 < cuts.length; i++) {
      const u0 = cuts[i] / 5 + g, u1 = cuts[i + 1] / 5 - g;
      const v0 = r / n + g, v1 = (r + 1) / n - g;
      const c = 0.02 + rnd() * 0.012;
      p.quad([[u0 + c, v0, 0], [u1 - c, v0, 0], [u1, v0 + c, 0], [u1, v1 - c, 0], [u1 - c, v1, 0], [u0 + c, v1, 0], [u0, v1 - c, 0], [u0, v0 + c, 0]], PAPER, 0.7);
      if (rnd() < 0.22) p.shade([p.p(u0 + c, v0), p.p(u1, v0 + c), p.p(u1 - c, v1), p.p(u0, v1 - c)], STIPPLE);
    }
  }
  return p.toString();
}

function manhole(rot: number): string {
  const p = asphalt(rot);
  const [cx, cy] = p.p(0.5, 0.5);
  p.ellipse(cx, cy, 16.5, 8.3, PAPER, 1.5);
  p.ellipse(cx, cy, 13.5, 6.8, SHADE, 1.2);
  // raised tread: a grid clipped to the lid
  const R = 0.26;
  for (const d of [-0.18, -0.09, 0, 0.09, 0.18]) {
    const h = Math.sqrt(R * R - d * d);
    p.seg(0.5 + d, 0.5 - h, 0, 0.5 + d, 0.5 + h, 0, 0.8).seg(0.5 - h, 0.5 + d, 0, 0.5 + h, 0.5 + d, 0, 0.8);
  }
  for (const d of [-0.16, 0.16]) {
    const [x, y] = p.p(0.5 + d, 0.5 + d / 2);
    p.ellipse(x, y, 1.8, 1, INK, 0);
  }
  return p.toString();
}

// ---------- walls ----------

/** face paint of a wall's front, matching what Pen.box uses for that side */
const front = (slot: Slot): Fill => (slot === 'wallW' ? SHADE : PAPER);

/** rectangle parallel to the wall at depth v */
const pane = (p: Pen, u0: number, u1: number, w0: number, w1: number, v: number, fill: Fill, sw = 1): Pen =>
  p.quad([[u0, v, w0], [u1, v, w0], [u1, v, w1], [u0, v, w1]], fill, sw);

/** wall pieces far-end first, whichever way the wall is mirrored */
function pieces(p: Pen, rot: number, list: Array<[number, number, number, number]>): void {
  for (const [u0, u1, w0, w1] of rot % 2 ? [...list].reverse() : list) p.box(u0, 0, u1, WALL_T, w0, w1);
}

function houseWall(rot: number, slot: Slot): string {
  const p = wallPen(rot, slot);
  p.box(0, 0, 1, WALL_T, 0, WALL_H);
  // rusticated ground course
  for (const w of [18, 26]) p.seg(0, WALL_T, w, 1, WALL_T, w, 0.8);
  for (const u of [0.25, 0.75]) p.seg(u, WALL_T, 18, u, WALL_T, 26, 0.8);
  p.seg(0.5, WALL_T, 10, 0.5, WALL_T, 18, 0.8);
  // bare bricks showing through the render
  for (const [u, w] of [[0.18, 46], [0.27, 42], [0.7, 38], [0.61, 34]]) pane(p, u, u + 0.14, w, w + 4, WALL_T, 'none', 0.7);
  // plinth and cornice
  p.box(0, 0, 1, WALL_T + 0.04, 0, 10, { texLeft: STIPPLE, texRight: STIPPLE, sw: 1.5 });
  p.box(0, 0, 1, WALL_T + 0.05, 58, WALL_H, { sw: 1.5 });
  return p.toString();
}

function shopfront(rot: number, slot: Slot): string {
  const p = wallPen(rot, slot);
  const v = WALL_T / 2;
  const u0 = 0.07, u1 = 0.93, w0 = 9, w1 = 47;
  pane(p, u0, u1, w0, w1, v, PAPER, 1);
  // reflections
  for (const [a, b] of [[0.14, 0.2], [0.24, 0.27], [0.58, 0.64], [0.68, 0.71]])
    p.shade([p.p(a, v, 14), p.p(b, v, 14), p.p(b + 0.14, v, 36), p.p(a + 0.14, v, 36)], SHADE);
  // frame
  p.seg(0.5, v, w0, 0.5, v, w1, 2.4).seg(u0, v, 39, u1, v, 39, 1.6);
  pieces(p, rot, [[0, u0, 0, WALL_H], [u0, u1, 0, w0], [u0, u1, w1, WALL_H], [u1, 1, 0, WALL_H]]);
  pane(p, 0.14, 0.46, 2, 7, WALL_T, 'none', 0.7);
  pane(p, 0.54, 0.86, 2, 7, WALL_T, 'none', 0.7);
  // sign band
  const s = WALL_T + 0.07;
  p.box(0.03, WALL_T, 0.97, s, 47, 60);
  pane(p, 0.08, 0.92, 49.5, 57.5, s, front(slot), 0.8);
  for (const [a, b] of [[0.2, 0.28], [0.32, 0.38], [0.42, 0.52], [0.56, 0.62], [0.66, 0.8]]) p.seg(a, s, 53.5, b, s, 53.5, 3);
  return p.toString();
}

function entrance(rot: number, slot: Slot): string {
  const p = wallPen(rot, slot);
  const v = WALL_T / 2;
  const u0 = 0.28, u1 = 0.72, w0 = 4, w1 = 48;
  pane(p, u0, u1, w0, w1, v, SHADE, 1.5);
  if (slot === 'wallW') p.shade([p.p(u0, v, w0), p.p(u1, v, w0), p.p(u1, v, w1), p.p(u0, v, w1)], STIPPLE);
  pane(p, 0.36, 0.64, 26, 43, v, PAPER, 1);
  p.seg(0.5, v, 26, 0.5, v, 43, 0.8);
  pane(p, 0.36, 0.64, 8, 21, v, 'none', 0.9);
  p.seg(0.67, v, 21, 0.67, v, 28, 2);
  pieces(p, rot, [[0, u0, 0, WALL_H], [u0, u1, 0, w0], [u0, u1, w1, WALL_H], [u1, 1, 0, WALL_H]]);
  // house number and a bell
  pane(p, 0.8, 0.92, 38, 44, WALL_T, PAPER, 1);
  p.seg(0.84, WALL_T, 41, 0.88, WALL_T, 41, 1.6);
  p.seg(0.8, WALL_T, 26, 0.8, WALL_T, 28, 2);
  // step and canopy
  p.box(0.22, WALL_T, 0.78, WALL_T + 0.16, 0, 4, { sw: 1.5 });
  for (const u of rot % 2 ? [0.76, 0.24] : [0.24, 0.76]) p.seg(u, WALL_T, 41, u, WALL_T + 0.24, 50, 1.4);
  p.box(0.18, WALL_T, 0.82, WALL_T + 0.3, 50, 54, { sw: 1.8 });
  return p.toString();
}

function fence(rot: number, slot: Slot): string {
  const p = wallPen(rot, slot);
  const v = 0.06;
  for (let i = 1; i < 10; i++) p.seg(i / 10, v, 3, i / 10, v, 44, 1.5);
  for (const w of [7, 36]) p.box(0, 0.035, 1, 0.085, w, w + 2.5, { sw: 1 });
  for (const u of rot % 2 ? [0.93, 0] : [0, 0.93]) {
    p.box(u, 0.02, u + 0.07, 0.1, 0, 47, { sw: 1.3 });
    p.box(u - 0.01, 0.01, u + 0.08, 0.11, 47, 49, { sw: 1 });
  }
  return p.toString();
}

// ---------- vehicles ----------

function tyre(p: Pen, u: number, v0: number, v1: number, r: number, hub = 0.5): void {
  const near = p.visible('+v') ? v1 : v0;
  const far = p.visible('+v') ? v0 : v1;
  const w = r * PX;
  for (const v of [far, (far + near) / 2, near]) disc(p, 'v', u, v, w, r, INK, 1);
  if (hub) disc(p, 'v', u, near, w, r * hub, PAPER, 0.8);
}

/** glass: hatched so it reads on both lit and shaded sides */
function glass(p: Pen, pts: Array<[number, number, number]>): void {
  p.quad(pts, SHADE, 1);
  p.shade(pts.map(([u, v, w]) => p.p(u, v, w)), HATCH);
}

// body and cabin width, shared by both halves so they meet at the seam
const CAR = { v0: 0.12, v1: 0.88, c0: 0.17, c1: 0.83 };

/** dark underside seen between the wheels and under the bumpers */
function carUnder(p: Pen, rot: number, u0: number, u1: number, seam: number): void {
  extrude(p, rot, [[u0, 1], [u1, 1], [u1, 7], [u0, 7]], CAR.v0 + 0.05, CAR.v1 - 0.05, { sw: 0.5, fill: INK, seam });
}

function carWheel(p: Pen, u: number, V: number): void {
  disc(p, 'v', u, V, 6.8, 0.18, INK, 0.5);
  disc(p, 'v', u, V, 6.8, 0.095, PAPER, 1);
}

function carFront(rot: number): string {
  const p = new Pen(rot);
  const { v0, v1, c0, c1 } = CAR;
  carUnder(p, rot, 0, 0.86, 0);
  const V = extrude(p, rot, [[0, 5], [0.9, 5], [0.94, 8], [0.94, 15], [0.88, 18.5], [0.46, 21], [0, 21]], v0, v1, { seam: 0 });
  // bonnet creases
  p.seg(0.5, 0.26, 20.8, 0.87, 0.3, 18.6, 0.8).seg(0.5, 0.74, 20.8, 0.87, 0.7, 18.6, 0.8);
  if (p.visible('+u')) {
    // headlights, grille, number plate
    const e = 0.94;
    for (const [a, b] of [[0.15, 0.3], [0.7, 0.85]]) p.quad([[e, a, 11], [e, b, 11], [e, b, 15], [e, a, 15]], PAPER, 1);
    p.quad([[e, 0.35, 11.5], [e, 0.65, 11.5], [e, 0.65, 14.5], [e, 0.35, 14.5]], INK, 0.8);
    p.quad([[e, 0.4, 8], [e, 0.6, 8], [e, 0.6, 10.4], [e, 0.4, 10.4]], PAPER, 0.8);
  }
  // door, handle, wheel
  p.seg(0.42, V, 20, 0.42, V, 9, 0.8).seg(0.42, V, 9, 0.36, V, 7, 0.8).seg(0.36, V, 7, 0, V, 7, 0.8);
  p.seg(0.05, V, 17, 0.13, V, 17, 1.6);
  carWheel(p, 0.64, V);
  // cabin
  const C = extrude(p, rot, [[0, 21], [0.48, 21], [0.14, 36], [0, 36]], c0, c1, { seam: 0 });
  if (p.visible('+u')) glass(p, [[0.45, c0 + 0.05, 22.5], [0.45, c1 - 0.05, 22.5], [0.17, c1 - 0.08, 34.5], [0.17, c0 + 0.08, 34.5]]);
  glass(p, [[0.04, C, 22.5], [0.37, C, 22.5], [0.13, C, 33.5], [0.04, C, 33.5]]);
  // wing mirror
  const m = C + (p.visible('+v') ? 0.08 : -0.08);
  p.quad([[0.33, m, 21], [0.41, m, 21], [0.41, m, 25], [0.33, m, 25]], faceV(rot), 1.2);
  return p.toString();
}

function carRear(rot: number): string {
  const p = new Pen(rot);
  const { v0, v1, c0, c1 } = CAR;
  carUnder(p, rot, 0.14, 1, 1);
  const V = extrude(p, rot, [[0.1, 5], [1, 5], [1, 21], [0.1, 21], [0.06, 18], [0.06, 8]], v0, v1, { seam: 1 });
  if (p.visible('-u')) {
    // tail lights, number plate, bumper line
    const e = 0.06;
    for (const [a, b] of [[0.14, 0.27], [0.73, 0.86]]) p.quad([[e, a, 13], [e, b, 13], [e, b, 17], [e, a, 17]], INK, 0.8);
    p.quad([[e, 0.39, 12], [e, 0.61, 12], [e, 0.61, 15.5], [e, 0.39, 15.5]], PAPER, 0.8);
    p.seg(e, v0, 10, e, v1, 10, 0.8);
  }
  p.seg(0.6, V, 20, 0.6, V, 14, 0.8).seg(0.6, V, 14, 0.66, V, 7, 0.8).seg(0.66, V, 7, 1, V, 7, 0.8);
  p.seg(0.64, V, 17, 0.72, V, 17, 1.6);
  carWheel(p, 0.36, V);
  const C = extrude(p, rot, [[0.34, 21], [1, 21], [1, 36], [0.58, 36]], c0, c1, { seam: 1 });
  if (p.visible('-u')) glass(p, [[0.37, c0 + 0.05, 22.5], [0.37, c1 - 0.05, 22.5], [0.55, c1 - 0.08, 34.5], [0.55, c0 + 0.08, 34.5]]);
  glass(p, [[0.46, C, 22.5], [0.96, C, 22.5], [0.96, C, 33.5], [0.62, C, 33.5]]);
  return p.toString();
}

function bike(rot: number): string {
  const p = new Pen(rot);
  const v = 0.5, r = 0.21, w = r * PX;
  const rear = 0.23, fr = 0.77;
  for (const u of [rear, fr]) {
    disc(p, 'v', u, v, w, r, 'none', 2.2);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI + 0.3;
      const du = Math.cos(a) * r, dw = Math.sin(a) * w;
      p.seg(u - du, v, w - dw, u + du, v, w + dw, 0.5);
    }
  }
  // frame: chain stay, seat stay, seat tube, down tube, top tube, fork
  const bb: [number, number] = [0.46, 7.5], seat: [number, number] = [0.38, 21], head: [number, number] = [0.68, 22];
  const tube = (a: [number, number], b: [number, number], sw = 2) => p.seg(a[0], v, a[1], b[0], v, b[1], sw);
  tube([rear, w], bb);
  tube([rear, w], seat, 1.6);
  tube(bb, [0.365, 24.5]);
  tube(bb, [0.69, 19.5]);
  tube(seat, head);
  tube([fr, w], [0.66, 27]);
  // saddle, handlebar, cranks
  p.seg(0.29, v, 25, 0.43, v, 25, 3.4);
  p.seg(0.66, v - 0.17, 28, 0.66, v + 0.17, 28, 2);
  p.seg(0.66, v - 0.17, 28, 0.6, v - 0.17, 28, 2.6).seg(0.66, v + 0.17, 28, 0.6, v + 0.17, 28, 2.6);
  disc(p, 'v', bb[0], v, bb[1], 0.06, PAPER, 1.2);
  p.seg(bb[0], v, bb[1], 0.51, v + 0.05, 3, 1.4).seg(0.51, v + 0.02, 3, 0.51, v + 0.11, 3, 2);
  p.seg(bb[0], v, bb[1], 0.41, v - 0.05, 12, 1.4).seg(0.41, v - 0.11, 12, 0.41, v - 0.02, 12, 2);
  return p.toString();
}

function scooter(rot: number): string {
  const p = new Pen(rot);
  const v0 = 0.37, v1 = 0.63;
  const rearEnd = () => {
    tyre(p, 0.24, 0.45, 0.55, 0.13);
    const V = extrude(p, rot, [[0.12, 9], [0.4, 6], [0.48, 8], [0.46, 20], [0.12, 20], [0.07, 15]], v0, v1, { sw: 1.6 });
    p.seg(0.14, V, 15, 0.42, V, 13, 0.8);
    if (p.visible('-u')) p.quad([[0.075, 0.44, 15.5], [0.075, 0.56, 15.5], [0.11, 0.56, 19], [0.11, 0.44, 19]], INK, 0.8);
    // saddle
    extrude(p, rot, [[0.1, 20], [0.47, 20], [0.48, 23], [0.3, 24.5], [0.1, 25]], v0 + 0.03, v1 - 0.03, { sw: 1.2, fill: INK });
  };
  const board = () => {
    extrude(p, rot, [[0.42, 6], [0.72, 6], [0.72, 9], [0.42, 9]], v0, v1, { sw: 1.5 });
  };
  const frontEnd = () => {
    const wheel = () => {
      tyre(p, 0.84, 0.45, 0.55, 0.13);
      extrude(p, rot, [[0.76, 9], [0.94, 8], [0.9, 12], [0.76, 13]], 0.43, 0.57, { sw: 1.3 });
    };
    const shield = () => {
      extrude(p, rot, [[0.7, 6], [0.78, 7], [0.7, 30], [0.64, 30]], v0 - 0.02, v1 + 0.02, { sw: 1.6 });
    };
    for (const f of p.visible('+u') ? [shield, wheel] : [wheel, shield]) f();
    // handlebar with grips, mirrors and the headlight
    p.seg(0.66, 0.28, 33, 0.66, 0.72, 33, 2.4);
    for (const s of [-1, 1]) {
      p.seg(0.66, 0.5 + 0.13 * s, 33, 0.66, 0.5 + 0.19 * s, 41, 1);
      disc(p, 'u', 0.66, 0.5 + 0.2 * s, 42, 0.05, PAPER, 1.1);
    }
    extrude(p, rot, [[0.62, 30], [0.72, 30], [0.72, 36], [0.64, 36]], 0.42, 0.58, { sw: 1.3 });
    if (p.visible('+u')) disc(p, 'u', 0.725, 0.5, 33, 0.06, PAPER, 1);
  };
  for (const f of p.visible('+u') ? [rearEnd, board, frontEnd] : [frontEnd, board, rearEnd]) f();
  return p.toString();
}

// ---------- street furniture ----------

function bench(rot: number): string {
  const p = new Pen(rot);
  for (const v of [0.14, 0.78]) p.box(0.32, v, 0.7, v + 0.08, 0, 13, { sw: 1.3, left: SHADE, right: SHADE });
  for (const u of [0.3, 0.45, 0.6]) p.box(u, 0.04, u + 0.12, 0.96, 13, 16, { sw: 1.3 });
  for (const v of [0.16, 0.8]) p.box(0.26, v, 0.3, v + 0.05, 13.5, 34, { sw: 1.1 });
  for (const w of [20, 28]) p.box(0.3, 0.04, 0.34, 0.96, w, w + 6, { sw: 1.3 });
  return p.toString();
}

function lamp(rot: number): string {
  const p = new Pen(rot);
  p.cylinder(0.42, 0.5, 0.11, 0, 4);
  p.cylinder(0.42, 0.5, 0.065, 4, 16);
  p.cylinder(0.42, 0.5, 0.036, 16, 72);
  ring(p, 0.42, 0.5, 0.036, 46);
  // curved arm
  const a = p.p(0.42, 0.5, 70), b = p.p(0.44, 0.5, 80), c = p.p(0.66, 0.5, 80);
  p.path(`M${a.join(',')} Q${b.join(',')} ${c.join(',')}`, 'none', 4);
  // luminaire: lit underside, housing on top
  p.box(0.62, 0.41, 0.98, 0.59, 75, 77, { left: PAPER, right: PAPER, sw: 1 });
  p.box(0.6, 0.39, 1, 0.61, 77, 81, { sw: 1.5 });
  return p.toString();
}

function bin(rot: number): string {
  const p = new Pen(rot);
  p.cylinder(0.5, 0.5, 0.17, 0, 3);
  p.cylinder(0.5, 0.5, 0.2, 3, 25);
  staves(p, 0.5, 0.5, 0.2, 5, 21, 8);
  ring(p, 0.5, 0.5, 0.2, 21);
  p.cylinder(0.5, 0.5, 0.22, 25, 28, PAPER);
  const [cx, cy] = p.p(0.5, 0.5, 28);
  p.ellipse(cx, cy, 6.8, 3.4, INK, 1);
  return p.toString();
}

function dumpster(rot: number): string {
  const p = new Pen(rot);
  const v0 = 0.08, v1 = 0.92;
  for (const v of p.visible('+v') ? [0.16, 0.76] : [0.76, 0.16])
    for (const u of p.visible('+u') ? [0.28, 0.68] : [0.68, 0.28]) tyre(p, u, v, v + 0.07, 0.065, 0);
  const V = extrude(p, rot, [[0.24, 5], [0.72, 5], [0.82, 31], [0.16, 31]], v0, v1);
  if (p.visible('+u')) {
    for (const v of [0.25, 0.42, 0.58, 0.75]) p.seg(0.732, v, 8, 0.8, v, 26, 1);
    p.seg(0.808, v0, 28, 0.808, v1, 28, 1);
  } else {
    for (const v of [0.3, 0.7]) p.seg(0.23, v, 8, 0.175, v, 26, 1);
  }
  // lifting pin on the side
  p.seg(0.18, V, 25, 0.79, V, 25, 1);
  disc(p, 'v', 0.49, V, 18, 0.07, INK, 1);
  // lid, hinged at the back
  extrude(p, rot, [[0.12, 31], [0.86, 31], [0.86, 34], [0.6, 40], [0.12, 41]], v0 - 0.03, v1 + 0.03);
  p.seg(0.14, 0.5, 40.9, 0.6, 0.5, 40, 0.8);
  if (p.visible('+u')) p.seg(0.6, 0.5, 40, 0.86, 0.5, 34, 0.8).seg(0.86, 0.4, 32.5, 0.86, 0.6, 32.5, 2);
  return p.toString();
}

function hydrant(rot: number): string {
  const p = new Pen(rot);
  const c = 0.5;
  const nozzle = (axis: 'u' | 'v', s: number, r: number, w: number, facing: boolean) => {
    const at = (d: number, rad: number, fill: Fill, sw: number) => disc(p, axis, axis === 'u' ? c + d * s : c, axis === 'v' ? c + d * s : c, w, rad, fill, sw);
    for (const d of facing ? [0.11, 0.15, 0.19] : [0.19, 0.15, 0.11]) at(d, r, facing && d === 0.19 ? PAPER : SHADE, 1.3);
    if (facing) at(0.2, 0.025, INK, 0.5);
  };
  const side = p.visible('+v') ? 1 : -1;
  p.cylinder(c, c, 0.2, 0, 3);
  // nozzles on the far side go behind the barrel
  nozzle('v', -side, 0.065, 20, false);
  if (!p.visible('+u')) nozzle('u', 1, 0.085, 15, false);
  p.cylinder(c, c, 0.125, 3, 25);
  p.cylinder(c, c, 0.165, 25, 28);
  const [cx, cy] = p.p(c, c, 28);
  p.path(`M${n1(cx - 5.8)},${n1(cy)} C${n1(cx - 5.8)},${n1(cy - 10)} ${n1(cx + 5.8)},${n1(cy - 10)} ${n1(cx + 5.8)},${n1(cy)} A5.8,2.9 0 0 1 ${n1(cx - 5.8)},${n1(cy)} Z`, PAPER, 1.8);
  p.cylinder(c, c, 0.04, 34, 38);
  nozzle('v', side, 0.065, 20, true);
  if (p.visible('+u')) nozzle('u', 1, 0.085, 15, true);
  return p.toString();
}

function bollard(rot: number): string {
  const p = new Pen(rot);
  const c = 0.5;
  p.cylinder(c, c, 0.14, 0, 2.5);
  p.cylinder(c, c, 0.085, 2.5, 28);
  // reflective band
  p.cylinder(c, c, 0.085, 19, 24, PAPER);
  p.cylinder(c, c, 0.085, 24, 28);
  const [cx, cy] = p.p(c, c, 28);
  p.path(`M${n1(cx - 3.8)},${n1(cy)} C${n1(cx - 3.8)},${n1(cy - 5.5)} ${n1(cx + 3.8)},${n1(cy - 5.5)} ${n1(cx + 3.8)},${n1(cy)} A3.8,1.9 0 0 1 ${n1(cx - 3.8)},${n1(cy)} Z`, PAPER, 1.8);
  return p.toString();
}

function sign(rot: number): string {
  const p = new Pen(rot);
  const w = 66, r = 0.29, e = 0.54;
  const pole = () => p.cylinder(0.5, 0.5, 0.032, 2.5, 76);
  const plate = (v0: number, v1: number, w0: number, w1: number, fill: Fill, sw: number) => p.quad([[e, v0, w0], [e, v1, w0], [e, v1, w1], [e, v0, w1]], fill, sw);
  p.cylinder(0.5, 0.5, 0.11, 0, 2.5);
  if (p.visible('+u')) {
    // no entry, with a small plate below
    pole();
    disc(p, 'u', e, 0.5, w, r, PAPER, 2);
    disc(p, 'u', e, 0.5, w, r - 0.045, INK, 0.5);
    plate(0.34, 0.66, w - 2.4, w + 2.4, PAPER, 0.5);
    plate(0.28, 0.72, 43, 51, PAPER, 1.5);
    p.seg(e, 0.36, 47, e, 0.64, 47, 1.6);
  } else {
    // back of the plates, pole and brackets in front of them
    disc(p, 'u', e, 0.5, w, r, SHADE, 2);
    plate(0.28, 0.72, 43, 51, SHADE, 1.5);
    pole();
    for (const h of [47, 60, 72]) p.seg(0.47, 0.4, h, 0.47, 0.6, h, 1.8);
  }
  return p.toString();
}

function planter(rot: number): string {
  const p = new Pen(rot);
  p.box(0.12, 0.12, 0.88, 0.88, 0, 11, { texLeft: STIPPLE, texRight: STIPPLE });
  p.box(0.07, 0.07, 0.93, 0.93, 11, 15);
  const soil = [p.p(0.15, 0.15, 15), p.p(0.85, 0.15, 15), p.p(0.85, 0.85, 15), p.p(0.15, 0.85, 15)];
  p.poly(soil, SHADE, 1).shade(soil, STIPPLE_DENSE);
  // clumps of leaves with flowers, back to front
  const rnd = rng(31);
  const spots: Array<{ at: Pt; h: number; dark: boolean }> = [];
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) spots.push({ at: p.p(0.26 + i * 0.24, 0.26 + j * 0.24, 15), h: 8 + rnd() * 4, dark: (i + j) % 2 === 1 });
  spots.sort((a, b) => a.at[1] - b.at[1] || a.at[0] - b.at[0]);
  for (const { at: [x, y], h, dark } of spots) {
    p.ellipse(x, y - 2.5, 5.6, 4, PAPER, 1.2);
    p.path(`M${n1(x - 3)},${n1(y - 2)} q1.5,-2 3,0 M${n1(x + 0.5)},${n1(y - 1)} q1.5,-2 3,0`, 'none', 0.8);
    p.line([n1(x), n1(y - 4)], [n1(x), n1(y - h)], 1);
    p.ellipse(x, y - h, 2.9, 2.5, dark ? INK : PAPER, 1.2);
    p.ellipse(x, y - h, 1, 0.9, dark ? PAPER : INK, 0);
  }
  return p.toString();
}

function barrier(rot: number): string {
  const p = new Pen(rot);
  for (const v of [0.14, 0.78]) {
    p.box(0.22, v, 0.78, v + 0.08, 0, 4, { sw: 1.3 });
    p.box(0.47, v + 0.01, 0.53, v + 0.07, 4, 36, { sw: 1.2 });
  }
  // striped boards, painted on both sides
  const U = p.visible('+u') ? 0.56 : 0.44;
  for (const [w0, w1] of [[12, 20], [26, 36]]) {
    p.box(0.44, 0.03, 0.56, 0.97, w0, w1, { left: PAPER, right: PAPER, sw: 1.6 });
    const lean = 0.09;
    for (let i = 0; i < 4; i++) {
      const v = 0.07 + i * 0.22;
      p.shade([p.p(U, v, w0), p.p(U, v + 0.11, w0), p.p(U, v + 0.11 + lean, w1), p.p(U, v + lean, w1)], INK);
    }
  }
  // warning lamps
  for (const v of [0.18, 0.82]) {
    part(p, 0.5, v, 37);
    p.cylinder(0.5, v, 0.05, 36, 38);
    const [x, y] = p.p(0.5, v, 41.5);
    p.ellipse(x, y, 3.6, 3.8, PAPER, 1.5);
    p.ellipse(x + 1, y + 0.6, 1.6, 2, SHADE, 0);
  }
  return p.toString();
}

function treeGrate(rot: number): string {
  const p = new Pen(rot);
  p.quad([[0.1, 0.1, 0], [0.9, 0.1, 0], [0.9, 0.9, 0], [0.1, 0.9, 0]], PAPER, 1.8);
  p.quad([[0.16, 0.16, 0], [0.84, 0.16, 0], [0.84, 0.84, 0], [0.16, 0.84, 0]], SHADE, 1);
  // slots, a cross bar and the opening round the trunk
  for (let i = 1; i < 8; i++) {
    const t = 0.16 + (0.68 * i) / 8;
    p.seg(t, 0.16, 0, t, 0.84, 0, 1.1);
  }
  p.seg(0.16, 0.5, 0, 0.84, 0.5, 0, 1.6);
  const [cx, cy] = p.p(0.5, 0.5, 0);
  p.ellipse(cx, cy, 8, 4, PAPER, 1.2);
  p.ellipse(cx, cy, 8, 4, STIPPLE_DENSE, 0);
  p.cylinder(0.5, 0.5, 0.055, 0, 40);
  p.line([cx, cy - 32], [cx - 7, cy - 42], 2).line([cx, cy - 30], [cx + 7, cy - 40], 2);
  // crown: outlines first, then the fills, so the clumps merge into one shape
  const crown: Array<[number, number, number]> = [[-9, -45, 11], [9, -45, 11], [-12, -57, 11], [12, -57, 11], [-7, -69, 11], [7, -69, 11], [0, -77, 10], [0, -56, 14]];
  for (const [dx, dy, r] of crown) p.ellipse(cx + dx, cy + dy, r, r * 0.92, PAPER, 4);
  for (const [dx, dy, r] of crown) p.ellipse(cx + dx, cy + dy, r, r * 0.92, PAPER, 0);
  for (const [dx, dy, r] of [[12, -46, 7], [15, -57, 7], [10, -68, 6]]) p.ellipse(cx + dx, cy + dy, r, r, SHADE, 0);
  const rnd = rng(23 + rot);
  for (let i = 0; i < 18; i++) {
    const a = rnd() * Math.PI * 2, k = Math.sqrt(rnd());
    const x = cx + Math.cos(a) * 17 * k - 2.5, y = cy - 60 + Math.sin(a) * 21 * k;
    p.path(`M${n1(x)},${n1(y)} q2.5,-2.4 5,0`, 'none', 0.9);
  }
  return p.toString();
}

// ---------- catalogue ----------

export const STREET_TILES: TileDef[] = [
  T('st-asphalt', 'street', 'floor', 'Асфальт', 'floor', (r) => asphaltPlain(r), { baseTex: 'stipple' }),
  T('st-asphalt-line', 'street', 'floor', 'Асфальт з розміткою', 'floor', (r) => asphaltLine(r), { baseTex: 'stipple' }),
  T('st-crosswalk', 'street', 'floor', 'Пішохідний перехід', 'floor', (r) => crosswalk(r), { baseTex: 'stipple' }),
  T('st-sidewalk', 'street', 'floor', 'Тротуарна плитка', 'floor', (r) => sidewalk(r), { baseTex: 'stipple' }),
  T('st-curb', 'street', 'floor', 'Бордюр', 'floor', (r) => curb(r), { baseTex: 'stipple' }),
  T('st-cobble', 'street', 'floor', 'Бруківка', 'floor', (r) => cobble(r), { baseTex: 'dense' }),
  T('st-manhole', 'street', 'floor', 'Люк', 'floor', (r) => manhole(r), { baseTex: 'stipple' }),
  T('st-wall', 'street', 'wall', 'Стіна будинку', 'wall', (r, s) => houseWall(r, s)),
  T('st-shopfront', 'street', 'window', 'Вітрина', 'wall', (r, s) => shopfront(r, s)),
  T('st-entrance', 'street', 'door', 'Вхідні двері', 'wall', (r, s) => entrance(r, s)),
  T('st-fence', 'street', 'fences', 'Металевий паркан', 'wall', (r, s) => fence(r, s)),
  // the whole car, offered in the picker: placing it places both halves (rear here, front one cell ahead)
  T('st-car', 'street', 'vehicles', 'Авто', 'object', (r) => {
    // picker thumbnail only: both halves, shifted half a cell back/forward along the car
    const [fx, fy] = [[16, 8], [-16, 8], [-16, -8], [16, -8]][((r % 4) + 4) % 4];
    return `<g transform="scale(0.7) translate(${-fx},${-fy + 6})">${carRear(r)}</g><g transform="scale(0.7) translate(${fx},${fy + 6})">${carFront(r)}</g>`;
  }, { parts: [{ tile: 'st-car-rear', du: 0, dv: 0 }, { tile: 'st-car-front', du: 1, dv: 0 }] }),
  T('st-car-front', 'street', 'vehicles', 'Авто (передня половина)', 'object', (r) => carFront(r), { hidden: true }),
  T('st-car-rear', 'street', 'vehicles', 'Авто (задня половина)', 'object', (r) => carRear(r), { hidden: true }),
  T('st-bike', 'street', 'vehicles', 'Велосипед', 'object', (r) => bike(r)),
  T('st-scooter', 'street', 'vehicles', 'Мопед', 'object', (r) => scooter(r)),
  T('st-bench', 'street', 'props', 'Лавка', 'object', (r) => bench(r)),
  T('st-lamp', 'street', 'props', 'Ліхтар', 'object', (r) => lamp(r)),
  T('st-bin', 'street', 'props', 'Урна', 'object', (r) => bin(r)),
  T('st-dumpster', 'street', 'props', 'Сміттєвий бак', 'object', (r) => dumpster(r)),
  T('st-hydrant', 'street', 'props', 'Гідрант', 'object', (r) => hydrant(r)),
  T('st-bollard', 'street', 'props', 'Стовпчик', 'object', (r) => bollard(r)),
  T('st-sign', 'street', 'props', 'Дорожній знак', 'object', (r) => sign(r)),
  T('st-planter', 'street', 'props', 'Клумба', 'object', (r) => planter(r)),
  T('st-barrier', 'street', 'props', "Дорожній бар'єр", 'object', (r) => barrier(r)),
  T('st-tree-grate', 'street', 'plants', 'Дерево в решітці', 'object', (r) => treeGrate(r)),
];
