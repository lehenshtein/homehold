import { describe, expect, it } from 'vitest';
import { clampMm, fitToPage, pageSize } from './pdf';

describe('pdf layout', () => {
  it('fits a wide map on a portrait page, width-bound and centred', () => {
    const f = fitToPage(1000, 500, 210, 297);
    expect(f.scale).toBeCloseTo(190 / 1000);
    expect(f.x).toBeCloseTo(10);
    expect(f.y).toBeCloseTo((297 - 500 * f.scale) / 2);
  });
  it('fits a tall map height-bound', () => {
    const f = fitToPage(100, 1000, 210, 297);
    expect(f.scale).toBeCloseTo(277 / 1000);
    expect(f.y).toBeCloseTo(10);
    expect(f.x).toBeCloseTo((210 - 100 * f.scale) / 2);
  });
  it('clamps custom sizes', () => {
    expect(clampMm(0, 210)).toBe(10);
    expect(clampMm(5000, 210)).toBe(2000);
    expect(clampMm(Number.NaN, 210)).toBe(210);
    expect(clampMm(123.4, 210)).toBe(123.4);
  });
  it('page sizes', () => {
    expect(pageSize({ format: 'a4p', grid: false })).toEqual({ w: 210, h: 297 });
    expect(pageSize({ format: 'a4l', grid: false })).toEqual({ w: 297, h: 210 });
    expect(pageSize({ format: 'custom', wMm: 0, hMm: 9999, grid: false })).toEqual({ w: 10, h: 2000 });
    expect(pageSize({ format: 'custom', grid: false })).toEqual({ w: 210, h: 297 });
  });
});
