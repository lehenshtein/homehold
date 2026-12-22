// Nature tiles: ground, rocks, water, plants, camp props, wooden fence.
// NOTE: file writes were denied in the drawing session, so this module has not been compiled, tested or rendered yet.
import type { Slot } from '../model';
import { HATCH, INK, PAPER, Pen, rng, SHADE, STIPPLE, STIPPLE_DENSE, type Fill, type Pt } from '../draw';
import { T, wallPen, type TileDef } from '../tile-kit';

type P3 = [number, number, number];
type Limb = [Pt, number, Pt, number];

// ---------- helpers ----------

const f1 = (n: number) => (Math.round(n * 10) / 10).toString();
const pt = (x: number, y: number): Pt => [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
const at = (q: Pt) => `${f1(q[0])},${f1(q[1])}`;
const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/** px of height that look as long as one cell edge */
const UNIT = 39;

/** smooth open curve guided by the given points */
function curve(pts: Pt[]): string {
  let d = `M${at(pts[0])}`;
  for (let i = 1; i < pts.length - 1; i++) d += ` Q${at(pts[i])} ${at(i === pts.length - 2 ? pts[i + 1] : mid(pts[i], pts[i + 1]))}`;
  return d;
}

/** smooth closed blob */
function blob(pts: Pt[]): string {
  const n = pts.length;
  let d = `M${at(mid(pts[n - 1], pts[0]))}`;
  for (let i = 0; i < n; i++) d += ` Q${at(pts[i])} ${at(mid(pts[i], pts[(i + 1) % n]))}`;
  return `${d} Z`;
}

/** irregular round patch lying on the floor */
function patch(p: Pen, u: number, v: number, r: number, w: number, rnd: () => number): string {
  const pts: Pt[] = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const k = r * (0.85 + rnd() * 0.4);
    pts.push(p.p(u + Math.cos(a) * k, v + Math.sin(a) * k, w));
  }
  return blob(pts);
}

function cover(p: Pen, fill: Fill, w = 0): Pen {
  return p.shade([p.p(0, 0, w), p.p(1, 0, w), p.p(1, 1, w), p.p(0, 1, w)], fill);
}

function tuft(p: Pen, x: number, y: number, k = 1): void {
  p.path(`M${f1(x - 3 * k)},${f1(y)} l${f1(-1.2 * k)},${f1(-3.5 * k)} M${f1(x)},${f1(y)} l0,${f1(-5 * k)} M${f1(x + 3 * k)},${f1(y)} l${f1(1.2 * k)},${f1(-3.5 * k)}`, 'none', 0.9);
}

function ripple(p: Pen, x: number, y: number, len: number, sw = 0.9): void {
  const q = len / 4;
  p.path(`M${f1(x - len / 2)},${f1(y)} q${f1(q / 2)},-2 ${f1(q)},0 t${f1(q)},0 t${f1(q)},0 t${f1(q)},0`, 'none', sw);
}

/** screen depth of a local point: larger = nearer to the viewer */
function depth(p: Pen, u: number, v: number): number {
  const [a, b] = p.uv(u, v);
  return a + b;
}

/** paint of a side whose local outward direction is (du, dv) */
function sidePaint(p: Pen, du: number, dv: number): Fill {
  const [a0, b0] = p.uv(0, 0);
  const [a1, b1] = p.uv(du, dv);
  return a1 - a0 > b1 - b0 ? SHADE : PAPER;
}

/** faceted stone; (x,y) is the middle of its foot */
function stone(p: Pen, x: number, y: number, rx: number, ry: number, rnd: () => number, sw = 1.6): void {
  const j = () => 0.88 + rnd() * 0.24;
  const q = (dx: number, dy: number): Pt => pt(x + dx * rx, y + dy * ry);
  const a = q(-j(), -0.1), b = q(-0.7 * j(), -0.7 * j()), c = q(-0.1 * j(), -j()), d = q(0.62 * j(), -0.8 * j());
  const e = q(j(), -0.15), f = q(0.5 * j(), 0.25), g = q(-0.45 * j(), 0.28), m = q(0.14, -0.42 * j());
  const outline = [a, b, c, d, e, f, g];
  p.poly(outline, PAPER, sw);
  p.shade([m, d, e, f], SHADE);
  p.line(m, d, 0.9).line(m, f, 0.9).line(m, b, 0.9);
  p.poly(outline, 'none', sw);
}

/** convex hull (monotone chain) */
function hull(src: Pt[]): Pt[] {
  const pts = [...src].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: Pt[]): Pt[] => {
    const h: Pt[] = [];
    for (const c of list) {
      while (h.length > 1) {
        const a = h[h.length - 2], b = h[h.length - 1];
        if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0) break;
        h.pop();
      }
      h.push(c);
    }
    return h.slice(0, -1);
  };
  return [...half(pts), ...half([...pts].reverse())];
}

