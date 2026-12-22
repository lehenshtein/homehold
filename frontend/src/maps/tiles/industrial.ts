// Industrial theme: workshop floors, service walls, machines and props.
// Not compiled or rendered yet: check with tsc, tiles.test.ts and by eye in all four rotations.
import type { Slot } from '../model';
import { HATCH, INK, PAPER, Pen, rng, SHADE, STIPPLE, STIPPLE_DENSE, type Fill, type Pt } from '../draw';
import { T, wall, wallPen, WALL_H, WALL_T, type TileDef } from '../tile-kit';

type Side = '+u' | '+v' | '-u' | '-v';
type Axis = 'u' | 'v';

/** screen px of height per cell unit, so upright circles look round */
const UP = 39;

// ---------- local helpers ----------

/** start a new depth-sorted part at a local point; layer = height it sorts at */
function at(p: Pen, u: number, v: number, layer = 0): Pen {
  return p.box(u, v, u, v, layer, layer, { top: 'none', sw: 0 });
}

/** a box painted into the current part (the caller controls the order) */
function slab(p: Pen, u0: number, v0: number, u1: number, v1: number, w0: number, w1: number, sw = 1.5): Pen {
  const u = p.visible('+u') ? u1 : u0;
  const v = p.visible('+v') ? v1 : v0;
  const uRight = p.p(u, 0.5)[0] > p.p((u0 + u1) / 2, 0.5)[0];
  p.quad([[u, v0, w0], [u, v1, w0], [u, v1, w1], [u, v0, w1]], uRight ? SHADE : PAPER, sw);
  p.quad([[u0, v, w0], [u1, v, w0], [u1, v, w1], [u0, v, w1]], uRight ? PAPER : SHADE, sw);
  return p.quad([[u0, v0, w1], [u1, v0, w1], [u1, v1, w1], [u0, v1, w1]], PAPER, sw);
}

/** details on an upright face; draws nothing when the face is turned away */
class Face {
  private vis: boolean;
  constructor(private pen: Pen, private side: Side, private pos: number) {
    this.vis = pen.visible(side);
  }
  private pt(a: number, w: number): Pt {
    return this.side[1] === 'u' ? this.pen.p(this.pos, a, w) : this.pen.p(a, this.pos, w);
  }
  poly(pts: Pt[], fill: Fill, sw = 1): this {
    if (this.vis) this.pen.poly(pts.map(([a, w]) => this.pt(a, w)), fill, sw);
    return this;
  }
  rect(a0: number, a1: number, w0: number, w1: number, fill: Fill = 'none', sw = 1): this {
    return this.poly([[a0, w0], [a1, w0], [a1, w1], [a0, w1]], fill, sw);
  }
  line(a0: number, w0: number, a1: number, w1: number, sw = 1): this {
    if (this.vis) this.pen.line(this.pt(a0, w0), this.pt(a1, w1), sw);
    return this;
  }
  slats(a0: number, a1: number, w0: number, w1: number, n: number, sw = 0.8): this {
    for (let i = 0; i < n; i++) {
      const w = w0 + ((w1 - w0) * i) / (n - 1);
      this.line(a0, w, a1, w, sw);
    }
    return this;
  }
  dot(a: number, w: number, r: number, fill: Fill = INK, sw = 0): this {
    const [x, y] = this.pt(a, w);
    if (this.vis) this.pen.ellipse(x, y, r, r, fill, sw);
    return this;
  }
}
const on = (p: Pen, side: Side, pos: number) => new Face(p, side, pos);

/** points of an upright circle whose axis runs along u or v */
function ring(p: Pen, axis: Axis, pos: number, c: number, w: number, r: number): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i < 24; i++) {
    const t = (i / 24) * Math.PI * 2;
    const a = c + r * Math.cos(t), h = w + r * UP * Math.sin(t);
    pts.push(axis === 'u' ? p.p(pos, a, h) : p.p(a, pos, h));
  }
  return pts;
}

function hull(pts: Pt[]): Pt[] {
  const s = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: Pt[]): Pt[] => {
    const h: Pt[] = [];
    for (const q of list) {
      while (h.length > 1) {
        const a = h[h.length - 2], b = h[h.length - 1];
        if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 0) break;
        h.pop();
      }
      h.push(q);
    }
    return h.slice(0, -1);
  };
  return [...half(s), ...half([...s].reverse())];
}

/** the end of a lying thing that faces the viewer */
const nearEnd = (p: Pen, axis: Axis, a0: number, a1: number) => (p.visible(axis === 'u' ? '+u' : '+v') ? a1 : a0);

/** lying cylinder from a0 to a1 along an axis, centre (c, w), radius r in cells */
function lying(p: Pen, axis: Axis, a0: number, a1: number, c: number, w: number, r: number, f: { sw?: number; body?: Fill; cap?: Fill } = {}): Pen {
  const near = nearEnd(p, axis, a0, a1);
  const cap = ring(p, axis, near, c, w, r);
  const back = ring(p, axis, near === a1 ? a0 : a1, c, w, r);
  const capRight = cap[0][0] > back[0][0];
  p.poly(hull([...cap, ...back]), f.body ?? (capRight ? PAPER : SHADE), f.sw ?? 1.5);
  return p.poly(cap, f.cap ?? (capRight ? SHADE : PAPER), f.sw ?? 1.5);
}

