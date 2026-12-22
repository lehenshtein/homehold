// Home theme: kitchen, bathroom, furniture and small things.
// Furniture stands with its back to the -u side and its front facing +u.
// NOTE: file writes were not permitted in the authoring session, so this module has not been compiled, tested or rendered yet.
import type { Slot } from '../model';
import { HATCH, INK, PAPER, Pen, rng, SHADE, STIPPLE, STIPPLE_DENSE, type Fill, type Pt } from '../draw';
import { T, wallPen, WALL_H, WALL_T, type TileDef } from '../tile-kit';

type Ring = Array<[number, number]>;

// ---------- helpers ----------

/** screen point from already rotated cell coordinates */
const iso = (U: number, V: number, w: number): Pt => [Math.round((U - V) * 320) / 10, Math.round(((U + V) * 16 - 32 - w) * 10) / 10];

/** start a new depth-sorted part without drawing anything (shapes that are not boxes) */
function part(p: Pen, u0: number, v0: number, u1: number, v1: number, w: number): Pen {
  return p.box(u0, v0, u1, v1, w, w, { top: 'none', sw: 0 });
}

/** panel lying on a face u = const */
function panel(p: Pen, u: number, v0: number, v1: number, w0: number, w1: number, fill: Fill = 'none', sw = 1): Pen {
  return p.quad([[u, v0, w0], [u, v1, w0], [u, v1, w1], [u, v0, w1]], fill, sw);
}

/** round shape lying on a face u = const; r in cell units */
function disc(p: Pen, u: number, v: number, w: number, r: number, fill: Fill, sw = 1): Pen {
  const pts: Array<[number, number, number]> = [];
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    pts.push([u, v + Math.cos(a) * r, w + Math.sin(a) * r * 38]);
  }
  return p.quad(pts, fill, sw);
}

/** ellipse outline on a horizontal plane */
function ring(cu: number, cv: number, ru: number, rv = ru, n = 28): Ring {
  const out: Ring = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    out.push([cu + Math.cos(a) * ru, cv + Math.sin(a) * rv]);
  }
  return out;
}

/** flat back at u0, rounded front reaching u1 (toilet bowls, basins) */
function dShape(u0: number, u1: number, cv: number, rv: number, straight: number): Ring {
  const out: Ring = [[u0, cv - rv]];
  const c = u0 + straight;
  for (let i = 0; i <= 16; i++) {
    const a = -Math.PI / 2 + (i / 16) * Math.PI;
    out.push([c + Math.cos(a) * (u1 - c), cv + Math.sin(a) * rv]);
  }
  out.push([u0, cv + rv]);
  return out;
}

/** convex hull of screen points */
function hull(points: Pt[]): Pt[] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (src: Pt[]): Pt[] => {
    const h: Pt[] = [];
    for (const q of src) {
      while (h.length > 1) {
        const a = h[h.length - 2], b = h[h.length - 1];
        if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 0) break;
        h.pop();
      }
      h.push(q);
    }
    return h.slice(0, -1);
  };
  return [...half(pts), ...half([...pts].reverse())];
}

/** solid between two convex outlines with matching points (tapered or straight) */
function solid(p: Pen, bottom: Ring, top: Ring, w0: number, w1: number, topFill: Fill = PAPER, sw = 2): Pen {
  const all = [...bottom, ...top];
  const us = all.map((q) => q[0]), vs = all.map((q) => q[1]);
  part(p, Math.min(...us), Math.min(...vs), Math.max(...us), Math.max(...vs), w0);
  const n = top.length;
  const B = bottom.map(([u, v]) => p.p(u, v, w0));
  const K = top.map(([u, v]) => p.p(u, v, w1));
  const R = top.map(([u, v]) => p.uv(u, v));
  const mu = R.reduce((s, q) => s + q[0], 0) / n, mv = R.reduce((s, q) => s + q[1], 0) / n;
  // side facets turned to the right are shaded
  const dark: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    let nu = R[j][1] - R[i][1], nv = R[i][0] - R[j][0];
    if (nu * ((R[i][0] + R[j][0]) / 2 - mu) + nv * ((R[i][1] + R[j][1]) / 2 - mv) < 0) [nu, nv] = [-nu, -nv];
    if (nu + nv > 1e-6 && nu > nv) dark.push(B[i], B[j], K[j], K[i]);
  }
  const outline = hull([...B, ...K]);
  p.poly(outline, PAPER, sw);
  if (dark.length) p.shade(hull(dark), SHADE);
  p.poly(outline, 'none', sw);
  return p.poly(K, topFill, sw);
}

/** flat outline on a horizontal plane */
function flat(p: Pen, r: Ring, w: number, fill: Fill, sw = 1): Pen {
  return p.poly(r.map(([u, v]) => p.p(u, v, w)), fill, sw);
}

