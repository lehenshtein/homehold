// Tiny drawing kit for iso tiles. Coordinates are cell-local:
// u along the grid x axis, v along the grid y axis (both 0..1 across the
// cell), w = height in px above the cell's level. The anchor (0,0) of the
// output is the bottom vertex of the floor diamond (see geometry.ts).
//
// Only three paints exist: INK (lines, dark fills), SHADE (shaded faces),
// PAPER (lit faces). Everything recolours with the map's colours.

export const INK = 'var(--ink)';
export const SHADE = 'var(--shade)';
export const PAPER = 'var(--paper)';
export const STIPPLE = 'url(#iso-stipple)';
export const STIPPLE_DENSE = 'url(#iso-stipple-dense)';
export const HATCH = 'url(#iso-hatch)';

export type Pt = [number, number];
export type Fill = string;

const r1 = (n: number) => Math.round(n * 10) / 10;

interface Part {
  key: number;
  out: string[];
}

export class Pen {
  /** Parts are painted in key order (height first, then depth), so
   *  composed props stay correct in every rotation. A box starts a new
   *  part; lines and shapes after it belong to it. */
  private parts: Part[] = [{ key: -Infinity, out: [] }];
  private get out(): string[] {
    return this.parts[this.parts.length - 1].out;
  }
  /** rot: 0..3 quarter turns of the cell content around the cell centre.
   *  sort=false keeps drawing order as written (walls order their own pieces). */
  constructor(private rot = 0, private swap = false, private mirror = false, private sort = true) {}

  /** start a part painted after everything else (door leaves, overlays) */
  last(): this {
    this.parts.push({ key: Infinity, out: [] });
    return this;
  }

  /** which screen side a local face ends up on after rotation: '+u' (right), '+v' (left) or null (hidden) */
  facing(face: '+u' | '+v' | '-u' | '-v'): '+u' | '+v' | null {
    let [a, b] = ({ '+u': [1, 0], '-u': [-1, 0], '+v': [0, 1], '-v': [0, -1] } as const)[face] as [number, number];
    if (this.mirror) a = -a;
    if (this.swap) [a, b] = [b, a];
    for (let i = 0; i < this.rot; i++) [a, b] = [-b, a];
    return a === 1 && b === 0 ? '+u' : a === 0 && b === 1 ? '+v' : null;
  }

  /** is the local face with outward normal +u / +v / -u / -v facing the viewer after rotation? */
  visible(face: '+u' | '+v' | '-u' | '-v'): boolean {
    let [a, b] = ({ '+u': [1, 0], '-u': [-1, 0], '+v': [0, 1], '-v': [0, -1] } as const)[face] as [number, number];
    if (this.mirror) a = -a;
    if (this.swap) [a, b] = [b, a];
    for (let i = 0; i < this.rot; i++) [a, b] = [-b, a];
    return (a === 1 && b === 0) || (a === 0 && b === 1);
  }

  /** cell-local → screen, after rotation (and u/v swap for W walls). */
  p(u: number, v: number, w = 0): Pt {
    let a = this.mirror ? 1 - u : u;
    let b = v;
    if (this.swap) [a, b] = [b, a];
    for (let i = 0; i < this.rot; i++) [a, b] = [1 - b, a];
    return [r1((a - b) * 32), r1((a + b) * 16 - 32 - w)];
  }

  /** u,v of a local point after rotation/swap (for box face logic). */
  uv(u: number, v: number): Pt {
    let a = this.mirror ? 1 - u : u;
    let b = v;
    if (this.swap) [a, b] = [b, a];
    for (let i = 0; i < this.rot; i++) [a, b] = [1 - b, a];
    return [a, b];
  }

  poly(pts: Pt[], fill: Fill, sw = 2): this {
    this.out.push(`<polygon points="${pts.map((q) => q.join(',')).join(' ')}" fill="${fill}" stroke="${INK}" stroke-width="${sw}" stroke-linejoin="round"/>`);
    return this;
  }

  /** filled shape with no outline (for pattern overlays) */
  shade(pts: Pt[], fill: Fill): this {
    this.out.push(`<polygon points="${pts.map((q) => q.join(',')).join(' ')}" fill="${fill}" stroke="none"/>`);
    return this;
  }

  line(a: Pt, b: Pt, sw = 1): this {
    this.out.push(`<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${INK}" stroke-width="${sw}" stroke-linecap="round"/>`);
    return this;
  }

  path(d: string, fill: Fill, sw = 2): this {
    this.out.push(`<path d="${d}" fill="${fill}" stroke="${sw ? INK : 'none'}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round"/>`);
    return this;
  }

  ellipse(cx: number, cy: number, rx: number, ry: number, fill: Fill, sw = 2): this {
    this.out.push(`<ellipse cx="${r1(cx)}" cy="${r1(cy)}" rx="${r1(rx)}" ry="${r1(ry)}" fill="${fill}" stroke="${sw ? INK : 'none'}" stroke-width="${sw}"/>`);
    return this;
  }

  /** local-space segment */
  seg(u0: number, v0: number, w0: number, u1: number, v1: number, w1: number, sw = 1): this {
    return this.line(this.p(u0, v0, w0), this.p(u1, v1, w1), sw);
  }

  /** local-space polygon */
  quad(pts: Array<[number, number, number]>, fill: Fill, sw = 2): this {
    return this.poly(pts.map(([u, v, w]) => this.p(u, v, w)), fill, sw);
  }