/** dark tyre with a light hub, axle along v */
function wheel(p: Pen, u: number, v0: number, v1: number, r: number): Pen {
  lying(p, 'v', v0, v1, u, r * UP, r, { body: INK, cap: INK, sw: 1 });
  return p.poly(ring(p, 'v', nearEnd(p, 'v', v0, v1), u, r * UP, r * 0.5), PAPER, 0.8);
}

/** upright cylinder, lit on the left and shaded on the right */
function drum(p: Pen, u: number, v: number, r: number, w0: number, w1: number): Pen {
  p.cylinder(u, v, r, w0, w1, PAPER, PAPER);
  const [cx, cy] = p.p(u, v, w0);
  const rx = r * 45.25, ry = r * 22.63, h = w1 - w0;
  const arc: Pt[] = [];
  for (let i = 0; i <= 8; i++) {
    const x = 0.25 + (i / 8) * 0.75;
    arc.push([Math.round((cx + rx * x) * 10) / 10, Math.round((cy + ry * Math.sqrt(1 - x * x)) * 10) / 10]);
  }
  const up = arc.map(([x, y]): Pt => [x, Math.round((y - h) * 10) / 10]);
  p.shade([...arc, ...up.reverse()], SHADE);
  return p.cylinder(u, v, r, w0, w1, 'none', PAPER);
}

/** front half of a hoop around an upright cylinder */
function hoop(p: Pen, u: number, v: number, r: number, w: number, sw = 1): Pen {
  const [cx, cy] = p.p(u, v, w);
  const rx = r * 45.25, ry = r * 22.63;
  return p.path(`M${(cx - rx).toFixed(1)},${cy.toFixed(1)} A${rx.toFixed(1)},${ry.toFixed(1)} 0 0 0 ${(cx + rx).toFixed(1)},${cy.toFixed(1)}`, 'none', sw);
}

/** closed outline with rounded corners */
function rounded(pts: Pt[], t = 0.3): string {
  const mix = (a: Pt, b: Pt, k: number) => `${(a[0] + (b[0] - a[0]) * k).toFixed(1)},${(a[1] + (b[1] - a[1]) * k).toFixed(1)}`;
  const n = pts.length;
  return pts.map((q, i) => `${i ? 'L' : 'M'}${mix(q, pts[(i + n - 1) % n], t)} Q${q[0]},${q[1]} ${mix(q, pts[(i + 1) % n], t)}`).join(' ') + ' Z';
}

// ---------- floors ----------

function concrete(rot: number): Pen {
  const p = new Pen(rot).diamond(0, PAPER);
  return p.shade([p.p(0, 0), p.p(1, 0), p.p(1, 1), p.p(0, 1)], STIPPLE);
}

function hazardFloor(rot: number): string {
  const p = concrete(rot);
  p.quad([[0, 0.76, 0], [1, 0.76, 0], [1, 1, 0], [0, 1, 0]], PAPER, 1);
  for (let i = 0; i < 5; i++) {
    const u = i * 0.2;
    p.shade([p.p(u, 0.76), p.p(u + 0.1, 0.76), p.p(u + 0.2, 1), p.p(u + 0.1, 1)], INK);
  }
  return p.diamond(0, 'none').toString();
}

function oilFloor(rot: number): string {
  const p = concrete(rot);
  const rnd = rng(17);
  const blob = (cu: number, cv: number, r: number): string => {
    const pts: Pt[] = [];
    for (let i = 0; i < 10; i++) {
      const t = (i / 10) * Math.PI * 2, k = r * (0.72 + rnd() * 0.42);
      pts.push(p.p(cu + Math.cos(t) * k, cv + Math.sin(t) * k));
    }
    return rounded(pts, 0.5);
  };
  const main = blob(0.46, 0.5, 0.32);
  p.path(main, SHADE, 1.2).path(main, STIPPLE_DENSE, 0);
  p.path(blob(0.44, 0.5, 0.14), INK, 0);
  p.path(blob(0.85, 0.62, 0.06), SHADE, 1);
  p.path(blob(0.72, 0.86, 0.045), SHADE, 1);
  return p.toString();
}

function treadFloor(rot: number): string {
  const p = new Pen(rot).diamond(0, PAPER);
  const n = 6;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const u = (i + 0.5) / n, v = (j + 0.5) / n;
      if ((i + j) % 2) p.seg(u - 0.055, v, 0, u + 0.055, v, 0, 1.6);
      else p.seg(u, v - 0.055, 0, u, v + 0.055, 0, 1.6);
    }
  return p.toString();
}

// ---------- walls ----------

function ventWall(rot: number, slot: Slot): string {
  const p = wallPen(rot, slot);
  // louvred grille
  on(p, '+v', WALL_T).rect(0.26, 0.74, 10, 36, PAPER, 1.5).rect(0.31, 0.69, 13, 33, SHADE, 1).slats(0.31, 0.69, 16, 30, 5, 1);
  // duct under the ceiling, running on into the next cell
  p.box(0, WALL_T, 1, 0.36, 44, 60, { sw: 1.5 });
  for (const u of [0.25, 0.75]) p.box(u - 0.025, WALL_T, u + 0.025, 0.39, 43, 61, { sw: 1 });
  return wall(rot, slot) + p.toString();
}