/** rectangular hollow sunk into a horizontal surface at height w */
function recess(p: Pen, u0: number, v0: number, u1: number, v1: number, w: number, depth: number, floor: Fill = PAPER): Pen {
  const [a0, b0] = p.uv(u0, v0), [a1, b1] = p.uv(u1, v1);
  const U0 = Math.min(a0, a1), U1 = Math.max(a0, a1), V0 = Math.min(b0, b1), V1 = Math.max(b0, b1);
  const k = depth / 32;
  const bottom = [iso(U0 + k, V0 + k, w), iso(U1, V0 + k, w), iso(U1, V1, w), iso(U0 + k, V1, w)];
  p.poly([iso(U0, V0, w), iso(U0 + k, V0 + k, w), iso(U0 + k, V1, w), iso(U0, V1, w)], SHADE, 1);
  p.poly([iso(U0, V0, w), iso(U1, V0, w), iso(U1, V0 + k, w), iso(U0 + k, V0 + k, w)], PAPER, 1);
  p.poly(bottom, PAPER, 1);
  if (floor !== PAPER) p.shade(bottom, floor);
  return p.poly([iso(U0, V0, w), iso(U1, V0, w), iso(U1, V1, w), iso(U0, V1, w)], 'none', 1.2);
}

/** tap standing at (u,v) on height w, spout towards +u */
function tap(p: Pen, u: number, v: number, w: number, h: number, reach: number): Pen {
  p.last().seg(u, v, w, u, v, w + h, 2.4).seg(u, v, w + h, u + reach, v, w + h, 2.4);
  return p.seg(u + reach, v, w + h, u + reach, v, w + h - 3, 2.4).seg(u, v - 0.09, w + 1, u, v + 0.09, w + 1, 2);
}

// ---------- floors ----------

function carpet(rot: number): string {
  const p = new Pen(rot).diamond(0, PAPER, 1);
  return p.shade([p.p(0, 0), p.p(1, 0), p.p(1, 1), p.p(0, 1)], STIPPLE_DENSE).toString();
}

function checker(rot: number): string {
  const p = new Pen(rot).diamond(0, PAPER);
  const n = 4;
  for (let i = 0; i < n; i++)
    for (let j = i % 2; j < n; j += 2) p.quad([[i / n, j / n, 0], [(i + 1) / n, j / n, 0], [(i + 1) / n, (j + 1) / n, 0], [i / n, (j + 1) / n, 0]], SHADE, 0.7);
  return p.diamond(0, 'none').toString();
}

// ---------- walls ----------

function paperWall(rot: number, slot: Slot): string {
  const p = wallPen(rot, slot);
  p.box(0, 0, 1, WALL_T, 0, WALL_H);
  const v = WALL_T, lo = 7, hi = WALL_H - 5;
  for (let i = 0; i < 4; i++) {
    const a = i / 4, b = a + 0.125, m = b + 0.0625;
    p.shade([p.p(a, v, lo), p.p(b, v, lo), p.p(b, v, hi), p.p(a, v, hi)], STIPPLE);
    if (i) p.seg(a, v, lo, a, v, hi, 0.7);
    p.seg(b, v, lo, b, v, hi, 0.7);
    for (let k = 0; k < 4; k++) {
      const w = 14 + k * 12 + (i % 2) * 5;
      if (w < hi - 3) p.quad([[m, v, w - 3], [m + 0.03, v, w], [m, v, w + 3], [m - 0.03, v, w]], INK, 0.3);
    }
  }
  p.seg(0, v, hi, 1, v, hi, 1);
  // skirting board
  p.quad([[0, v, 0], [1, v, 0], [1, v, lo], [0, v, lo]], slot === 'wallW' ? SHADE : PAPER, 1.2);
  return p.toString();
}

function lowWall(rot: number, slot: Slot): string {
  const p = wallPen(rot, slot);
  p.box(0, 0, 1, WALL_T, 0, 21);
  p.box(0, 0, 1, WALL_T + 0.04, 21, 25, { sw: 1.5 });
  return p.toString();
}

/** front face, top and end of a full wall; `front` is the outline of the front face */
function wallShell(p: Pen, slot: Slot, front: Ring): void {
  const face = slot === 'wallW' ? SHADE : PAPER, side = slot === 'wallW' ? PAPER : SHADE;
  const end = p.visible('+u') ? 1 : 0;
  p.quad([[end, 0, 0], [end, WALL_T, 0], [end, WALL_T, WALL_H], [end, 0, WALL_H]], side);
  p.quad(front.map(([u, w]) => [u, WALL_T, w] as [number, number, number]), face);
  p.quad([[0, 0, WALL_H], [1, 0, WALL_H], [1, WALL_T, WALL_H], [0, WALL_T, WALL_H]], PAPER);
}

function doorway(rot: number, slot: Slot): string {
  const p = wallPen(rot, slot);
  const a = 0.24, b = 0.76, h = 48, t = 0.06;
  // the one jamb whose inner side faces the viewer
  const jamb = p.visible('+u') ? a : b;
  p.quad([[jamb, 0, 0], [jamb, WALL_T, 0], [jamb, WALL_T, h], [jamb, 0, h]], slot === 'wallW' ? PAPER : SHADE, 1.5);
  p.seg(a, 0, 0, b, 0, 0, 0.8).seg(a, WALL_T, 0, b, WALL_T, 0, 0.8);
  wallShell(p, slot, [[0, 0], [a, 0], [a, h], [b, h], [b, 0], [1, 0], [1, WALL_H], [0, WALL_H]]);
  // casing around the opening
  const casing: Ring = [[a - t, 0], [a, 0], [a, h], [b, h], [b, 0], [b + t, 0], [b + t, h + 4], [a - t, h + 4]];
  p.quad(casing.map(([u, w]) => [u, WALL_T, w] as [number, number, number]), PAPER, 1.2);
  return p.toString();
}