  /**
   * Axis-aligned box from (u0,v0,w0) to (u1,v1,w1) in local space. Draws
   * the three faces the viewer sees: the +u face (right, shaded), the +v
   * face (left, lit) and the top.
   */
  box(u0: number, v0: number, u1: number, v1: number, w0: number, w1: number, f: { top?: Fill; left?: Fill; right?: Fill; sw?: number; texLeft?: Fill; texRight?: Fill; cross?: boolean } = {}): this {
    // rotate the footprint, then re-normalise to an axis-aligned box in screen space
    const [a0, b0] = this.uv(u0, v0);
    const [a1, b1] = this.uv(u1, v1);
    const U0 = Math.min(a0, a1), U1 = Math.max(a0, a1), V0 = Math.min(b0, b1), V1 = Math.max(b0, b1);
    const P = (u: number, v: number, w: number): Pt => [r1((u - v) * 32), r1((u + v) * 16 - 32 - w)];
    const sw = f.sw ?? 2;
    if (this.sort) this.parts.push({ key: w0 * 1000 + U0 + V0, out: [] });
    const right = [P(U1, V0, w0), P(U1, V1, w0), P(U1, V1, w1), P(U1, V0, w1)];
    const left = [P(U0, V1, w0), P(U1, V1, w0), P(U1, V1, w1), P(U0, V1, w1)];
    const top = [P(U0, V0, w1), P(U1, V0, w1), P(U1, V1, w1), P(U0, V1, w1)];
    if (w1 > w0) {
      this.poly(right, f.right ?? SHADE, sw);
      if (f.texRight) this.shade(right, f.texRight);
      this.poly(left, f.left ?? PAPER, sw);
      if (f.texLeft) this.shade(left, f.texLeft);
    }
    this.poly(top, f.top ?? PAPER, sw);
    if (f.cross && w1 > w0) {
      // a cross on both visible side faces (crates), whatever the rotation
      for (const q of [right, left]) this.line(q[0], q[2], 0.9).line(q[1], q[3], 0.9);
    }
    return this;
  }

  /** upright cylinder centred at (cu,cv), radius r (cell units), from w0 to w1 */
  cylinder(cu: number, cv: number, r: number, w0: number, w1: number, side: Fill = SHADE, top: Fill = PAPER): this {
    const [cx, cyb] = this.p(cu, cv, w0);
    const cyt = cyb - (w1 - w0);
    const rx = r * 45.25;
    const ry = r * 22.63;
    this.path(`M${r1(cx - rx)},${r1(cyt)} L${r1(cx - rx)},${r1(cyb)} A${r1(rx)},${r1(ry)} 0 0 0 ${r1(cx + rx)},${r1(cyb)} L${r1(cx + rx)},${r1(cyt)} Z`, side);
    this.ellipse(cx, cyt, rx, ry, top);
    return this;
  }

  /** floor diamond of the whole cell at height w */
  diamond(w: number, fill: Fill, sw = 1.5): this {
    return this.quad([[0, 0, w], [1, 0, w], [1, 1, w], [0, 1, w]], fill, sw);
  }

  toString(): string {
    const parts = this.sort ? [...this.parts].sort((a, b) => a.key - b.key) : this.parts;
    return parts.map((p) => p.out.join('')).join('');
  }
}

/** deterministic pseudo-random in [0,1) from a seed, for organic shapes */
export function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function patternDefs(): string {
  return `
<pattern id="iso-stipple" width="7" height="7" patternUnits="userSpaceOnUse">
  <circle cx="1.5" cy="1.5" r="0.6" fill="${INK}"/><circle cx="5" cy="4.5" r="0.5" fill="${INK}"/>
</pattern>
<pattern id="iso-stipple-dense" width="5" height="5" patternUnits="userSpaceOnUse">
  <circle cx="1" cy="1" r="0.65" fill="${INK}"/><circle cx="3.5" cy="3" r="0.6" fill="${INK}"/><circle cx="1.8" cy="4.2" r="0.45" fill="${INK}"/>
</pattern>
<pattern id="iso-hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(-30)">
  <line x1="0" y1="0" x2="0" y2="5" stroke="${INK}" stroke-width="0.8"/>
</pattern>`;
}

/** side walls under a floor tile on its open +u / +v edges (cell-local, unrotated) */
export function floorBase(openU: boolean, openV: boolean, depth: number, kind: 'thin' | 'tall', tex: 'stipple' | 'dense' | 'plain' = 'plain'): string {
  const P = (u: number, v: number, w: number): Pt => [Math.round((u - v) * 320) / 10, Math.round(((u + v) * 16 - 32 - w) * 10) / 10];
  const pts = (q: Pt[]) => q.map((x) => x.join(',')).join(' ');
  const fill = tex === 'plain' ? '' : tex === 'dense' ? STIPPLE_DENSE : STIPPLE;
  const face = (side: 'u' | 'v', q: Pt[], paint: string) =>
    `<g class="base ${side} ${kind}"><polygon points="${pts(q)}" fill="${paint}" stroke="${INK}" stroke-width="1.5" stroke-linejoin="round"/>${fill ? `<polygon points="${pts(q)}" fill="${fill}" stroke="none"/>` : ''}</g>`;
  let out = '';
  if (openV) out += face('v', [P(0, 1, 0), P(1, 1, 0), P(1, 1, -depth), P(0, 1, -depth)], PAPER);
  if (openU) out += face('u', [P(1, 0, 0), P(1, 1, 0), P(1, 1, -depth), P(1, 0, -depth)], SHADE);
  return out;
}