function pipesWall(rot: number, slot: Slot): string {
  const p = wallPen(rot, slot);
  const v = 0.2;
  // riser first, then the two mains it joins
  p.cylinder(0.7, v, 0.045, 0, 36, SHADE);
  p.cylinder(0.7, v, 0.07, 10, 13, PAPER);
  lying(p, 'u', 0, 1, v, 36, 0.06);
  lying(p, 'u', 0, 1, v, 52, 0.075);
  for (const [u, w, r] of [[0.3, 52, 0.105], [0.3, 36, 0.09], [0.7, 36, 0.09]]) lying(p, 'u', u - 0.03, u + 0.03, v, w, r, { sw: 1 });
  // valve handwheel on the riser
  p.seg(0.7, v, 22, 0.7, v + 0.1, 22, 2);
  p.poly(ring(p, 'v', v + 0.1, 0.7, 22, 0.12), PAPER, 1.5);
  p.seg(0.6, v + 0.1, 22, 0.8, v + 0.1, 22, 1).seg(0.7, v + 0.1, 18, 0.7, v + 0.1, 26, 1);
  return wall(rot, slot, { texture: 'brick' }) + p.toString();
}

function meshFence(rot: number, slot: Slot): string {
  const p = wallPen(rot, slot);
  const v = 0.06, w0 = 4, w1 = WALL_H - 10, run = 0.9;
  const wire = (c: number, dir: 1 | -1) => {
    // one wire from (c, w0) to (c + run, w1), clipped to the cell
    const t0 = Math.max(0, -c / run), t1 = Math.min(1, (1 - c) / run);
    if (t1 <= t0) return;
    const U = (t: number) => (dir === 1 ? c + run * t : 1 - (c + run * t));
    p.seg(U(t0), v, w0 + (w1 - w0) * t0, U(t1), v, w0 + (w1 - w0) * t1, 0.7);
  };
  for (let i = -8; i < 10; i++) {
    wire(i * 0.1, 1);
    wire(i * 0.1, -1);
  }
  p.seg(0, v, w0, 1, v, w0, 1.5).seg(0, v, w1, 1, v, w1, 2.5);
  // posts sit on the cell borders so neighbours share them
  for (const u of rot % 2 ? [1, 0] : [0, 1]) p.box(u - 0.025, v - 0.025, u + 0.025, v + 0.025, 0, w1 + 5, { sw: 1.2 });
  return p.toString();
}

// ---------- vehicles ----------

function forklift(rot: number): string {
  const p = new Pen(rot);
  for (const u of [0.18, 0.5])
    for (const v of [0.18, 0.74]) {
      at(p, u, v < 0.5 ? 0.18 : 0.82);
      wheel(p, u, v, v + 0.08, u < 0.3 ? 0.1 : 0.125);
    }
  // chassis, counterweight, seat and overhead guard move together
  at(p, 0.34, 0.5);
  const weight = () => {
    slab(p, 0.05, 0.24, 0.26, 0.76, 5, 28, 2);
  };
  const deck = () => {
    slab(p, 0.26, 0.24, 0.6, 0.76, 5, 18, 2);
    on(p, '+v', 0.76).line(0.3, 14, 0.56, 14);
    on(p, '-v', 0.24).line(0.3, 14, 0.56, 14);
  };
  const seat = () => {
    slab(p, 0.28, 0.38, 0.4, 0.62, 18, 23, 1);
    slab(p, 0.26, 0.38, 0.3, 0.62, 23, 36, 1);
  };
  const steering = () => {
    const [x, y] = p.p(0.49, 0.5, 32);
    p.seg(0.56, 0.5, 18, 0.5, 0.5, 31, 1.8).ellipse(x, y, 4, 2.4, 'none', 1.4);
  };
  for (const part of p.visible('+u') ? [weight, deck, seat, steering] : [deck, steering, seat, weight]) part();
  for (const v of [0.27, 0.73]) p.seg(0.14, v, 28, 0.2, v, 60, 2.2).seg(0.58, v, 18, 0.54, v, 60, 2.2);
  slab(p, 0.16, 0.24, 0.58, 0.76, 60, 63);
  for (let i = 1; i < 5; i++) p.seg(0.16 + i * 0.084, 0.24, 63, 0.16 + i * 0.084, 0.76, 63, 0.8);
  // mast and carriage
  at(p, 0.67, 0.5);
  const rails = () => {
    for (const v of p.visible('+v') ? [0.31, 0.64] : [0.64, 0.31]) slab(p, 0.63, v, 0.68, v + 0.05, 2, 68, 1.2);
    for (const w of [40, 66]) p.seg(0.68, 0.34, w, 0.68, 0.66, w, 2);
  };
  const carriage = () => {
    slab(p, 0.68, 0.28, 0.72, 0.72, 5, 17, 1.2);
  };
  for (const part of p.visible('+u') ? [rails, carriage] : [carriage, rails]) part();
  // forks
  at(p, 0.86, 0.5);
  for (const v of p.visible('+v') ? [0.33, 0.58] : [0.58, 0.33]) slab(p, 0.72, v, 1, v + 0.09, 2, 4, 1.2);
  return p.toString();
}