/** round log lying horizontally from a to b (axis ends), radius r in cells */
function log(p: Pen, a: P3, b: P3, r: number, o: { sw?: number; bark?: number; rings?: boolean } = {}): void {
  const sw = o.sw ?? 2;
  const [near, far] = depth(p, a[0], a[1]) >= depth(p, b[0], b[1]) ? [a, b] : [b, a];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const nu = -(b[1] - a[1]) / len, nv = (b[0] - a[0]) / len;
  const on = (c: P3, t: number, k = 1): Pt => p.p(c[0] + nu * Math.cos(t) * r * k, c[1] + nv * Math.cos(t) * r * k, c[2] + Math.sin(t) * r * UNIT * k);
  const arc = (c: P3, t0: number, t1: number, n: number, k = 1): Pt[] => Array.from({ length: n + 1 }, (_, i) => on(c, t0 + ((t1 - t0) * i) / n, k));
  const body = hull([...arc(near, 0, Math.PI * 2, 16), ...arc(far, 0, Math.PI * 2, 16)]);
  p.poly(body, PAPER, sw);
  p.shade(hull([...arc(near, Math.PI * 1.03, Math.PI * 1.97, 8), ...arc(far, Math.PI * 1.03, Math.PI * 1.97, 8)]), SHADE);
  // bark lines run along the side that faces the viewer
  const front = depth(p, nu, nv) > depth(p, 0, 0) ? 1 : -1;
  const lerp = (s: number): P3 => [far[0] + (near[0] - far[0]) * s, far[1] + (near[1] - far[1]) * s, far[2] + (near[2] - far[2]) * s];
  for (let i = 0; i < (o.bark ?? 0); i++) {
    const t = Math.PI / 2 - front * (0.35 + i * 0.5);
    const s0 = 0.1 + ((i * 0.37) % 0.4), s1 = Math.min(0.94, s0 + 0.42);
    p.line(on(lerp(s0), t), on(lerp(s1), t), 0.8);
  }
  p.poly(body, 'none', sw);
  p.poly(arc(near, 0, Math.PI * 2, 14).slice(0, -1), PAPER, Math.min(sw, 1.5));
  if (o.rings) p.poly(arc(near, 0, Math.PI * 2, 12, 0.55).slice(0, -1), 'none', 0.8);
}

/** tapered limbs [from, half width, to, half width] merged into one outlined shape */
function limbs(p: Pen, list: Limb[]): void {
  const shape = ([a, ra, b, rb]: Limb, from = -1): string => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    let nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l;
    if (nx < 0 || (nx === 0 && ny < 0)) {
      nx = -nx;
      ny = -ny;
    }
    const e = (c: Pt, r: number, k: number): Pt => [c[0] + nx * r * k, c[1] + ny * r * k];
    return `M${at(e(a, ra, from))} L${at(e(b, rb, from))} L${at(e(b, rb, 1))} L${at(e(a, ra, 1))} Z`;
  };
  for (const l of list) p.path(shape(l), PAPER, 3);
  for (const l of list) p.path(shape(l), PAPER, 0);
  for (const l of list) if (l[1] > 1.5) p.path(shape(l, 0.15), SHADE, 0);
}

// ---------- floors ----------

function sand(rot: number): string {
  const p = new Pen(rot).diamond(0, PAPER, 1);
  cover(p, STIPPLE);
  for (const [u, v, l] of [[0.12, 0.22, 0.42], [0.5, 0.36, 0.4], [0.1, 0.56, 0.4], [0.46, 0.72, 0.44], [0.16, 0.86, 0.28]])
    p.path(curve([p.p(u, v), p.p(u + l * 0.3, v - 0.07), p.p(u + l * 0.65, v + 0.07), p.p(u + l, v)]), 'none', 0.9);
  return p.toString();
}

function trail(rot: number): string {
  const p = new Pen(rot).diamond(0, PAPER, 1);
  // the band meets the cell edges at the same place, so trails join up
  const a = [[0, 0.24], [0.2, 0.24], [0.42, 0.17], [0.65, 0.3], [0.85, 0.24], [1, 0.24]].map(([u, v]) => p.p(u, v));
  const b = [[0, 0.76], [0.2, 0.76], [0.38, 0.84], [0.62, 0.71], [0.82, 0.76], [1, 0.76]].map(([u, v]) => p.p(u, v));
  const band = `${curve(a)} L${curve([...b].reverse()).slice(1)} Z`;
  p.path(band, SHADE, 0).path(band, STIPPLE, 0);
  p.path(curve(a), 'none', 1).path(curve(b), 'none', 1);
  const rnd = rng(31);
  for (const [u, v] of [[0.2, 0.4], [0.5, 0.62], [0.74, 0.44], [0.36, 0.55], [0.86, 0.62]]) {
    const [x, y] = p.p(u, v);
    p.ellipse(x, y, 1.5 + rnd() * 1.2, 1 + rnd() * 0.6, PAPER, 0.8);
  }
  for (const [u, v] of [[0.18, 0.12], [0.6, 0.13], [0.88, 0.14], [0.14, 0.9], [0.52, 0.9], [0.86, 0.89]]) {
    const [x, y] = p.p(u, v);
    tuft(p, x, y + 1, 0.8);
  }
  return p.toString();
}

function mud(rot: number): string {
  const p = new Pen(rot).diamond(0, PAPER, 1);
  cover(p, STIPPLE_DENSE);
  const rnd = rng(17);
  for (const [u, v, r] of [[0.32, 0.34, 0.18], [0.7, 0.64, 0.17], [0.27, 0.76, 0.09], [0.76, 0.24, 0.08]]) {
    p.path(patch(p, u, v, r, 0, rnd), SHADE, 1.2);
    const [x, y] = p.p(u, v);
    p.path(`M${f1(x - r * 22)},${f1(y)} q${f1(r * 12)},-2.5 ${f1(r * 24)},-0.5`, 'none', 0.8);
  }
  return p.toString();
}

function cliffLow(): string {
  const p = new Pen(0);
  p.box(0, 0, 1, 1, -32, 0, { left: PAPER, right: SHADE, texLeft: STIPPLE, texRight: STIPPLE_DENSE });
  const rnd = rng(13);
  for (let i = 0; i < 3; i++) {
    const t = 0.2 + i * 0.28 + rnd() * 0.08;
    const m = -10 - rnd() * 6, e = -20 - rnd() * 8;
    p.seg(t, 1, -3, t + 0.05, 1, m, 1.2).seg(t + 0.05, 1, m, t + 0.01, 1, e, 1.2);
    p.seg(1, t, -4, 1, t - 0.05, m, 1.2).seg(1, t - 0.05, m, 1, t, e, 1.2);
  }
  // ledges on the top
  p.seg(0.12, 0.5, 0, 0.36, 0.6, 0, 0.8).seg(0.36, 0.6, 0, 0.48, 0.8, 0, 0.8);
  p.seg(0.6, 0.2, 0, 0.8, 0.34, 0, 0.8);
  return p.toString();
}