function wideWindow(rot: number, slot: Slot): string {
  const p = wallPen(rot, slot);
  const V = WALL_T, g = V / 2, a = 0.1, b = 0.9, lo = 20, hi = 52;
  wallShell(p, slot, [[0, 0], [1, 0], [1, WALL_H], [0, WALL_H]]);
  const s = p.visible('+u') ? 1 : -1;
  const near = s > 0 ? a : b, far = s > 0 ? b - g : a + g;
  const top = hi - g * 32;
  p.quad([[a, V, lo], [b, V, lo], [b, V, hi], [a, V, hi]], PAPER, 1.5);
  // sill and jamb inside the opening
  p.quad([[near, V, lo], [near, g, lo], [near, g, top], [near, V, hi]], slot === 'wallW' ? PAPER : SHADE, 0.8);
  p.seg(near, g, lo, far, g, lo, 0.8);
  // three panes on the glass plane
  const at = (t: number) => near + (far - near) * t;
  for (const t of [1 / 3, 2 / 3]) p.seg(at(t), g, lo, at(t), g, top, 1.8);
  p.seg(at(1 / 3), g, 42, at(2 / 3), g, 42, 1);
  for (const t of [0.08, 0.42, 0.75]) p.seg(at(t), g, lo + 7, at(t + 0.12), g, lo + 16, 0.7).seg(at(t + 0.06), g, lo + 6, at(t + 0.16), g, lo + 13.5, 0.7);
  // window board
  p.quad([[a - 0.04, V + 0.07, lo - 2.5], [b + 0.04, V + 0.07, lo - 2.5], [b + 0.04, V + 0.07, lo], [a - 0.04, V + 0.07, lo]], slot === 'wallW' ? SHADE : PAPER, 1);
  p.quad([[a - 0.04, V, lo], [b + 0.04, V, lo], [b + 0.04, V + 0.07, lo], [a - 0.04, V + 0.07, lo]], PAPER, 1);
  return p.toString();
}

// ---------- kitchen ----------

const KH = 27; // worktop height

function cabinet(p: Pen, drawers: boolean): Pen {
  p.box(0.13, 0.04, 0.6, 0.96, 0, 3, { sw: 1.2, left: SHADE });
  p.box(0.13, 0.02, 0.66, 0.98, 3, 24);
  if (p.visible('+u')) {
    for (const [a, b, h] of [[0.06, 0.48, 0.42], [0.52, 0.94, 0.58]]) {
      panel(p, 0.66, a, b, 5, drawers ? 16 : 22);
      p.seg(0.66, h, drawers ? 11 : 15, 0.66, h, drawers ? 14 : 19, 1.8);
      if (!drawers) continue;
      panel(p, 0.66, a, b, 17.5, 22.5);
      p.seg(0.66, (a + b) / 2 - 0.06, 20, 0.66, (a + b) / 2 + 0.06, 20, 1.8);
    }
  }
  return p.box(0.13, 0, 0.7, 1, 24, KH);
}

function counter(rot: number): string {
  const p = cabinet(new Pen(rot), true);
  // chopping board with a knife
  p.box(0.28, 0.52, 0.56, 0.88, KH, KH + 1.5, { sw: 1 });
  p.seg(0.36, 0.6, KH + 1.5, 0.36, 0.72, KH + 1.5, 1.6).seg(0.36, 0.72, KH + 1.5, 0.36, 0.82, KH + 1.5, 0.8);
  return p.toString();
}

function kitchenSink(rot: number): string {
  const p = cabinet(new Pen(rot), false);
  recess(p, 0.26, 0.1, 0.62, 0.56, KH, 6);
  const [x, y] = p.p(0.44, 0.33, KH - 6);
  p.ellipse(x, y, 1.8, 0.9, INK, 0);
  for (let i = 0; i < 5; i++) p.seg(0.3, 0.64 + i * 0.065, KH, 0.6, 0.64 + i * 0.065, KH, 0.8);
  return tap(p, 0.19, 0.33, KH, 12, 0.18).toString();
}

function stove(rot: number): string {
  const p = new Pen(rot);
  p.box(0.13, 0.06, 0.6, 0.94, 0, 3, { sw: 1.2, left: SHADE });
  p.box(0.13, 0.04, 0.68, 0.96, 3, KH);
  if (p.visible('+u')) {
    p.seg(0.68, 0.04, 21.5, 0.68, 0.96, 21.5, 1);
    for (const v of [0.16, 0.33, 0.5, 0.67, 0.84]) disc(p, 0.68, v, 24.2, 0.035, PAPER, 1);
    panel(p, 0.68, 0.16, 0.84, 6, 15.5, INK, 1);
    const q = (v: number, w: number) => p.p(0.68, v, w);
    p.shade([q(0.26, 7), q(0.34, 7), q(0.48, 14.5), q(0.4, 14.5)], PAPER);
    p.seg(0.68, 0.14, 18.5, 0.68, 0.86, 18.5, 2);
  }
  // hob
  p.quad([[0.22, 0.1, KH], [0.65, 0.1, KH], [0.65, 0.9, KH], [0.22, 0.9, KH]], PAPER, 0.8);
  for (const [u, v, r] of [[0.33, 0.29, 0.085], [0.33, 0.7, 0.1], [0.54, 0.29, 0.1], [0.54, 0.7, 0.085]]) {
    const [x, y] = p.p(u, v, KH);
    p.ellipse(x, y, r * 45, r * 22.5, SHADE, 1.4).ellipse(x, y, r * 18, r * 9, INK, 0);
  }
  p.box(0.13, 0.04, 0.18, 0.96, KH, KH + 7, { sw: 1.5 });
  return p.toString();
}