function handtruck(rot: number): string {
  const p = new Pen(rot);
  for (const v of [0.2, 0.72]) {
    at(p, 0.36, v < 0.5 ? 0.2 : 0.8);
    wheel(p, 0.36, v, v + 0.08, 0.12);
  }
  // leaning frame with a looped handle
  at(p, 0.4, 0.5);
  const U = (w: number) => 0.46 - w * 0.0035;
  for (const v of [0.33, 0.67]) p.seg(U(2), v, 2, U(54), v, 54, 2.6);
  for (const w of [12, 24, 36, 46]) p.seg(U(w), 0.33, w, U(w), 0.67, w, 1.6);
  p.seg(U(54), 0.33, 54, 0.2, 0.4, 58, 2.6).seg(U(54), 0.67, 54, 0.2, 0.6, 58, 2.6).seg(0.2, 0.4, 58, 0.2, 0.6, 58, 2.6);
  p.seg(0.36, 0.24, 4.7, 0.36, 0.76, 4.7, 1.6);
  // toe plate with a carton on it
  at(p, 0.66, 0.5);
  slab(p, 0.46, 0.28, 0.84, 0.72, 0, 2);
  slab(p, 0.48, 0.31, 0.8, 0.69, 2, 22, 1.8);
  p.seg(0.48, 0.5, 22, 0.8, 0.5, 22, 1);
  on(p, '+u', 0.8).line(0.5, 22, 0.5, 15);
  on(p, '-u', 0.48).line(0.5, 22, 0.5, 15);
  return p.toString();
}

// ---------- machines ----------

function generator(rot: number): string {
  const p = new Pen(rot);
  p.box(0.06, 0.2, 0.94, 0.8, 0, 5, { texLeft: HATCH });
  p.box(0.1, 0.24, 0.9, 0.76, 5, 38);
  for (const [side, v] of [['+v', 0.76], ['-v', 0.24]] as Array<[Side, number]>)
    on(p, side, v).rect(0.16, 0.48, 11, 32).slats(0.19, 0.45, 15, 28, 5).rect(0.54, 0.84, 11, 32).line(0.58, 20, 0.58, 24, 2);
  // control panel on one end, radiator on the other
  on(p, '+u', 0.9).rect(0.32, 0.68, 18, 33, PAPER).dot(0.41, 28, 2, PAPER, 1).dot(0.52, 28, 2, PAPER, 1).dot(0.62, 28, 1.3).line(0.38, 22, 0.62, 22, 1.4);
  on(p, '-u', 0.1).rect(0.3, 0.7, 10, 33, SHADE).slats(0.3, 0.7, 13, 30, 7);
  // exhaust stack and fuel cap
  at(p, 0.26, 0.42, 39);
  p.cylinder(0.26, 0.42, 0.055, 38, 54, SHADE, INK);
  at(p, 0.74, 0.52, 39);
  p.cylinder(0.74, 0.52, 0.07, 38, 41);
  return p.toString();
}

function electricPanel(rot: number): string {
  const p = new Pen(rot);
  p.box(0.08, 0.16, 0.42, 0.84, 0, 5, { right: INK, left: INK });
  p.box(0.08, 0.16, 0.42, 0.84, 5, 62);
  // double door: meter, lamps, handles, warning sign, vents
  on(p, '+u', 0.42)
    .line(0.5, 6, 0.5, 61)
    .rect(0.22, 0.44, 46, 56, PAPER)
    .line(0.27, 49, 0.33, 53, 1.2)
    .dot(0.58, 52, 1.7, PAPER, 1).dot(0.67, 52, 1.7).dot(0.76, 52, 1.7, PAPER, 1)
    .line(0.46, 28, 0.46, 34, 2).line(0.54, 28, 0.54, 34, 2)
    .poly([[0.57, 27], [0.81, 27], [0.69, 43]], PAPER, 1.2)
    .line(0.7, 38, 0.67, 33, 1.1).line(0.67, 33, 0.71, 33, 1.1).line(0.71, 33, 0.68, 29, 1.1)
    .slats(0.22, 0.44, 11, 20, 4).slats(0.56, 0.78, 11, 20, 4);
  for (const [side, v] of [['+v', 0.84], ['-v', 0.16]] as Array<[Side, number]>) on(p, side, v).slats(0.16, 0.34, 46, 55, 4);
  // cable conduits out of the top
  for (const v of [0.34, 0.5, 0.66]) {
    at(p, 0.22, v, 63);
    p.cylinder(0.22, v, 0.035, 62, 70, SHADE);
  }
  return p.toString();
}