const WATER_W = -3;

function water(rot: number): string {
  const p = new Pen(rot).diamond(WATER_W, SHADE, 0.6);
  const glints: P3[] = [[0.3, 0.2, 12], [0.72, 0.42, 14], [0.3, 0.66, 13], [0.74, 0.82, 10]];
  for (const [u, v, l] of glints) {
    const [x, y] = p.p(u, v, WATER_W);
    p.path(`M${f1(x - l / 2)},${f1(y)} q${f1(l / 2)},-3 ${l},0 q${f1(-l / 2)},2 ${-l},0 Z`, PAPER, 0);
    ripple(p, x + 1, y + 2, l + 3);
  }
  for (const [u, v] of [[0.5, 0.5], [0.16, 0.42], [0.55, 0.16], [0.5, 0.86], [0.88, 0.6]]) {
    const [x, y] = p.p(u, v, WATER_W);
    ripple(p, x, y, 8, 0.8);
  }
  return p.toString();
}

function shallows(rot: number): string {
  const p = new Pen(rot).diamond(WATER_W, PAPER, 0.6);
  const rnd = rng(23);
  p.path(patch(p, 0.52, 0.5, 0.36, WATER_W, rnd), SHADE, 0.7);
  cover(p, STIPPLE, WATER_W);
  for (const [u, v] of [[0.5, 0.3], [0.64, 0.56], [0.18, 0.2], [0.42, 0.86]]) {
    const [x, y] = p.p(u, v, WATER_W);
    ripple(p, x, y, 10, 0.9);
  }
  const stones: P3[] = [[0.3, 0.42, 5.5], [0.78, 0.36, 4.5], [0.48, 0.74, 6.5], [0.38, 0.54, 3]];
  stones.sort((a, b) => depth(p, a[0], a[1]) - depth(p, b[0], b[1]));
  for (const [u, v, r] of stones) {
    const [x, y] = p.p(u, v, WATER_W);
    p.ellipse(x, y + 0.5, r * 1.6, r * 0.65, PAPER, 0.8);
    stone(p, x, y, r, r * 0.95, rnd, 1.3);
  }
  return p.toString();
}

function caveFloor(rot: number): string {
  const p = new Pen(rot).diamond(0, PAPER, 1);
  const rnd = rng(41);
  p.path(patch(p, 0.28, 0.7, 0.18, 0, rnd), SHADE, 0);
  p.path(patch(p, 0.7, 0.28, 0.19, 0, rnd), SHADE, 0);
  cover(p, STIPPLE);
  // cracked slabs
  const cracks: Pt[][] = [
    [[0, 0.34], [0.18, 0.4], [0.36, 0.34], [0.52, 0.46], [0.74, 0.5], [1, 0.62]],
    [[0.36, 0.34], [0.42, 0.16], [0.38, 0]],
    [[0.52, 0.46], [0.46, 0.68], [0.56, 0.84], [0.52, 1]],
    [[0.74, 0.5], [0.84, 0.3], [0.8, 0.16]],
    [[0.46, 0.68], [0.28, 0.76], [0.2, 0.9]],
  ];
  for (const c of cracks) for (let i = 1; i < c.length; i++) p.seg(c[i - 1][0], c[i - 1][1], 0, c[i][0], c[i][1], 0, 1);
  for (const [u, v] of [[0.2, 0.18], [0.7, 0.78], [0.78, 0.84], [0.62, 0.24]]) {
    const [x, y] = p.p(u, v);
    stone(p, x, y, 2.6 + rnd(), 2.4, rnd, 0.9);
  }
  return p.toString();
}

// ---------- rocks ----------

function stalagmite(rot: number): string {
  const p = new Pen(rot);
  const [cx, cy] = p.p(0.5, 0.5);
  p.ellipse(cx, cy + 1, 23, 10, PAPER, 1.2).ellipse(cx, cy + 1, 23, 10, STIPPLE_DENSE, 0);
  // [u, v, half width, height, lean]
  const cones: Array<[number, number, number, number, number]> = [[0.42, 0.42, 10, 62, 2], [0.72, 0.36, 6, 27, -1], [0.38, 0.76, 7, 36, 1], [0.7, 0.68, 5, 17, 1]];
  cones.sort((a, b) => depth(p, a[0], a[1]) - depth(p, b[0], b[1]));
  for (const [u, v, r, h, lean] of cones) {
    const [x, y] = p.p(u, v);
    const tip = pt(x + lean, y - h);
    const left = `M${f1(x - r)},${f1(y)} Q${f1(x - r * 0.55)},${f1(y - h * 0.22)} ${f1(x - r * 0.42)},${f1(y - h * 0.5)} Q${f1(x - r * 0.3)},${f1(y - h * 0.85)} ${at(tip)}`;
    const right = `Q${f1(x + r * 0.35)},${f1(y - h * 0.8)} ${f1(x + r * 0.5)},${f1(y - h * 0.46)} Q${f1(x + r * 0.6)},${f1(y - h * 0.2)} ${f1(x + r)},${f1(y)}`;
    const body = `${left} ${right} Q${f1(x)},${f1(y + r * 0.8)} ${f1(x - r)},${f1(y)} Z`;
    p.path(body, PAPER, 2);
    p.path(`M${at(tip)} ${right} Q${f1(x + r * 0.6)},${f1(y + r * 0.35)} ${f1(x + r * 0.15)},${f1(y + r * 0.4)} Q${f1(x + r * 0.05)},${f1(y - h * 0.4)} ${at(tip)} Z`, SHADE, 0);
    // drip rings
    for (let k = 1; k * 9 < h * 0.8; k++) {
      const w = r * (0.78 - (0.62 * k * 9) / h);
      p.path(`M${f1(x - w)},${f1(y - k * 9)} q${f1(w)},${f1(w * 0.7)} ${f1(w * 1.7)},${k % 2 ? 0.5 : -1}`, 'none', 0.8);
    }
    p.path(body, 'none', 2);
  }
  return p.toString();
}