function fridge(rot: number): string {
  const p = new Pen(rot);
  p.box(0.15, 0.18, 0.64, 0.82, 0, 3, { sw: 1.2, left: SHADE });
  p.box(0.13, 0.15, 0.7, 0.85, 3, 62);
  if (p.visible('+u')) {
    p.seg(0.7, 0.15, 25, 0.7, 0.85, 25, 1.4);
    p.seg(0.7, 0.24, 30, 0.7, 0.24, 46, 2.2).seg(0.7, 0.24, 11, 0.7, 0.24, 21, 2.2);
    panel(p, 0.7, 0.5, 0.64, 44, 51, PAPER, 0.8);
  }
  if (p.visible('-u')) {
    // condenser grille on the back
    for (let w = 14; w <= 50; w += 4) p.seg(0.13, 0.25, w, 0.13, 0.75, w, 0.8);
    panel(p, 0.13, 0.25, 0.75, 10, 54);
  }
  return p.toString();
}

// ---------- bathroom ----------

function bathtub(rot: number): string {
  const p = new Pen(rot);
  p.box(0.07, 0.17, 0.93, 0.83, 0, 17);
  p.box(0.04, 0.14, 0.96, 0.86, 17, 20);
  recess(p, 0.14, 0.21, 0.9, 0.79, 20, 7, STIPPLE);
  return tap(p, 0.08, 0.5, 20, 9, 0.13).toString();
}

function toilet(rot: number): string {
  const p = new Pen(rot);
  const bowl = dShape(0.34, 0.86, 0.5, 0.2, 0.2);
  const foot = bowl.map(([u, v]) => [0.34 + (u - 0.34) * 0.66, 0.5 + (v - 0.5) * 0.62] as [number, number]);
  p.box(0.16, 0.37, 0.34, 0.63, 0, 14);
  solid(p, foot, bowl, 0, 14);
  solid(p, bowl, bowl, 14, 17, PAPER, 1.5);
  flat(p, ring(0.61, 0.5, 0.16, 0.12), 17, SHADE, 1.2);
  flat(p, ring(0.63, 0.5, 0.09, 0.065), 17, PAPER, 0.8);
  p.box(0.13, 0.27, 0.32, 0.73, 14.5, 36);
  p.box(0.12, 0.25, 0.34, 0.75, 36, 39, { sw: 1.5 });
  const [x, y] = p.p(0.23, 0.5, 39);
  return p.ellipse(x, y, 2.6, 1.3, SHADE, 1).toString();
}

function shower(rot: number): string {
  const p = new Pen(rot);
  const a = 0.1, b = 0.9, lo = 5, hi = 66;
  p.box(0.06, 0.06, 0.94, 0.94, 0, lo);
  flat(p, [[0.15, 0.15], [0.85, 0.15], [0.85, 0.85], [0.15, 0.85]], lo, STIPPLE, 0.8);
  const [x, y] = p.p(0.5, 0.5, lo);
  p.ellipse(x, y, 3, 1.5, INK, 0);
  // riser, mixer and head
  part(p, 0.14, 0.45, 0.4, 0.55, lo);
  p.seg(0.14, 0.5, 20, 0.14, 0.5, 58, 2).seg(0.14, 0.5, 58, 0.36, 0.5, 58, 2).seg(0.14, 0.42, 26, 0.14, 0.58, 26, 3);
  solid(p, ring(0.36, 0.5, 0.12), ring(0.36, 0.5, 0.05), 53, 56, PAPER, 1.2);
  const [hx, hy] = p.p(0.36, 0.5, 51);
  for (const dx of [-3.5, 0, 3.5]) for (const k of [0, 1, 2]) p.line([hx + dx, hy + 4 + k * 7], [hx + dx, hy + 7 + k * 7], 0.8);
  // glass box: frame posts, top rail, glints on the panes in front
  p.last();
  for (const [u, v] of [[a, a], [b, a], [a, b], [b, b]]) p.seg(u, v, lo, u, v, hi, 2.2);
  p.quad([[a, a, hi], [b, a, hi], [b, b, hi], [a, b, hi]], 'none', 2.2);
  const glint = (at: (t: number, w: number) => Pt) => p.line(at(0.62, 36), at(0.84, 52), 0.8).line(at(0.7, 34), at(0.88, 47), 0.8);
  if (p.visible('+v')) glint((t, w) => p.p(a + (b - a) * t, b, w));
  if (p.visible('-v')) glint((t, w) => p.p(a + (b - a) * t, a, w));
  if (p.visible('-u')) glint((t, w) => p.p(a, a + (b - a) * t, w));
  if (p.visible('+u')) {
    // sliding door
    glint((t, w) => p.p(b, a + (b - a) * t, w));
    p.seg(b, 0.5, lo, b, 0.5, hi, 1.2).seg(b, 0.44, 28, b, 0.44, 38, 2.2);
  }
  return p.toString();
}