function conveyor(rot: number): string {
  const p = new Pen(rot);
  for (const u of [0.12, 0.82]) {
    for (const v of [0.18, 0.76]) p.box(u, v, u + 0.06, v + 0.06, 0, 20, { sw: 1.2 });
    at(p, u + 0.03, 0.5);
    slab(p, u + 0.01, 0.24, u + 0.05, 0.76, 6, 9, 1);
  }
  // roller bed
  p.box(0, 0.2, 1, 0.8, 20, 25, { top: SHADE, sw: 1.5 });
  for (let i = 0; i < 8; i++) {
    const u = (i + 0.5) / 8;
    p.quad([[u - 0.04, 0.2, 25], [u + 0.04, 0.2, 25], [u + 0.04, 0.8, 25], [u - 0.04, 0.8, 25]], PAPER, 0.9);
  }
  // side rails with axle bolts
  for (const v of [0.14, 0.8]) {
    p.box(0, v, 1, v + 0.06, 20, 28, { sw: 1.5 });
    const face = v < 0.5 ? on(p, '-v', v) : on(p, '+v', v + 0.06);
    for (let i = 0; i < 8; i++) face.dot((i + 0.5) / 8, 24, 0.9);
  }
  return p.toString();
}

function tank(rot: number): string {
  const p = new Pen(rot);
  const r = 0.36, h = 68;
  const ladder = () => {
    for (const v of [0.41, 0.59]) p.seg(0.9, v, 0, 0.9, v, h + 8, 1.8).seg(0.9, v, h + 8, 0.76, v, h + 5, 1.8);
    for (let w = 6; w < h + 6; w += 7) p.seg(0.9, 0.41, w, 0.9, 0.59, w, 1.2);
  };
  if (!p.visible('+u')) ladder();
  p.cylinder(0.5, 0.5, r + 0.04, 0, 4, SHADE);
  drum(p, 0.5, 0.5, r, 4, h);
  for (const w of [22, 46]) hoop(p, 0.5, 0.5, r, w);
  // domed lid with a hatch
  const [cx, cy] = p.p(0.5, 0.5, h);
  const rx = r * 45.25, ry = r * 22.63;
  p.path(`M${(cx - rx).toFixed(1)},${cy} C${(cx - rx * 0.7).toFixed(1)},${cy - 13} ${(cx + rx * 0.7).toFixed(1)},${cy - 13} ${(cx + rx).toFixed(1)},${cy} A${rx.toFixed(1)},${ry.toFixed(1)} 0 0 1 ${(cx - rx).toFixed(1)},${cy} Z`, PAPER, 2);
  p.cylinder(0.5, 0.5, 0.1, h + 6, h + 10, SHADE);
  // drain valve
  if (p.visible('+v')) {
    lying(p, 'v', 0.84, 0.95, 0.5, 11, 0.055, { sw: 1.2 });
    p.seg(0.5, 0.9, 13, 0.5, 0.9, 18, 1.5).seg(0.45, 0.9, 18, 0.55, 0.9, 18, 2);
  }
  if (p.visible('+u')) ladder();
  return p.toString();
}

function compressor(rot: number): string {
  const p = new Pen(rot);
  for (const v of [0.22, 0.7]) {
    at(p, 0.24, v < 0.5 ? 0.22 : 0.78);
    wheel(p, 0.24, v, v + 0.08, 0.12);
  }
  // receiver on its foot
  at(p, 0.5, 0.5);
  slab(p, 0.76, 0.4, 0.82, 0.6, 0, 10, 1.2);
  lying(p, 'u', 0.08, 0.92, 0.5, 16, 0.2, { sw: 2 });
  p.poly(ring(p, 'u', nearEnd(p, 'u', 0.08, 0.92), 0.5, 16, 0.11), 'none', 0.9);
  // base plate
  p.box(0.2, 0.34, 0.82, 0.66, 24, 26, { sw: 1.5 });
  // finned pump
  at(p, 0.33, 0.48, 26);
  slab(p, 0.24, 0.4, 0.42, 0.58, 26, 37);
  on(p, '+v', 0.58).slats(0.24, 0.42, 29, 35, 3);
  on(p, '-v', 0.4).slats(0.24, 0.42, 29, 35, 3);
  on(p, '+u', 0.42).slats(0.4, 0.58, 29, 35, 3);
  on(p, '-u', 0.24).slats(0.4, 0.58, 29, 35, 3);
  slab(p, 0.27, 0.43, 0.39, 0.55, 37, 41, 1.2);
  // motor
  at(p, 0.68, 0.48, 26);
  lying(p, 'v', 0.38, 0.58, 0.68, 32, 0.12);
  // belt drive
  at(p, 0.5, 0.72, 26);
  lying(p, 'v', 0.61, 0.66, 0.34, 34, 0.15, { sw: 1.2 });
  lying(p, 'v', 0.61, 0.66, 0.68, 32, 0.09, { sw: 1.2 });
  const belt = nearEnd(p, 'v', 0.61, 0.66);
  p.seg(0.34, belt, 39.8, 0.68, belt, 35.5, 1.2).seg(0.34, belt, 28.2, 0.68, belt, 28.5, 1.2);
  // push handle
  at(p, 0.95, 0.5, 26);
  for (const v of [0.4, 0.6]) p.seg(0.86, v, 20, 0.97, v, 32, 2);
  p.seg(0.97, 0.4, 32, 0.97, 0.6, 32, 2.4);
  return p.toString();
}