function caveMouth(rot: number, slot: Slot): string {
  const p = wallPen(rot, slot);
  const rnd = rng(slot === 'wallW' ? 15 : 19);
  const V = (w: number) => 0.27 - (0.17 * w) / 64; // the face leans back
  const base = Array.from({ length: 6 }, (_, i): P3 => [1 - i / 5, 0.25 + (i % 5 ? rnd() * 0.07 : 0.02), 0]);
  const top = [57, 64, 70, 66, 69, 60, 56].map((h, i): P3 => [i / 6, 0.09 + rnd() * 0.04, h + rnd() * 3]);
  const face: P3[] = [...base, ...top];
  p.quad(face, PAPER, 2);
  p.shade(face.map(([u, v, w]) => p.p(u, v, w)), STIPPLE);
  // opening: rough arch, a shaded reveal around a dark inside
  const arch = (u0: number, u1: number, h: number, k: number[]): P3[] => {
    const n = k.length - 1;
    return k.map((q, i): P3 => {
      const t = Math.PI - (i / n) * Math.PI;
      const w = i === 0 || i === n ? 0 : Math.pow(Math.sin(t), 0.6) * h * q;
      return [(u0 + u1) / 2 + (Math.cos(t) * (u1 - u0)) / 2, V(w), w];
    });
  };
  p.quad(arch(0.15, 0.85, 50, [1, 1.05, 0.96, 1.04, 0.98, 1.05, 0.95, 1.02, 1]), SHADE, 1.6);
  p.quad(arch(0.24, 0.79, 43, [1, 0.96, 1.05, 0.97, 1.03, 0.95, 1.04, 0.97, 1]), INK, 1);
  // cracks in the rock around it: [u, w] points on the face
  const crack = (pts: Pt[]) => {
    for (let i = 1; i < pts.length; i++) p.seg(pts[i - 1][0], V(pts[i - 1][1]), pts[i - 1][1], pts[i][0], V(pts[i][1]), pts[i][1], 1.1);
  };
  crack([[0.07, 8], [0.11, 24], [0.06, 40]]);
  crack([[0.93, 6], [0.9, 22], [0.95, 38]]);
  crack([[0.36, 53], [0.32, 60], [0.35, 66]]);
  crack([[0.68, 52], [0.72, 58], [0.69, 65]]);
  // fallen stones at both sides of the entrance
  const fallen: P3[] = [[0.13, 0.32, 5], [0.9, 0.32, 4.5], [0.8, 0.38, 3]];
  fallen.sort((a, b) => depth(p, a[0], a[1]) - depth(p, b[0], b[1]));
  for (const [u, v, r] of fallen) {
    const [x, y] = p.p(u, v);
    stone(p, x, y, r, r, rnd, 1.3);
  }
  return p.toString();
}

function rubble(rot: number): string {
  const p = new Pen(rot);
  const rnd = rng(53);
  type Lump = [number, number, number, number]; // u, v, w, size
  const low: Lump[] = [
    [0.3, 0.3, 0, 9], [0.62, 0.26, 0, 8], [0.26, 0.62, 0, 8], [0.5, 0.5, 0, 10], [0.8, 0.5, 0, 7],
    [0.5, 0.8, 0, 7], [0.72, 0.72, 0, 8], [0.88, 0.76, 0, 3.5], [0.2, 0.86, 0, 3.5], [0.86, 0.22, 0, 3], [0.1, 0.4, 0, 3],
  ];
  const high: Lump[] = [[0.4, 0.42, 8, 8], [0.6, 0.44, 8, 7], [0.46, 0.62, 8, 7]];
  const peak: Lump = [0.48, 0.48, 16, 6.5];
  const byDepth = (a: Lump, b: Lump) => depth(p, a[0], a[1]) - depth(p, b[0], b[1]);
  for (const [u, v, w, s] of [...low.sort(byDepth), ...high.sort(byDepth), peak]) {
    const [x, y] = p.p(u, v, w);
    stone(p, x, y, s, s * 0.95, rnd, s > 5 ? 1.8 : 1.1);
  }
  return p.toString();
}

// ---------- plants ----------