function washbasin(rot: number): string {
  const p = new Pen(rot);
  const rim = dShape(0.13, 0.66, 0.5, 0.32, 0.2);
  const under = rim.map(([u, v]) => [0.13 + (u - 0.13) * 0.8, 0.5 + (v - 0.5) * 0.75] as [number, number]);
  solid(p, ring(0.32, 0.5, 0.11), ring(0.32, 0.5, 0.09), 0, 20);
  solid(p, under, rim, 20, 28);
  flat(p, ring(0.43, 0.5, 0.17, 0.23), 28, SHADE, 1.2);
  flat(p, ring(0.45, 0.5, 0.12, 0.17), 28, PAPER, 0.8);
  const [x, y] = p.p(0.45, 0.5, 28);
  p.ellipse(x, y, 1.6, 0.8, INK, 0);
  return tap(p, 0.19, 0.5, 28, 9, 0.15).toString();
}

function washer(rot: number): string {
  const p = new Pen(rot);
  p.box(0.13, 0.17, 0.7, 0.83, 0, 33);
  if (p.visible('+u')) {
    p.seg(0.7, 0.17, 26, 0.7, 0.83, 26, 1);
    panel(p, 0.7, 0.21, 0.42, 27.8, 31.2, PAPER, 0.8);
    disc(p, 0.7, 0.55, 29.5, 0.04, PAPER, 1);
    p.seg(0.7, 0.66, 29.5, 0.7, 0.77, 29.5, 1.6);
    disc(p, 0.7, 0.5, 13.5, 0.25, PAPER, 1.5);
    disc(p, 0.7, 0.5, 13.5, 0.17, INK, 1);
    const q = (v: number, w: number) => p.p(0.7, v, w);
    p.shade([q(0.4, 13), q(0.45, 11), q(0.55, 17), q(0.5, 18.5)], PAPER);
  }
  p.box(0.13, 0.15, 0.72, 0.85, 33, 35.5, { sw: 1.5 });
  return p.toString();
}

// ---------- furniture ----------

function bookshelf(rot: number): string {
  const p = new Pen(rot);
  const f = 0.42;
  p.box(0.13, 0.08, f, 0.92, 0, 64);
  if (p.visible('+u')) {
    const rnd = rng(17);
    for (let r = 0; r < 4; r++) {
      const lo = 4 + r * 15, hi = lo + 12.5;
      panel(p, f, 0.13, 0.87, lo, hi, INK, 1);
      // books, with a gap left on two shelves
      const stop = r === 1 ? 0.62 : r === 2 ? 0.74 : 0.84;
      for (let v = 0.14; v < stop; ) {
        const t = 0.055 + rnd() * 0.04;
        panel(p, f, v, Math.min(v + t, 0.86), lo, lo + 7.5 + rnd() * 4, rnd() < 0.4 ? SHADE : PAPER, 0.7);
        v += t;
      }
      if (r === 1) panel(p, f, 0.73, 0.85, lo, lo + 5, PAPER, 0.7);
    }
  }
  return p.toString();
}

function desk(rot: number): string {
  const p = new Pen(rot);
  const H = 26;
  p.box(0.16, 0.07, 0.68, 0.12, 0, H - 3, { sw: 1.5 });
  p.box(0.16, 0.62, 0.68, 0.93, 0, H - 3, { sw: 1.5 });
  if (p.visible('+u'))
    for (let i = 0; i < 3; i++) {
      panel(p, 0.68, 0.65, 0.9, 2 + i * 7, 8 + i * 7);
      p.seg(0.68, 0.74, 5 + i * 7, 0.68, 0.81, 5 + i * 7, 1.6);
    }
  p.box(0.13, 0.03, 0.74, 0.97, H - 3, H);
  // sheet of paper, laptop, mug
  p.quad([[0.42, 0.66, H], [0.64, 0.66, H], [0.64, 0.84, H], [0.42, 0.84, H]], PAPER, 0.8);
  for (const u of [0.47, 0.52, 0.57]) p.seg(u, 0.69, H, u, 0.81, H, 0.6);
  p.box(0.36, 0.2, 0.6, 0.56, H, H + 1.5, { sw: 1 });
  p.quad([[0.4, 0.24, H + 1.5], [0.49, 0.24, H + 1.5], [0.49, 0.52, H + 1.5], [0.4, 0.52, H + 1.5]], SHADE, 0.6);
  p.box(0.33, 0.2, 0.36, 0.56, H + 1.5, H + 14, { sw: 1.2 });
  if (p.visible('+u')) panel(p, 0.36, 0.23, 0.53, H + 3, H + 12.5, INK, 0.8);
  solid(p, ring(0.27, 0.77, 0.05), ring(0.27, 0.77, 0.05), H, H + 6, SHADE, 1);
  return p.toString();
}