function lathe(rot: number): string {
  const p = new Pen(rot);
  p.box(0.05, 0.3, 0.32, 0.72, 0, 20);
  on(p, '+v', 0.72).rect(0.1, 0.27, 4, 16);
  p.box(0.7, 0.3, 0.92, 0.72, 0, 20);
  p.box(0.03, 0.24, 0.97, 0.78, 20, 23, { sw: 1.5 });
  p.box(0.05, 0.36, 0.95, 0.64, 23, 28, { sw: 1.5 });
  p.seg(0.05, 0.45, 28, 0.95, 0.45, 28, 0.8).seg(0.05, 0.55, 28, 0.95, 0.55, 28, 0.8);
  // everything on the bed shares one layer, sorted along it: headstock
  at(p, 0.18, 0.5, 28);
  slab(p, 0.05, 0.32, 0.31, 0.68, 28, 50, 2);
  on(p, '+v', 0.68).rect(0.09, 0.27, 40, 47, PAPER).dot(0.13, 35, 1.8, PAPER, 1).dot(0.22, 35, 1.8, PAPER, 1).line(0.13, 35, 0.15, 31, 1.4).line(0.22, 35, 0.24, 31, 1.4);
  on(p, '-v', 0.32).slats(0.1, 0.26, 34, 44, 4);
  // chuck and workpiece
  at(p, 0.36, 0.5, 28);
  lying(p, 'u', 0.31, 0.4, 0.5, 39, 0.14);
  if (p.visible('+u')) p.poly(ring(p, 'u', 0.4, 0.5, 39, 0.07), PAPER, 1);
  at(p, 0.55, 0.5, 28);
  lying(p, 'u', 0.4, 0.76, 0.5, 39, 0.04, { sw: 1.2 });
  // carriage with tool post and handwheel, on the operator's side
  at(p, 0.58, 0.68, 28);
  slab(p, 0.5, 0.58, 0.66, 0.8, p.visible('+v') ? 24 : 28, 32);
  slab(p, 0.55, 0.6, 0.62, 0.68, 32, 37, 1.2);
  if (p.visible('+v')) {
    const [x, y] = p.p(0.58, 0.84, 27);
    p.poly(ring(p, 'v', 0.84, 0.58, 27, 0.08), PAPER, 1.2).ellipse(x, y, 1, 1, INK, 0);
  }
  // tailstock
  at(p, 0.84, 0.5, 28);
  slab(p, 0.76, 0.39, 0.92, 0.61, 28, 44);
  if (p.visible('+u')) lying(p, 'u', 0.92, 0.95, 0.5, 37, 0.09, { sw: 1.2, cap: PAPER });
  return p.toString();
}

// ---------- props ----------

function gasCylinders(rot: number): string {
  const p = new Pen(rot);
  const bottle = (u: number, v: number, h: number, shoulder: Fill) => {
    const r = 0.145;
    at(p, u, v);
    drum(p, u, v, r, 0, h);
    const [cx, cy] = p.p(u, v, h);
    const rx = r * 45.25, ry = r * 22.63;
    const X = (k: number) => (cx + rx * k).toFixed(1);
    // shoulder, neck and valve
    p.path(`M${X(-1)},${cy} C${X(-1)},${cy - 7} ${X(-0.4)},${cy - 8} ${X(-0.35)},${cy - 10} L${X(0.35)},${cy - 10} C${X(0.4)},${cy - 8} ${X(1)},${cy - 7} ${X(1)},${cy} A${rx.toFixed(1)},${ry.toFixed(1)} 0 0 1 ${X(-1)},${cy} Z`, shoulder, 1.8);
    p.line([cx, cy - 10], [cx, cy - 15], 2.6).line([cx - 3, cy - 15], [cx + 3, cy - 15], 2).line([cx, cy - 12], [cx + 4, cy - 12], 1.6);
    hoop(p, u, v, r, 8, 0.9);
  };
  bottle(0.3, 0.28, 48, SHADE);
  bottle(0.3, 0.7, 48, PAPER);
  bottle(0.7, 0.5, 40, INK);
  return p.toString();
}

function lockers(rot: number): string {
  const p = new Pen(rot);
  p.box(0.08, 0.06, 0.42, 0.94, 0, 4, { left: INK, right: INK });
  p.box(0.08, 0.06, 0.42, 0.94, 4, 60);
  const f = on(p, '+u', 0.42);
  for (let i = 0; i < 3; i++) {
    const v = 0.06 + (i * 0.88) / 3;
    f.rect(v + 0.03, v + 0.263, 7, 57).slats(v + 0.09, v + 0.2, 45, 52, 3, 1).slats(v + 0.09, v + 0.2, 12, 16, 2, 1).line(v + 0.225, 28, v + 0.225, 33, 2);
  }
  return p.toString();
}