function pine(rot: number): string {
  const p = new Pen(rot);
  const rnd = rng(61 + rot);
  p.cylinder(0.5, 0.5, 0.07, 0, 20, SHADE);
  const [cx, cy] = p.p(0.5, 0.5);
  // [foot height, half width, tip height], lowest skirt first
  for (const [foot, r, tip] of [[16, 23, 48], [30, 19, 62], [44, 15, 76], [58, 10.5, 89]]) {
    const n = 8;
    const hem: Pt[] = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const sag = Math.sin(t * Math.PI) * r * 0.25;
      hem.push(pt(cx - r + 2 * r * t, cy - foot + sag + (i % 2 ? -4.5 : 0) + rnd() * 1.4));
    }
    const apex = pt(cx, cy - tip);
    const waist = cy - foot - (tip - foot) * 0.42;
    const L = pt(cx - r * 0.36, waist), R = pt(cx + r * 0.36, waist);
    const body = `M${at(apex)} Q${at(L)} ${hem.map(at).join(' L')} Q${at(R)} ${at(apex)} Z`;
    p.path(body, PAPER, 2);
    p.path(`M${at(apex)} L${hem.slice(5).map(at).join(' L')} Q${at(R)} ${at(apex)} Z`, SHADE, 0);
    // needles
    for (let i = 0; i < 5; i++) {
      const t = 0.18 + i * 0.16;
      const x = cx - r + 2 * r * t;
      const y = cy - foot - 3 - rnd() * 3 - (1 - Math.abs(t - 0.5) * 2) * (tip - foot) * 0.2;
      p.path(`M${f1(x)},${f1(y)} l${f1((t - 0.5) * 5)},4`, 'none', 0.9);
    }
    p.path(body, 'none', 2);
  }
  return p.toString();
}

function deadTree(rot: number): string {
  const p = new Pen(rot);
  const q = (u: number, v: number, w: number) => p.p(u, v, w);
  const foot = q(0.5, 0.5, -1), knee = q(0.52, 0.47, 26), fork = q(0.48, 0.5, 46);
  // roots
  for (const [u, v] of [[0.32, 0.46], [0.6, 0.32], [0.66, 0.6], [0.44, 0.7]]) limbs(p, [[q(0.5, 0.5, 4), 2.6, q(u, v, 0), 0.7]]);
  const tipA = q(0.12, 0.56, 70), tipB = q(0.72, 0.24, 80), tipC = q(0.72, 0.76, 66), low = q(0.8, 0.3, 46), low2 = q(0.24, 0.74, 40);
  limbs(p, [
    [q(0.54, 0.46, 30), 1.7, low, 0.6],
    [q(0.5, 0.48, 24), 1.5, low2, 0.6],
    [foot, 5.6, knee, 4.2],
    [knee, 4.2, fork, 3.2],
    [fork, 2.6, tipA, 0.7],
    [fork, 2.8, tipB, 0.7],
    [fork, 2.2, tipC, 0.6],
  ]);
  // twigs
  const twig = (a: Pt, b: Pt, t: number, dx: number, dy: number) => {
    const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
    p.line(pt(x, y), pt(x + dx, y + dy), 1.4);
  };
  twig(fork, tipA, 0.55, -1, -11);
  twig(fork, tipA, 0.8, -7, -3);
  twig(fork, tipB, 0.5, 7, -8);
  twig(fork, tipB, 0.75, -6, -7);
  twig(fork, tipC, 0.6, 6, -7);
  twig(knee, low, 0.75, 1, -9);
  twig(knee, low2, 0.8, -2, -8);
  // bark and a hollow
  const [x, y] = foot;
  p.path(`M${f1(x - 2)},${f1(y - 5)} l1,-9 M${f1(x + 1)},${f1(y - 3)} l0.5,-7 M${f1(x - 1)},${f1(y - 27)} l0,-8`, 'none', 0.9);
  p.ellipse(x + 0.5, y - 19, 1.6, 2.8, INK, 0);
  return p.toString();
}

function stump(rot: number): string {
  const p = new Pen(rot);
  const [cx, cy] = p.p(0.5, 0.5);
  const rx = 13, ry = 6.5, h = 17;
  const roots: P3[] = [[0.2, 0.42, 3], [0.58, 0.16, 3], [0.84, 0.56, 3.2], [0.46, 0.86, 3.2]];
  for (const [u, v, r] of roots) limbs(p, [[p.p(0.5 + (u - 0.5) * 0.45, 0.5 + (v - 0.5) * 0.45, 3), r, p.p(u, v, 0), 0.8]]);
  const body = `M${f1(cx - rx)},${f1(cy - h)} Q${f1(cx - rx)},${f1(cy - 5)} ${f1(cx - rx - 3)},${f1(cy)} Q${f1(cx)},${f1(cy + ry * 2.1)} ${f1(cx + rx + 3)},${f1(cy)} Q${f1(cx + rx)},${f1(cy - 5)} ${f1(cx + rx)},${f1(cy - h)} Z`;
  p.path(body, PAPER, 2);
  p.path(`M${f1(cx + 3)},${f1(cy - h)} L${f1(cx + 3)},${f1(cy + 6)} Q${f1(cx + 11)},${f1(cy + 5)} ${f1(cx + rx + 3)},${f1(cy)} Q${f1(cx + rx)},${f1(cy - 5)} ${f1(cx + rx)},${f1(cy - h)} Z`, SHADE, 0);
  for (const [dx, a, b] of [[-9.5, -9, 0], [-5.5, -8, 3], [-1, -9, 4], [4, -6, 5], [8, -9, 2], [11, -7, 0]]) p.line(pt(cx + dx, cy + a), pt(cx + dx * 1.08, cy + b), 0.9);
  p.path(body, 'none', 2);
  // sawn top with rings and a split
  p.ellipse(cx, cy - h, rx, ry, PAPER, 2);
  p.ellipse(cx - 0.5, cy - h, 8.5, 4.1, 'none', 0.8).ellipse(cx - 1, cy - h, 4.3, 2, 'none', 0.8);
  p.line(pt(cx - 1, cy - h), pt(cx + 7, cy - h + 3.5), 0.9);
  return p.toString();
}