function armchair(rot: number): string {
  const p = new Pen(rot);
  // arms run the full depth and hold the back and the seat between them
  p.box(0.14, 0.1, 0.84, 0.24, 0, 21);
  p.box(0.14, 0.24, 0.38, 0.76, 0, 36);
  p.box(0.38, 0.24, 0.86, 0.76, 0, 14);
  if (p.visible('+u')) p.seg(0.86, 0.24, 8, 0.86, 0.76, 8, 1);
  p.box(0.14, 0.76, 0.84, 0.9, 0, 21);
  return p.toString();
}

function nightstand(rot: number): string {
  const p = new Pen(rot);
  for (const [u, v] of [[0.17, 0.24], [0.52, 0.24], [0.17, 0.71], [0.52, 0.71]]) p.box(u, v, u + 0.05, v + 0.05, 0, 4, { sw: 1 });
  p.box(0.15, 0.22, 0.59, 0.78, 4, 19);
  if (p.visible('+u'))
    for (const w of [5.5, 12.2]) {
      panel(p, 0.59, 0.26, 0.74, w, w + 5.5);
      disc(p, 0.59, 0.5, w + 2.8, 0.03, INK, 0);
    }
  p.box(0.13, 0.2, 0.61, 0.8, 19, 21, { sw: 1.5 });
  p.box(0.36, 0.56, 0.55, 0.74, 21, 23, { sw: 1 }); // book
  // table lamp
  solid(p, ring(0.31, 0.4, 0.07), ring(0.31, 0.4, 0.04), 21, 27, PAPER, 1);
  p.seg(0.31, 0.4, 27, 0.31, 0.4, 32, 1.6);
  solid(p, ring(0.31, 0.4, 0.15), ring(0.31, 0.4, 0.09), 30, 41, PAPER, 1.3);
  return p.toString();
}

function dresser(rot: number): string {
  const p = new Pen(rot);
  for (const [u, v] of [[0.16, 0.07], [0.5, 0.07], [0.16, 0.88], [0.5, 0.88]]) p.box(u, v, u + 0.05, v + 0.05, 0, 4, { sw: 1 });
  p.box(0.14, 0.05, 0.57, 0.95, 4, 34);
  if (p.visible('+u'))
    for (let r = 0; r < 3; r++)
      for (const v of [0.08, 0.515]) {
        const w = 6 + r * 9.2;
        panel(p, 0.57, v, v + 0.405, w, w + 7.8);
        disc(p, 0.57, v + 0.12, w + 4, 0.025, INK, 0);
        disc(p, 0.57, v + 0.285, w + 4, 0.025, INK, 0);
      }
  p.box(0.13, 0.03, 0.6, 0.97, 34, 36.5, { sw: 1.5 });
  return p.toString();
}

function tvStand(rot: number): string {
  const p = new Pen(rot);
  p.box(0.13, 0.04, 0.56, 0.96, 0, 15);
  if (p.visible('+u')) {
    panel(p, 0.56, 0.08, 0.34, 2.5, 12.5);
    panel(p, 0.56, 0.66, 0.92, 2.5, 12.5);
    p.seg(0.56, 0.29, 6, 0.56, 0.29, 9, 1.6).seg(0.56, 0.71, 6, 0.56, 0.71, 9, 1.6);
    panel(p, 0.56, 0.38, 0.62, 2.5, 12.5, INK);
    panel(p, 0.56, 0.41, 0.59, 2.5, 6, PAPER, 0.8);
  }
  p.box(0.25, 0.34, 0.45, 0.66, 15, 16.5, { sw: 1 });
  p.box(0.32, 0.45, 0.36, 0.55, 16.5, 21, { sw: 1 });
  p.box(0.31, 0.06, 0.37, 0.94, 21, 50, { sw: 1.8 });
  if (p.visible('+u')) {
    panel(p, 0.37, 0.095, 0.905, 23.2, 48, INK, 0.8);
    const q = (v: number, w: number) => p.p(0.37, v, w);
    p.shade([q(0.6, 26), q(0.68, 26), q(0.84, 45), q(0.76, 45)], PAPER);
    p.shade([q(0.72, 26), q(0.75, 26), q(0.87, 40.5), q(0.87, 44)], PAPER);
  }
  if (p.visible('-u')) panel(p, 0.31, 0.3, 0.7, 26, 40, HATCH, 1);
  return p.toString();
}

// ---------- props ----------

function rug(rot: number): string {
  const p = new Pen(rot);
  for (let i = 0; i <= 12; i++) {
    const v = 0.17 + (i / 12) * 0.66;
    p.seg(0.04, v, 0, 0.1, v, 0, 1).seg(0.9, v, 0, 0.96, v, 0, 1);
  }
  p.box(0.1, 0.16, 0.9, 0.84, 0, 2, { sw: 1.5 });
  const rect = (d: number): Ring => [[0.1 + d, 0.16 + d], [0.9 - d, 0.16 + d], [0.9 - d, 0.84 - d], [0.1 + d, 0.84 - d]];
  flat(p, rect(0.06), 2, SHADE, 1);
  flat(p, rect(0.12), 2, PAPER, 1);
  flat(p, rect(0.12), 2, STIPPLE, 0);
  flat(p, [[0.28, 0.5], [0.5, 0.32], [0.72, 0.5], [0.5, 0.68]], 2, SHADE, 1);
  flat(p, [[0.4, 0.5], [0.5, 0.42], [0.6, 0.5], [0.5, 0.58]], 2, PAPER, 1);
  return p.toString();
}

