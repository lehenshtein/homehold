// PDF export: the map's SVG (colours inlined) drawn as vectors into a
// jsPDF page. Both libraries are loaded only when exporting.
import type { MapData } from './model';
import { renderMapSvg } from './render';

export interface PageOpts {
  format: 'a4p' | 'a4l' | 'custom';
  wMm?: number;
  hMm?: number;
  grid: boolean;
}

const MARGIN = 10;

export function clampMm(v: number, fallback: number): number {
  if (!Number.isFinite(v)) return fallback;
  return Math.max(10, Math.min(2000, v));
}

export function pageSize(o: PageOpts): { w: number; h: number } {
  if (o.format === 'a4p') return { w: 210, h: 297 };
  if (o.format === 'a4l') return { w: 297, h: 210 };
  return { w: clampMm(o.wMm ?? Number.NaN, 210), h: clampMm(o.hMm ?? Number.NaN, 297) };
}

/** scale (mm per SVG unit) and offset that fit content inside the page margins, centred */
export function fitToPage(contentW: number, contentH: number, pageW: number, pageH: number, margin = MARGIN): { scale: number; x: number; y: number } {
  const m = Math.min(margin, pageW / 4, pageH / 4);
  const scale = Math.min((pageW - 2 * m) / contentW, (pageH - 2 * m) / contentH);
  return { scale, x: (pageW - contentW * scale) / 2, y: (pageH - contentH * scale) / 2 };
}

export function fileName(name: string): string {
  return `${name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'map'}.pdf`;
}

export async function exportPdf(map: MapData, name: string, o: PageOpts): Promise<void> {
  const [{ jsPDF }, { svg2pdf }] = await Promise.all([import('jspdf'), import('svg2pdf.js')]);
  const { w, h } = pageSize(o);
  const markup = renderMapSvg(map, { grid: o.grid, level: null, forExport: true });
  const holder = document.createElement('div');
  holder.style.cssText = 'position:fixed;left:-99999px;top:0;';
  holder.innerHTML = markup;
  document.body.appendChild(holder);
  try {
    const svg = holder.querySelector('svg')!;
    const [, , vw, vh] = svg.getAttribute('viewBox')!.split(' ').map(Number);
    const fit = fitToPage(vw, vh, w, h);
    const doc = new jsPDF({ unit: 'mm', format: [w, h], orientation: w > h ? 'landscape' : 'portrait' });
    // page background in the map's paper colour
    doc.setFillColor(map.colors.paper);
    doc.rect(0, 0, w, h, 'F');
    await svg2pdf(svg, doc, { x: fit.x, y: fit.y, width: vw * fit.scale, height: vh * fit.scale });
    doc.setProperties({ title: name, creator: 'Homehold Iso Maps' });
    doc.save(fileName(name));
  } finally {
    holder.remove();
  }
}