function fallenTree(rot: number): string {
  const p = new Pen(rot);
  const r = 0.17;
  const w = r * UNIT;
  const branch = (u: number, v: number, w0: number, u1: number, v1: number, w1: number) => limbs(p, [[p.p(u, v, w0), 2.2, p.p(u1, v1, w1), 1]]);
  // the side branch goes behind or in front of the trunk, depending on the view
  const side = () => branch(0.3, 0.6, w, 0.42, 0.92, 9);
  if (!p.visible('+v')) side();
  log(p, [0.03, 0.5, w], [0.97, 0.5, w], r, { bark: 4, rings: true });
  branch(0.4, 0.5, w * 2 - 1, 0.28, 0.46, 28);
  branch(0.66, 0.5, w * 2 - 1, 0.76, 0.52, 24);
  if (p.visible('+v')) side();
  for (const [u, v] of [[0.12, 0.84], [0.72, 0.86], [0.84, 0.16], [0.3, 0.14]]) {
    // only on the near side of the trunk
    if ((v > 0.5) !== p.visible('+v')) continue;
    const [x, y] = p.p(u, v);
    tuft(p, x, y, 0.9);
  }
  return p.toString();
}

/** thin leaf blade from its foot, bending sideways by lean */
function blade(p: Pen, x: number, y: number, h: number, lean: number, half: number, fill: Fill): void {
  p.path(`M${f1(x - half)},${f1(y)} Q${f1(x - half + lean * 0.15)},${f1(y - h * 0.65)} ${f1(x + lean)},${f1(y - h)} Q${f1(x + half + lean * 0.3)},${f1(y - h * 0.55)} ${f1(x + half)},${f1(y)} Z`, fill, 0.9);
}

function tallGrass(rot: number): string {
  const p = new Pen(rot);
  const rnd = rng(71);
  const n = 6;
  // [u, v, height, lean, variety]
  const feet: Array<[number, number, number, number, number]> = [];
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++)
      feet.push([0.16 + (i / (n - 1)) * 0.68 + (rnd() - 0.5) * 0.12, 0.16 + (j / (n - 1)) * 0.68 + (rnd() - 0.5) * 0.12, 19 + rnd() * 15, (rnd() - 0.5) * 14, rnd()]);
  feet.sort((a, b) => depth(p, a[0], a[1]) - depth(p, b[0], b[1]));
  for (const [u, v, h, lean, k] of feet) {
    const [x, y] = p.p(u, v);
    blade(p, x, y, h, lean, 1.6, k > 0.65 ? SHADE : PAPER);
    blade(p, x + 2, y + 0.5, h * 0.6, 4 - lean * 0.5, 1.3, PAPER);
    if (k < 0.2) p.ellipse(x + lean, y - h - 1, 1.1, 2.6, INK, 0);
  }
  return p.toString();
}

function reeds(rot: number): string {
  const p = new Pen(rot);
  const rnd = rng(83);
  const [cx, cy] = p.p(0.5, 0.5);
  p.ellipse(cx, cy + 1, 24, 10.5, 'none', 0.8);
  // [u, v, height, lean, index]
  const feet: Array<[number, number, number, number, number]> = [];
  for (let i = 0; i < 15; i++) {
    const a = i * 2.4, r = 0.09 * Math.sqrt(i);
    feet.push([0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r, 42 + rnd() * 24, (rnd() - 0.5) * 9, i]);
  }
  feet.sort((a, b) => depth(p, a[0], a[1]) - depth(p, b[0], b[1]));
  for (const [u, v, h, lean, i] of feet) {
    const [x, y] = p.p(u, v);
    if (i % 2 === 0) {
      const tx = x + lean, ty = y - h;
      p.path(`M${f1(x)},${f1(y)} Q${f1(x)},${f1(y - h * 0.6)} ${f1(tx)},${f1(ty)}`, 'none', 1.4);
      p.ellipse(tx, ty + 5, 2.3, 6, INK, 0);
      p.line(pt(tx, ty), pt(tx, ty - 5), 1);
      blade(p, x + 1, y, h * 0.5, lean > 0 ? -9 : 9, 1.4, PAPER);
    } else blade(p, x, y, h * 0.82, lean * 1.8, 1.8, i % 3 ? PAPER : SHADE);
  }
  // water line in front
  ripple(p, cx - 9, cy + 9, 12);
  ripple(p, cx + 10, cy + 10, 10);
  return p.toString();
}

// ---------- props ----------

function campfire(rot: number): string {
  const p = new Pen(rot);
  const rnd = rng(97);
  const [cx, cy] = p.p(0.5, 0.5);
  p.ellipse(cx, cy, 16, 8, STIPPLE_DENSE, 0);
  const ring = Array.from({ length: 10 }, (_, i): Pt => [0.5 + Math.cos((i / 10) * Math.PI * 2) * 0.35, 0.5 + Math.sin((i / 10) * Math.PI * 2) * 0.35]);
  ring.sort((a, b) => depth(p, a[0], a[1]) - depth(p, b[0], b[1]));
  const put = (list: Pt[]) => {
    for (const [u, v] of list) {
      const [x, y] = p.p(u, v);
      stone(p, x, y + 1, 5, 5.5, rnd, 1.4);
    }
  };
  put(ring.slice(0, 5));
  log(p, [0.24, 0.42, 3], [0.76, 0.58, 3], 0.055, { sw: 1.4 });
  log(p, [0.58, 0.24, 6], [0.42, 0.76, 6], 0.055, { sw: 1.4 });
  // flames: outer tongue and inner core, points relative to the fire's foot
  const q = (dx: number, dy: number) => `${f1(cx + dx)},${f1(cy - 5 + dy)}`;
  p.path(
    `M${q(-9, -3)} C${q(-13, -13)} ${q(-5, -16)} ${q(-7, -25)} C${q(-2, -22)} ${q(-1, -19)} ${q(-1, -17)} C${q(3, -23)} ${q(3, -29)} ${q(1, -36)} ` +
      `C${q(9, -29)} ${q(9, -21)} ${q(8, -17)} C${q(10, -18)} ${q(11, -20)} ${q(11, -22)} C${q(15, -12)} ${q(12, -6)} ${q(9, -3)} Q${q(0, 3)} ${q(-9, -3)} Z`,
    PAPER,
    2,
  );
  p.path(`M${q(-5, -3)} C${q(-7, -10)} ${q(-1, -11)} ${q(1, -19)} C${q(6, -13)} ${q(8, -8)} ${q(5, -3)} Q${q(0, 0)} ${q(-5, -3)} Z`, SHADE, 1);
  put(ring.slice(5));
  return p.toString();
}

