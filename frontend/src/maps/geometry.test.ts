import { describe, expect, it } from 'vitest';
import { drawOrder, toCell, toScreen } from './geometry';
import type { Cell } from './model';

describe('iso geometry', () => {
  it('toCell inverts toScreen (centre of the floor diamond) at several levels', () => {
    for (const z of [0, 2])
      for (let x = 0; x < 5; x++)
        for (let y = 0; y < 5; y++) {
          const { sx, sy } = toScreen(x, y, z);
          // anchor is the bottom vertex: the diamond's centre is 16px above it
          expect(toCell(sx, sy - 16, z)).toEqual({ x, y });
        }
  });
  it('origin anchor', () => {
    expect(toScreen(0, 0, 0)).toEqual({ sx: 0, sy: 32 });
    expect(toScreen(1, 0, 1)).toEqual({ sx: 32, sy: 16 });
  });
  it('drawOrder: far before near, then lower level, floor before object in the same cell', () => {
    const c = (x: number, y: number, z: number, slot: Cell['slot']): Cell => ({ x, y, z, slot, tile: 't', rot: 0 });
    const sorted = [c(1, 1, 0, 'object'), c(0, 0, 1, 'floor'), c(1, 1, 0, 'floor'), c(0, 0, 0, 'wallN'), c(1, 1, 0, 'wallW')].sort(drawOrder);
    expect(sorted.map((s) => `${s.x}${s.y}${s.z}${s.slot}`)).toEqual(['000wallN', '001floor', '110floor', '110wallW', '110object']);
  });
});

it('a raised hill behind is drawn before a tree in front on a lower level', () => {
  const c = (x: number, y: number, z: number, slot: Cell['slot']): Cell => ({ x, y, z, slot, tile: 't', rot: 0 });
  const sorted = [c(1, 1, 0, 'object'), c(0, 0, 1, 'floor')].sort(drawOrder);
  expect(sorted[0].z).toBe(1);
});
