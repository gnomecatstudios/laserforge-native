import { expect, it } from 'vitest';
import { maskRaster } from 'libopenlaser/cam';
import type { RasterSource } from 'libopenlaser/cam';
import type { Vec2 } from 'libopenlaser/geometry';

/** An opaque w × h image where each pixel's red value is its column and green its row. */
function grid(w: number, h: number): RasterSource {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set([x, y, 7, 255], (y * w + x) * 4);
  return { width: w, height: h, data };
}
const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];
const alpha = (crop: { width: number; data: Uint8ClampedArray }, x: number, y: number) =>
  crop.data[(y * crop.width + x) * 4 + 3];

it('keeps the pixels inside the region, crops to them and copies their colors unchanged', () => {
  // 10 × 10 px over 20 × 20 mm: the left half of the image.
  const crop = maskRaster(grid(10, 10), [rect(0, 0, 10, 20)], { width: 20, height: 20 })!;
  expect(crop).toMatchObject({ x: 0, y: 0, width: 5, height: 10 });
  expect([...crop.data.slice(0, 4)]).toEqual([0, 0, 7, 255]);
  expect([...crop.data.slice((9 * 5 + 4) * 4, (9 * 5 + 5) * 4)]).toEqual([4, 9, 7, 255]);
});

it('maps object space (Y-up) to bitmap rows (row 0 at the top)', () => {
  // The top 5 mm of a 10 mm tall image is bitmap rows 0–4.
  const crop = maskRaster(grid(10, 10), [rect(0, 5, 10, 10)], { width: 10, height: 10 })!;
  expect(crop).toMatchObject({ x: 0, y: 0, width: 10, height: 5 });
});

it('clears holes, keeping the ring around them', () => {
  const outer = rect(0, 0, 10, 10);
  const hole = rect(3, 3, 7, 7).reverse();
  const crop = maskRaster(grid(10, 10), [outer, hole], { width: 10, height: 10 })!;
  expect(crop).toMatchObject({ x: 0, y: 0, width: 10, height: 10 });
  expect(alpha(crop, 5, 5)).toBe(0);
  expect(alpha(crop, 1, 1)).toBe(255);
  expect(alpha(crop, 8, 5)).toBe(255);
});

it('gives edge pixels the share of their area inside', () => {
  // A vertical edge through the middle of column 2, and a diagonal across the whole image.
  const half = maskRaster(grid(4, 4), [rect(0, 0, 2.5, 4)], { width: 4, height: 4 })!;
  expect(half.width).toBe(3);
  expect(alpha(half, 2, 1)).toBe(128);
  const triangle: Vec2[] = [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 0, y: 4 },
  ];
  const diagonal = maskRaster(grid(4, 4), [triangle], { width: 4, height: 4 })!;
  // In bitmap rows the triangle is x ≤ row: pixels on the diagonal are half inside (the coverage
  // is exact across a row and sampled down it), those below it all inside, those above it outside.
  expect(alpha(diagonal, 1, 1)).toBeGreaterThan(100);
  expect(alpha(diagonal, 1, 1)).toBeLessThan(156);
  expect(alpha(diagonal, 1, 2)).toBe(255);
  expect(alpha(diagonal, 2, 1)).toBe(0);
});

it('scales existing transparency, so a transparent pixel stays transparent', () => {
  const source = grid(2, 1);
  source.data[3] = 0;
  source.data[7] = 100;
  const crop = maskRaster(source, [rect(0, 0, 2, 1)], { width: 2, height: 1 })!;
  expect([alpha(crop, 0, 0), alpha(crop, 1, 0)]).toEqual([0, 100]);
});

it('returns null when nothing is left, and ignores the part of the region outside the image', () => {
  expect(maskRaster(grid(4, 4), [rect(10, 10, 20, 20)], { width: 4, height: 4 })).toBeNull();
  expect(maskRaster(grid(4, 4), [], { width: 4, height: 4 })).toBeNull();
  const corner = maskRaster(grid(4, 4), [rect(-10, -10, 1, 1)], { width: 4, height: 4 })!;
  expect(corner).toMatchObject({ x: 0, y: 3, width: 1, height: 1 });
});