function tent(rot: number): string {
  const p = new Pen(rot);
  const u0 = 0.1, u1 = 0.9, v0 = 0.1, v1 = 0.9, H = 42;
  const right = p.visible('+v');
  const door = p.visible('+u');
  const nearV = right ? v1 : v0;
  const nearU = door ? u1 : u0, farU = door ? u0 : u1;
  // side slope with seams and a hem
  p.quad([[farU, nearV, 0], [nearU, nearV, 0], [nearU, 0.5, H], [farU, 0.5, H]], sidePaint(p, 0, right ? 1 : -1), 2);
  const hem = nearV + ((0.5 - nearV) * 6) / H;
  for (const u of [0.37, 0.63]) p.seg(u, nearV, 0, u, 0.5, H, 0.9);
  p.seg(u0, hem, 6, u1, hem, 6, 0.9);
  // gable end: the entrance, or a plain back with a vent
  p.quad([[nearU, v0, 0], [nearU, v1, 0], [nearU, 0.5, H]], sidePaint(p, door ? 1 : -1, 0), 2);
  if (door) {
    p.quad([[nearU, 0.27, 0], [nearU, 0.73, 0], [nearU, 0.5, 33]], INK, 1);
    p.quad([[nearU, 0.2, 0], [nearU, 0.36, 0], [nearU, 0.5, 33]], PAPER, 1.2);
    p.quad([[nearU, 0.8, 0], [nearU, 0.64, 0], [nearU, 0.5, 33]], PAPER, 1.2);
  } else {
    p.seg(nearU, 0.5, 0, nearU, 0.5, 26, 0.9);
    p.quad([[nearU, 0.43, 26], [nearU, 0.57, 26], [nearU, 0.5, 34]], INK, 0.8);
  }
  // pegs along the hem
  for (const u of [u0, 0.37, 0.63, u1]) p.seg(u, nearV, 1, u, right ? 0.97 : 0.03, -1, 1.6);
  return p.toString();
}

function firewood(rot: number): string {
  const p = new Pen(rot);
  const r = 0.088;
  for (let row = 0; row < 4; row++) {
    const n = 5 - row;
    const vs = Array.from({ length: n }, (_, i) => 0.5 + (i - (n - 1) / 2) * r * 2);
    vs.sort((a, b) => depth(p, 0, a) - depth(p, 0, b));
    const w = r * UNIT * (1 + row * 1.73);
    vs.forEach((v, i) => {
      const j = ((row * 5 + i * 3) % 4) * 0.015;
      log(p, [0.18 + j, v, w], [0.82 + j, v, w], r, { sw: 1.5, bark: i === n - 1 || row === 3 ? 2 : 1, rings: true });
    });
  }
  return p.toString();
}

function well(rot: number): string {
  const p = new Pen(rot);
  const h = 20, r = 0.38;
  p.cylinder(0.5, 0.5, r, 0, h, PAPER, PAPER);
  const [cx, cy] = p.p(0.5, 0.5);
  const rx = r * 45.25, ry = r * 22.63;
  const rim = (a: number, w: number): Pt => pt(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry - w);
  const arc = (a0: number, a1: number, w: number) => Array.from({ length: 9 }, (_, i) => rim(a0 + ((a1 - a0) * i) / 8, w));
  p.shade([...arc(0, Math.PI * 0.42, 0), ...arc(Math.PI * 0.42, 0, h)], SHADE);
  // stone courses
  for (const w of [6.5, 13]) p.path(`M${at(rim(Math.PI, w))} A${f1(rx)},${f1(ry)} 0 0 0 ${at(rim(0, w))}`, 'none', 0.9);
  for (let c = 0; c < 3; c++)
    for (let i = 0; i < 7; i++) {
      const a = Math.PI * (0.07 + i * 0.14 + (c % 2 ? 0.07 : 0));
      if (a < Math.PI * 0.98) p.line(rim(a, c * 6.6), rim(a, c * 6.6 + 6.4), 0.9);
    }
  p.path(`M${at(rim(Math.PI, h))} L${at(rim(Math.PI, 0))} A${f1(rx)},${f1(ry)} 0 0 0 ${at(rim(0, 0))} L${at(rim(0, h))}`, 'none', 2);
  p.ellipse(cx, cy - h, rx, ry, PAPER, 2).ellipse(cx, cy - h, rx * 0.7, ry * 0.7, INK, 1);
  // posts stand on the rim
  for (const v of [0.16, 0.78]) p.box(0.47, v, 0.53, v + 0.06, h, 58, { sw: 1.4 });
  // windlass, rope and bucket
  p.box(0.475, 0.22, 0.525, 0.78, 42, 45, { sw: 1.2 });
  const [bx, by] = p.p(0.5, 0.5, 24);
  p.line(pt(bx, by - 19), pt(bx, by - 9), 1.2);
  p.path(`M${f1(bx - 4)},${f1(by - 5)} Q${f1(bx)},${f1(by - 13)} ${f1(bx + 4)},${f1(by - 5)}`, 'none', 0.9);
  p.path(`M${f1(bx - 4)},${f1(by - 5)} L${f1(bx - 3)},${f1(by + 2)} Q${f1(bx)},${f1(by + 4)} ${f1(bx + 3)},${f1(by + 2)} L${f1(bx + 4)},${f1(by - 5)} Z`, SHADE, 1.2);
  p.ellipse(bx, by - 5, 4, 1.7, PAPER, 1);
  // little gable roof, ridge along v
  p.last();
  const seeU = p.visible('+u'), seeV = p.visible('+v');
  const nearU = seeU ? 0.88 : 0.12, nearV = seeV ? 0.94 : 0.06;
  const E = 52, R = 74;
  p.quad([[0.12, nearV, E], [0.88, nearV, E], [0.5, nearV, R]], sidePaint(p, 0, seeV ? 1 : -1), 2);
  p.quad([[0.36, nearV, E], [0.64, nearV, E], [0.5, nearV, R - 11]], HATCH, 0.8);
  p.quad([[nearU, 0.06, E], [nearU, 0.94, E], [0.5, 0.94, R], [0.5, 0.06, R]], sidePaint(p, seeU ? 1 : -1, 0), 2);
  for (let i = 1; i < 6; i++) p.seg(nearU, 0.06 + i * 0.147, E, 0.5, 0.06 + i * 0.147, R, 0.8);
  return p.toString();
}

