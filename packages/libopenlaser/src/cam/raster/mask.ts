/**
 * Boolean operations on an image keep its pixels (nothing is traced): what falls outside the
 * result region turns transparent, which CAM never burns, and the image is cropped to what is left.
 */
import type { Vec2 } from '../../geometry/types';
import type { RasterSource } from '../types';
import type { RasterCrop } from './color-key';

/** Samples per pixel row. Coverage along a row is exact, so edges in every direction stay smooth. */
const SUBROWS = 4;

interface Edge {
  y0: number;
  y1: number;
  x0: number;
  /** dx/dy */
  slope: number;
}

/**
 * Keeps the part of `source` inside `rings` and clears the rest. `rings` are in the image's object
 * space: millimetres, Y-up, spanning (0,0)–`size`, with bitmap row 0 at the top edge (y = height).
 * They are filled even-odd, which suits the non-overlapping rings polygon clipping returns. Edge
 * pixels keep the share of their area inside. Null when nothing is left.
 */
export function maskRaster(
  source: RasterSource,
  rings: readonly Vec2[][],
  size: { width: number; height: number },
): RasterCrop | null {
  const { width: w, height: h } = source;
  if (!(w > 0 && h > 0 && size.width > 0 && size.height > 0)) return null;
  const sx = w / size.width;
  const sy = h / size.height;

  const edges: Edge[] = [];
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      const ax = a.x * sx,
        ay = (size.height - a.y) * sy;
      const bx = b.x * sx,
        by = (size.height - b.y) * sy;
      if (ay === by || !Number.isFinite(ax + ay + bx + by)) continue;
      const [top, bottom] =
        ay < by
          ? [
              { x: ax, y: ay },
              { x: bx, y: by },
            ]
          : [
              { x: bx, y: by },
              { x: ax, y: ay },
            ];
      edges.push({ y0: top.y, y1: bottom.y, x0: top.x, slope: (bottom.x - top.x) / (bottom.y - top.y) });
    }
  }
  if (!edges.length) return null;
  edges.sort((p, q) => p.y0 - q.y0);

  const coverage = new Float32Array(w * h);
  const weight = 1 / SUBROWS;
  const firstRow = Math.max(0, Math.floor(edges[0].y0));
  const lastRow = Math.min(h, Math.ceil(edges.reduce((m, e) => Math.max(m, e.y1), 0)));
  let next = 0;
  let active: Edge[] = [];
  const crossings: number[] = [];
  for (let row = firstRow; row < lastRow; row++) {
    const offset = row * w;
    for (let k = 0; k < SUBROWS; k++) {
      const y = row + (k + 0.5) * weight;
      while (next < edges.length && edges[next].y0 <= y) active.push(edges[next++]);
      active = active.filter((e) => e.y1 > y);
      crossings.length = 0;
      for (const e of active) crossings.push(e.x0 + (y - e.y0) * e.slope);
      crossings.sort((p, q) => p - q);
      for (let i = 0; i + 1 < crossings.length; i += 2) {
        addSpan(coverage, offset, w, crossings[i], crossings[i + 1], weight);
      }
    }
  }

  // Crop to the pixels the region touches.
  let minX = w,
    minY = h,
    maxX = -1,
    maxY = -1;
  for (let y = firstRow; y < lastRow; y++) {
    for (let x = 0; x < w; x++) {
      if (coverage[y * w + x] <= 1 / 512) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return null;

  const cw = maxX - minX + 1;
  const ch = maxY - minY + 1;
  const data = new Uint8ClampedArray(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const from = (minY + y) * w + minX + x;
      const to = (y * cw + x) * 4;
      const keep = Math.min(1, coverage[from]);
      data[to] = source.data[from * 4];
      data[to + 1] = source.data[from * 4 + 1];
      data[to + 2] = source.data[from * 4 + 2];
      data[to + 3] =
        keep >= 1 - 1 / 512 ? source.data[from * 4 + 3] : Math.round(source.data[from * 4 + 3] * keep);
    }
  }
  return { x: minX, y: minY, width: cw, height: ch, data };
}

/** Adds `weight` × the covered length of [xa, xb) to each pixel of one row. */
function addSpan(coverage: Float32Array, offset: number, w: number, xa: number, xb: number, weight: number) {
  const a = Math.max(0, xa);
  const b = Math.min(w, xb);
  if (!(b > a)) return;
  const ia = Math.floor(a);
  const ib = Math.floor(b);
  if (ia === ib) {
    coverage[offset + ia] += (b - a) * weight;
    return;
  }
  coverage[offset + ia] += (ia + 1 - a) * weight;
  for (let i = ia + 1; i < ib; i++) coverage[offset + i] += weight;
  if (ib < w) coverage[offset + ib] += (b - ib) * weight;
}
