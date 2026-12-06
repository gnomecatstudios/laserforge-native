import { describe, expect, it } from 'vitest';
import {
  flattenTransparency,
  guidedFilter,
  modelInputSize,
  modelTensor,
  normalizeDepth,
  packDepth,
  refineDepth,
  resizePlanes,
  sheetMaterialAt,
  traceInput,
  traceSize,
  unpackDepth,
} from 'libopenlaser/shadowbox';

function raster(
  width: number,
  height: number,
  pixel: (x: number, y: number) => [number, number, number, number],
) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(pixel(x, y), (y * width + x) * 4);
  return { width, height, data };
}

describe('model input', () => {
  it('sizes the input to multiples of 14 with the long side about 518', () => {
    expect(modelInputSize(4000, 3000)).toEqual({ width: 518, height: 392 });
    expect(modelInputSize(300, 4000)).toEqual({ width: 42, height: 518 });
    expect(modelInputSize(10, 10, 364)).toEqual({ width: 364, height: 364 });
  });

  it('normalizes each channel with ImageNet statistics, planar', () => {
    const { data, width, height } = modelTensor(
      raster(28, 28, () => [255, 0, 128, 255]),
      28,
    );
    expect([width, height]).toEqual([28, 28]);
    const plane = 28 * 28;
    expect(data[0]).toBeCloseTo((1 - 0.485) / 0.229, 4);
    expect(data[plane]).toBeCloseTo((0 - 0.456) / 0.224, 4);
    expect(data[2 * plane]).toBeCloseTo((128 / 255 - 0.406) / 0.225, 4);
  });

  it('fills transparent pixels with the average opaque color', () => {
    const rgb = flattenTransparency(raster(2, 1, (x) => (x ? [0, 0, 0, 0] : [200, 100, 50, 255])));
    expect([...rgb.slice(3)].map((v) => Math.round(v * 255))).toEqual([200, 100, 50]);
  });

  it('area-averages when shrinking and keeps constants', () => {
    const src = Float32Array.from([0, 1, 0, 1]);
    expect([...resizePlanes(src, 4, 1, 2, 1)]).toEqual([0.5, 0.5]);
    expect(
      [...resizePlanes(new Float32Array(9).fill(3), 3, 3, 7, 5)].every((v) => Math.abs(v - 3) < 1e-6),
    ).toBe(true);
  });
});

describe('depth output', () => {
  it('stretches the depth to 0..1 between robust percentiles', () => {
    const raw = Float32Array.from({ length: 1000 }, (_, i) => i);
    raw[999] = 1e6; // one wild pixel does not squash the rest
    const out = normalizeDepth(raw);
    expect(out[0]).toBe(0);
    expect(out[500]).toBeGreaterThan(0.4);
    expect(out[500]).toBeLessThan(0.6);
    expect(out[999]).toBe(1);
  });

  it('snaps a soft depth edge to the photo edge', () => {
    // The photo changes from black to white at x = 10; the depth ramps softly across x = 6..14.
    const w = 20;
    const photo = raster(w, 4, (x) => (x < 10 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
    const raw = Float32Array.from({ length: w * 4 }, (_, i) => Math.min(1, Math.max(0, ((i % w) - 6) / 8)));
    const field = refineDepth(raw, w, 4, photo);
    expect(field.depth[8]).toBeLessThan(raw[8]);
    expect(field.depth[12]).toBeGreaterThan(raw[12]);
  });

  it('guided filter leaves a constant unchanged', () => {
    const guide = Float32Array.from({ length: 100 }, (_, i) => (i % 7) / 7);
    const out = guidedFilter(guide, new Float32Array(100).fill(0.4), 10, 10, 2, 1e-3);
    for (const v of out) expect(v).toBeCloseTo(0.4, 5);
  });

  it('packs depth losslessly to 16 bits', () => {
    const field = {
      width: 3,
      height: 1,
      depth: Float32Array.from([0, 0.5, 1]),
      opaque: Uint8Array.from([1, 0, 1]),
    };
    const back = unpackDepth({ width: 3, height: 1, data: packDepth(field) });
    expect(back.depth[1]).toBeCloseTo(0.5, 4);
    expect([...back.opaque]).toEqual([1, 0, 1]);
  });
});

describe('sheet tracing input', () => {
  it('sizes traces at 10 px/mm, capped at 2400 px', () => {
    expect(traceSize(100, 50)).toEqual({ width: 1000, height: 500 });
    expect(traceSize(600, 300)).toEqual({ width: 2400, height: 1200 });
  });

  it('enlarges a mask with soft edges and keeps its inside and outside', () => {
    const mask = Uint8Array.from([0, 0, 1, 1]);
    const soft = sheetMaterialAt(mask, 4, 1, { width: 16, height: 1 });
    expect(soft[0]).toBe(0);
    expect(soft[15]).toBe(1);
    const gray = traceInput(soft, 16, 1);
    expect(gray.data[0]).toBe(0);
    expect(gray.data[15 * 4]).toBe(255);
    expect(gray.data[3]).toBe(255);
  });
});