function floorLamp(rot: number): string {
  const p = new Pen(rot);
  solid(p, ring(0.5, 0.5, 0.17), ring(0.5, 0.5, 0.15), 0, 3);
  p.seg(0.5, 0.5, 3, 0.5, 0.5, 52, 2.6);
  solid(p, ring(0.5, 0.5, 0.27), ring(0.5, 0.5, 0.16), 46, 66);
  flat(p, ring(0.5, 0.5, 0.11), 66, SHADE, 0.8);
  // pull cord
  const [x, y] = p.p(0.5, 0.5, 46);
  p.line([x + 6, y + 5.5], [x + 6, y + 12], 0.8).ellipse(x + 6, y + 13, 1.1, 1.1, INK, 0);
  return p.toString();
}

function plant(rot: number): string {
  const p = new Pen(rot);
  solid(p, ring(0.5, 0.5, 0.14), ring(0.5, 0.5, 0.2), 0, 17);
  flat(p, ring(0.5, 0.5, 0.165), 17, STIPPLE_DENSE, 1);
  const [cx, cy] = p.p(0.5, 0.5, 17);
  const f = (n: number) => n.toFixed(1);
  // stems with broad leaves: tip offset and leaf width; back ones first
  const leaves: Array<[number, number, number]> = [[-9, -46, 7], [10, -43, 7], [0, -54, 7.5], [-20, -31, 7], [21, -29, 7], [-13, -17, 6], [14, -15, 6], [2, -31, 7]];
  for (const [dx, dy, wd] of leaves) {
    const tx = cx + dx, ty = cy + dy;
    const len = Math.hypot(dx, dy);
    const k = Math.min(0.62, 19 / len); // share of the way taken by the leaf
    const bx = cx + dx * (1 - k), by = cy + dy * (1 - k);
    const nx = (-dy / len) * wd, ny = (dx / len) * wd;
    const mx = bx + (tx - bx) * 0.4, my = by + (ty - by) * 0.4;
    p.line([cx, cy], [+f(bx), +f(by)], 1.6);
    p.path(`M${f(bx)},${f(by)} Q${f(mx - nx * 1.5)},${f(my - ny * 1.5)} ${f(tx)},${f(ty)} Q${f(mx + nx * 1.5)},${f(my + ny * 1.5)} ${f(bx)},${f(by)} Z`, PAPER, 1.6);
    p.path(`M${f(bx)},${f(by)} Q${f(mx + nx * 1.5)},${f(my + ny * 1.5)} ${f(tx)},${f(ty)} Z`, SHADE, 0.9);
  }
  return p.toString();
}

function radiator(rot: number): string {
  const p = new Pen(rot);
  const n = 8, a = 0.12, step = 0.095;
  for (const v of [a + 0.02, a + step * (n - 1) + 0.01]) p.box(0.15, v, 0.21, v + 0.04, 0, 6, { sw: 1 });
  for (let i = 0; i < n; i++) p.box(0.13, a + i * step, 0.24, a + i * step + 0.075, 6, 33, { sw: 1.3 });
  // supply pipe with a valve
  part(p, 0.16, 0.88, 0.2, 0.96, 6);
  p.seg(0.185, 0.87, 10, 0.185, 0.95, 10, 2.2).seg(0.185, 0.95, 10, 0.185, 0.95, 0, 2.2);
  const [x, y] = p.p(0.185, 0.95, 11);
  p.ellipse(x, y, 2.4, 2.4, PAPER, 1.3);
  return p.toString();
}

function fireplace(rot: number): string {
  const p = new Pen(rot);
  const f = 0.54, H = 36;
  p.box(0.13, 0.06, f, 0.94, 0, H);
  if (p.visible('+u')) {
    for (let r = 0; r < 6; r++) {
      if (r) p.seg(f, 0.06, r * 6, f, 0.94, r * 6, 0.7);
      for (let v = 0.06 + (r % 2 ? 0.088 : 0.176); v < 0.93; v += 0.176) p.seg(f, v, r * 6, f, v, r * 6 + 6, 0.7);
    }
    // firebox with an arched top
    const box: Array<[number, number, number]> = [[f, 0.24, 1], [f, 0.76, 1]];
    for (let i = 0; i <= 10; i++) {
      const a = (i / 10) * Math.PI;
      box.push([f, 0.5 + Math.cos(a) * 0.26, 19 + Math.sin(a) * 7]);
    }
    p.quad(box, INK, 1.5);
    const shape: Ring = [[-0.12, 5], [0.12, 5], [0.14, 10], [0.09, 15], [0.07, 11], [0.01, 21], [-0.05, 13], [-0.1, 16], [-0.14, 10]];
    const flame = (s: number, fill: Fill) => p.quad(shape.map(([v, w]) => [f, 0.5 + v * s, 5 + (w - 5) * s] as [number, number, number]), fill, 0.8);
    flame(1, PAPER);
    flame(0.5, SHADE);
    panel(p, f, 0.31, 0.69, 2, 5.5, PAPER, 1); // log
  }
  p.box(f, 0.14, 0.76, 0.86, 0, 2.5, { sw: 1.5 });
  p.box(0.13, 0.02, 0.6, 0.98, H, H + 4);
  p.box(0.13, 0.22, 0.38, 0.78, H + 4, WALL_H);
  // clock on the chimney breast
  if (p.visible('+u')) {
    disc(p, 0.38, 0.5, 53, 0.13, PAPER, 1.3);
    p.seg(0.38, 0.5, 53, 0.38, 0.5, 56.5, 1).seg(0.38, 0.5, 53, 0.38, 0.44, 53, 1);
  }
  return p.toString();
}