function toolCart(rot: number): string {
  const p = new Pen(rot);
  for (const u of [0.3, 0.7])
    for (const v of [0.2, 0.8]) {
      at(p, u, v);
      wheel(p, u, v - 0.03, v + 0.03, 0.07);
    }
  p.box(0.24, 0.14, 0.76, 0.86, 6, 34);
  const f = on(p, '+u', 0.76);
  for (const [w0, w1] of [[8, 17], [18, 24], [25, 31]]) f.rect(0.19, 0.81, w0, w1).line(0.38, w1 - 2, 0.62, w1 - 2, 2);
  // tray
  p.box(0.21, 0.11, 0.79, 0.89, 34, 37, { sw: 1.5 });
  p.quad([[0.26, 0.16, 37], [0.74, 0.16, 37], [0.74, 0.84, 37], [0.26, 0.84, 37]], SHADE, 1);
  // spanner and screwdriver
  const [sx, sy] = p.p(0.62, 0.75, 37);
  p.seg(0.62, 0.5, 37, 0.62, 0.72, 37, 2.2).ellipse(sx, sy, 2.4, 1.6, PAPER, 1.3);
  p.seg(0.48, 0.52, 37, 0.48, 0.63, 37, 3.4).seg(0.48, 0.63, 37, 0.48, 0.78, 37, 1.2);
  // toolbox with a handle
  p.box(0.34, 0.2, 0.6, 0.44, 37, 45, { sw: 1.3 });
  p.seg(0.47, 0.25, 45, 0.47, 0.25, 49, 1.4).seg(0.47, 0.39, 45, 0.47, 0.39, 49, 1.4).seg(0.47, 0.25, 49, 0.47, 0.39, 49, 1.8);
  // push bar
  at(p, 0.5, 0.95, 34);
  for (const u of [0.3, 0.7]) p.seg(u, 0.89, 37, u, 0.97, 41, 1.6);
  p.seg(0.3, 0.97, 41, 0.7, 0.97, 41, 2.4);
  return p.toString();
}

function sacks(rot: number): string {
  const p = new Pen(rot);
  const h = 11;
  const up = ([x, y]: Pt, k = h): Pt => [x, Math.round((y - k) * 10) / 10];
  const mix = (a: Pt, b: Pt, k: number): Pt => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  const sack = (u0: number, v0: number, u1: number, v1: number, w: number) => {
    at(p, (u0 + u1) / 2, (v0 + v1) / 2, w);
    // footprint corners by where they land on screen
    const c = ([[u0, v0], [u1, v0], [u1, v1], [u0, v1]] as Pt[]).map(([u, v]) => p.p(u, v, w));
    const byY = [...c].sort((a, b) => a[1] - b[1]);
    const byX = [...c].sort((a, b) => a[0] - b[0]);
    const back = byY[0], front = byY[3], left = byX[0], right = byX[3];
    const outline = rounded([up(back), up(right), right, front, left, up(left)], 0.34);
    p.path(outline, PAPER, 2);
    p.path(rounded([up(front, h - 1), up(right, h - 1), right, front], 0.3), SHADE, 0);
    p.path(outline, STIPPLE, 0).path(outline, 'none', 2);
    // soft front edge of the top
    const a = mix(up(left), up(front), 0.2), b = mix(up(right), up(front), 0.2), f = up(front, h - 2);
    p.path(`M${a[0].toFixed(1)},${(a[1] + 1).toFixed(1)} Q${f[0]},${f[1]} ${b[0].toFixed(1)},${(b[1] + 1).toFixed(1)}`, 'none', 1);
  };
  sack(0.06, 0.08, 0.36, 0.92, 0);
  sack(0.36, 0.08, 0.66, 0.92, 0);
  sack(0.66, 0.08, 0.96, 0.92, 0);
  sack(0.1, 0.12, 0.84, 0.48, 10);
  sack(0.1, 0.5, 0.84, 0.86, 10);
  sack(0.24, 0.16, 0.58, 0.84, 20);
  return p.toString();
}

function cableReel(rot: number): string {
  const p = new Pen(rot);
  const R = 0.42, w = R * UP;
  const flange = (v0: number) => {
    lying(p, 'v', v0, v0 + 0.07, 0.5, w, R, { sw: 2 });
    const v = nearEnd(p, 'v', v0, v0 + 0.07);
    // boards, hub and bolts
    for (const d of [-0.2, 0, 0.2]) {
      const k = Math.sqrt(R * R - d * d) * UP;
      p.seg(0.5 + d, v, w - k, 0.5 + d, v, w + k, 0.8);
    }
    p.poly(ring(p, 'v', v, 0.5, w, 0.15), PAPER, 1.2).poly(ring(p, 'v', v, 0.5, w, 0.055), INK, 1);
    for (let i = 0; i < 4; i++) {
      const t = (i + 0.5) * (Math.PI / 2);
      const [x, y] = p.p(0.5 + Math.cos(t) * 0.28, v, w + Math.sin(t) * 0.28 * UP);
      p.ellipse(x, y, 1.1, 1.1, INK, 0);
    }
  };
  // turns of cable, far to near
  const turns = () => {
    const n = 8, a = 0.21, b = 0.79, d = (b - a) / n;
    for (let i = 0; i < n; i++) {
      const v = p.visible('+v') ? a + i * d : b - (i + 1) * d;
      lying(p, 'v', v, v + d, 0.5, w, 0.33, { sw: 0.9 });
    }
  };
  const [far, near] = p.visible('+v') ? [0.14, 0.79] : [0.79, 0.14];
  flange(far);
  turns();
  flange(near);
  return p.toString();
}