// ---------- fences ----------

function woodFence(rot: number, slot: Slot): string {
  const p = wallPen(rot, slot);
  const H = 42;
  const n = 6;
  const byDepth = (a: number, b: number) => depth(p, a, 0) - depth(p, b, 0);
  const front = sidePaint(p, 0, 1);
  const seeU = p.visible('+u');
  const edge = sidePaint(p, seeU ? 1 : -1, 0);
  // posts and rails behind, pickets in front
  for (const u of [0.03, 0.89].sort(byDepth)) p.box(u, 0, u + 0.08, 0.05, 0, H - 4, { sw: 1.2 });
  for (const w of [9, 28]) p.box(0, 0.05, 1, 0.08, w, w + 5, { sw: 1.2 });
  for (const i of Array.from({ length: n }, (_, k) => k).sort(byDepth)) {
    const a = i / n + 0.018, b = (i + 1) / n - 0.018, m = (a + b) / 2;
    const top = H - 6 + ((i * 5) % 3);
    const e = seeU ? b : a;
    p.quad([[e, 0.08, 1], [e, 0.115, 1], [e, 0.115, top], [m, 0.115, top + 7], [m, 0.08, top + 7], [e, 0.08, top]], edge, 1);
    p.quad([[a, 0.115, 1], [b, 0.115, 1], [b, 0.115, top], [m, 0.115, top + 7], [a, 0.115, top]], front, 1.5);
    // grain and nails
    p.seg(m - 0.015, 0.115, 14 + ((i * 7) % 5), m - 0.015, 0.115, 22 + ((i * 5) % 6), 0.7);
    for (const w of [11.5, 30.5]) {
      const [x, y] = p.p(m + 0.015, 0.115, w);
      p.ellipse(x, y, 0.8, 0.8, INK, 0);
    }
  }
  return p.toString();
}

// ---------- catalogue ----------

export const NATURE_TILES: TileDef[] = [
  T('nat-sand', 'nature', 'ground', 'Пісок', 'floor', (r) => sand(r), { baseTex: 'stipple' }),
  T('nat-path', 'nature', 'ground', 'Стежка', 'floor', (r) => trail(r), { baseTex: 'dense' }),
  T('nat-mud', 'nature', 'ground', 'Багнюка', 'floor', (r) => mud(r), { baseTex: 'dense' }),
  T('nat-cliff-low', 'nature', 'rocks', 'Скеля (1 рівень)', 'floor', () => cliffLow(), { solid: true }),
  T('nat-water', 'nature', 'water', 'Вода', 'floor', (r) => water(r), { baseTex: 'plain' }),
  T('nat-shallows', 'nature', 'water', 'Мілина', 'floor', (r) => shallows(r), { baseTex: 'plain' }),
  T('nat-cave-floor', 'nature', 'rocks', 'Дно печери', 'floor', (r) => caveFloor(r), { baseTex: 'dense' }),
  T('nat-stalagmite', 'nature', 'rocks', 'Сталагміт', 'object', (r) => stalagmite(r)),
  T('nat-cave-mouth', 'nature', 'rocks', 'Вхід у печеру', 'wall', (r, s) => caveMouth(r, s)),
  T('nat-rubble', 'nature', 'rocks', 'Осип каміння', 'object', (r) => rubble(r)),
  T('nat-pine', 'nature', 'plants', 'Ялина', 'object', (r) => pine(r)),
  T('nat-dead-tree', 'nature', 'plants', 'Сухе дерево', 'object', (r) => deadTree(r)),
  T('nat-stump', 'nature', 'plants', 'Пеньок', 'object', (r) => stump(r)),
  T('nat-log', 'nature', 'plants', 'Повалене дерево', 'object', (r) => fallenTree(r)),
  T('nat-tall-grass', 'nature', 'plants', 'Висока трава', 'object', (r) => tallGrass(r)),
  T('nat-reeds', 'nature', 'water', 'Очерет', 'object', (r) => reeds(r)),
  T('nat-campfire', 'nature', 'props', 'Багаття', 'object', (r) => campfire(r)),
  T('nat-tent', 'nature', 'props', 'Намет', 'object', (r) => tent(r)),
  T('nat-firewood', 'nature', 'props', 'Дрова', 'object', (r) => firewood(r)),
  T('nat-well', 'nature', 'props', 'Криниця', 'object', (r) => well(r)),
  T('nat-fence-wood', 'nature', 'fences', "Дерев'яний паркан", 'wall', (r, s) => woodFence(r, s)),
];