function bin(rot: number): string {
  const p = new Pen(rot);
  const r = 0.2;
  solid(p, ring(0.5, 0.5, r * 0.88), ring(0.5, 0.5, r), 0, 24);
  solid(p, ring(0.5, 0.5, r * 1.08), ring(0.5, 0.5, r * 1.08), 24, 27, PAPER, 1.5);
  // domed lid
  const [x, y] = p.p(0.5, 0.5, 27);
  p.path(`M${x - 8.4},${y} C${x - 8},${y - 9} ${x + 8},${y - 9} ${x + 8.4},${y} A8.4,4.2 0 0 1 ${x - 8.4},${y} Z`, PAPER, 1.5);
  p.path(`M${x + 2},${y - 6.4} Q${x + 7.6},${y - 5} ${x + 8},${y} Q${x + 6},${y + 3} ${x + 2},${y + 3.8} Q${x + 5},${y - 2} ${x + 2},${y - 6.4} Z`, SHADE, 0);
  // pedal at the front, hidden behind the bin when turned away
  if (p.visible('+u')) p.box(0.66, 0.44, 0.78, 0.56, 0, 2, { sw: 1.2 });
  return p.toString();
}

// ---------- catalogue ----------

export const HOME_TILES: TileDef[] = [
  T('home-carpet', 'home', 'floor', 'Ковролін', 'floor', (r) => carpet(r), { baseTex: 'plain' }),
  T('home-checker', 'home', 'floor', 'Лінолеум у шашку', 'floor', (r) => checker(r), { baseTex: 'plain' }),
  T('home-wall-paper', 'home', 'wall', 'Стіна зі шпалерами', 'wall', (r, s) => paperWall(r, s)),
  T('home-wall-low', 'home', 'wall', 'Низька стінка', 'wall', (r, s) => lowWall(r, s)),
  T('home-doorway', 'home', 'door', 'Прохід без дверей', 'wall', (r, s) => doorway(r, s)),
  T('home-window-wide', 'home', 'window', 'Широке вікно', 'wall', (r, s) => wideWindow(r, s)),
  T('home-counter', 'home', 'kitchen', 'Кухонна тумба', 'object', (r) => counter(r)),
  T('home-stove', 'home', 'kitchen', 'Плита', 'object', (r) => stove(r)),
  T('home-fridge', 'home', 'kitchen', 'Холодильник', 'object', (r) => fridge(r)),
  T('home-sink', 'home', 'kitchen', 'Мийка', 'object', (r) => kitchenSink(r)),
  T('home-bathtub', 'home', 'bathroom', 'Ванна', 'object', (r) => bathtub(r)),
  T('home-toilet', 'home', 'bathroom', 'Унітаз', 'object', (r) => toilet(r)),
  T('home-shower', 'home', 'bathroom', 'Душова кабіна', 'object', (r) => shower(r)),
  T('home-washbasin', 'home', 'bathroom', 'Умивальник', 'object', (r) => washbasin(r)),
  T('home-washer', 'home', 'bathroom', 'Пральна машина', 'object', (r) => washer(r)),
  T('home-bookshelf', 'home', 'furniture', 'Книжкова шафа', 'object', (r) => bookshelf(r)),
  T('home-desk', 'home', 'furniture', 'Письмовий стіл', 'object', (r) => desk(r)),
  T('home-armchair', 'home', 'furniture', 'Крісло', 'object', (r) => armchair(r)),
  T('home-nightstand', 'home', 'furniture', 'Тумбочка', 'object', (r) => nightstand(r)),
  T('home-dresser', 'home', 'furniture', 'Комод', 'object', (r) => dresser(r)),
  T('home-tv', 'home', 'furniture', 'Тумба з телевізором', 'object', (r) => tvStand(r)),
  T('home-rug', 'home', 'props', 'Килимок', 'object', (r) => rug(r)),
  T('home-lamp', 'home', 'props', 'Торшер', 'object', (r) => floorLamp(r)),
  T('home-plant', 'home', 'props', 'Вазон', 'object', (r) => plant(r)),
  T('home-radiator', 'home', 'props', 'Батарея', 'object', (r) => radiator(r)),
  T('home-fireplace', 'home', 'props', 'Камін', 'object', (r) => fireplace(r)),
  T('home-bin', 'home', 'props', 'Відро для сміття', 'object', (r) => bin(r)),
];