function pipeStack(rot: number): string {
  const p = new Pen(rot);
  const r = 0.115, R = r * UP;
  for (const u of [0.2, 0.74]) p.box(u, 0.02, u + 0.08, 0.98, 0, 3, { sw: 1.2 });
  for (let row = 0; row < 3; row++)
    for (let i = 0; i < 4 - row; i++) {
      const v = 0.5 + (i - (3 - row) / 2) * r * 2;
      const w = 3 + R + row * R * 1.73;
      at(p, 0.5, v, 4 + row);
      lying(p, 'u', 0.03, 0.97, v, w, r, { sw: 1.6 });
      p.poly(ring(p, 'u', nearEnd(p, 'u', 0.03, 0.97), v, w, r * 0.62), INK, 0.8);
    }
  return p.toString();
}

function scaffold(rot: number): string {
  const p = new Pen(rot);
  const a = 0.07, b = 0.93, deck = 56, top = 76, t = 0.02;
  const sides: Array<[Side, Pt, Pt]> = [['-u', [a, a], [a, b]], ['+u', [b, a], [b, b]], ['-v', [a, a], [b, a]], ['+v', [a, b], [b, b]]];
  for (const [side, [u0, v0], [u1, v1]] of sides) {
    // ledgers, ladder rungs and braces below the deck
    at(p, (u0 + u1) / 2, (v0 + v1) / 2, p.visible(side) ? 2 : -1);
    p.seg(u0, v0, 6, u1, v1, 6, 1.6);
    if (side[1] === 'v') p.seg(u0, v0, 6, u1, v1, 52, 1.2).seg(u1, v1, 6, u0, v0, 52, 1.2);
    else for (const w of [15, 24, 33, 42, 50]) p.seg(u0, v0, w, u1, v1, w, 1.2);
    // guard rails above it
    at(p, (u0 + u1) / 2, (v0 + v1) / 2, p.visible(side) ? 71 : 58);
    p.seg(u0, v0, 67, u1, v1, 67, 1.4).seg(u0, v0, top - 1, u1, v1, top - 1, 1.8);
  }
  for (const u of [a, b])
    for (const v of [a, b]) {
      p.box(u - 0.05, v - 0.05, u + 0.05, v + 0.05, 0, 1.5, { sw: 1 });
      p.box(u - t, v - t, u + t, v + t, 1.5, deck, { sw: 1.1 });
      p.box(u - t, v - t, u + t, v + t, deck + 4, top, { sw: 1.1 });
    }
  // plank deck
  p.box(0.03, 0.05, 0.97, 0.95, deck, deck + 4, { sw: 1.6 });
  for (let i = 1; i < 4; i++) p.seg(0.03, 0.05 + i * 0.225, deck + 4, 0.97, 0.05 + i * 0.225, deck + 4, 0.9);
  return p.toString();
}

export const INDUSTRIAL_TILES: TileDef[] = [
  T('ind-hazard', 'industrial', 'floor', 'Бетон зі смугами', 'floor', (r) => hazardFloor(r), { baseTex: 'stipple' }),
  T('ind-oil', 'industrial', 'floor', 'Бетон з плямою мастила', 'floor', (r) => oilFloor(r), { baseTex: 'stipple' }),
  T('ind-plate', 'industrial', 'floor', 'Рифлений лист', 'floor', (r) => treadFloor(r), { baseTex: 'plain' }),
  T('ind-wall-vent', 'industrial', 'wall', 'Стіна з вентиляцією', 'wall', (r, s) => ventWall(r, s)),
  T('ind-wall-pipes', 'industrial', 'wall', 'Стіна з трубами', 'wall', (r, s) => pipesWall(r, s)),
  T('ind-fence-mesh', 'industrial', 'fences', 'Сітчастий паркан', 'wall', (r, s) => meshFence(r, s)),
  T('ind-forklift', 'industrial', 'vehicles', 'Навантажувач', 'object', (r) => forklift(r)),
  T('ind-handtruck', 'industrial', 'vehicles', 'Візок', 'object', (r) => handtruck(r)),
  T('ind-generator', 'industrial', 'machines', 'Генератор', 'object', (r) => generator(r)),
  T('ind-panel', 'industrial', 'machines', 'Електрощит', 'object', (r) => electricPanel(r)),
  T('ind-conveyor', 'industrial', 'machines', 'Конвеєр', 'object', (r) => conveyor(r)),
  T('ind-tank', 'industrial', 'machines', 'Бак', 'object', (r) => tank(r)),
  T('ind-compressor', 'industrial', 'machines', 'Компресор', 'object', (r) => compressor(r)),
  T('ind-lathe', 'industrial', 'machines', 'Токарний верстат', 'object', (r) => lathe(r)),
  T('ind-gas', 'industrial', 'props', 'Газові балони', 'object', (r) => gasCylinders(r)),
  T('ind-lockers', 'industrial', 'props', 'Шафки', 'object', (r) => lockers(r)),
  T('ind-toolcart', 'industrial', 'props', 'Візок з інструментами', 'object', (r) => toolCart(r)),
  T('ind-sacks', 'industrial', 'props', 'Мішки', 'object', (r) => sacks(r)),
  T('ind-reel', 'industrial', 'props', 'Котушка кабелю', 'object', (r) => cableReel(r)),
  T('ind-pipes', 'industrial', 'props', 'Штабель труб', 'object', (r) => pipeStack(r)),
  T('ind-scaffold', 'industrial', 'props', 'Риштування', 'object', (r) => scaffold(r)),
];
