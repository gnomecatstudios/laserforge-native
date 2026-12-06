import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DEPTH_SETTINGS,
  DEPTH_PRESETS,
  depthGrid,
  depthMap,
  depthMapRgba,
  depthPreset,
  edgeDistance,
  edgeOffset,
  gaussianBlur,
  normalizeDepthSettings,
  profileHeight,
  shadeRelief,
  type DepthMap,
  type DepthSettings,
} from 'libopenlaser/cam/raster/depth';
import { graySource, makeSource } from './helpers';

/** 10 px per mm: a 100 px image placed 10 mm wide. */
const size = (w: number, h: number) => ({ widthMm: w / 10, heightMm: h / 10 });
const at = (map: DepthMap, x: number, y: number) => map.levels[y * map.width + x];
const settings = (change: Partial<DepthSettings>): DepthSettings => ({
  ...DEFAULT_DEPTH_SETTINGS,
  smoothing: 0,
  ...change,
});

/** A black square of `side` px centered on a white `n × n` image. */
function square(n: number, side: number) {
  const lo = (n - side) / 2;
  return graySource(n, n, (x, y) => (x >= lo && x < lo + side && y >= lo && y < lo + side ? 0 : 255));
}

describe('depthGrid', () => {
  it('works at the source resolution when it is fine enough', () => {
    expect(depthGrid({ width: 200, height: 100 }, { widthMm: 20, heightMm: 10 })).toEqual({
      width: 200,
      height: 100,
      pxPerMm: 10,
    });
  });

  it('never goes finer than 20 px per mm', () => {
    const grid = depthGrid({ width: 4000, height: 2000 }, { widthMm: 20, heightMm: 10 });
    expect(grid).toEqual({ width: 400, height: 200, pxPerMm: 20 });
  });

  it('shrinks to the pixel budget, keeping the aspect', () => {
    const grid = depthGrid(
      { width: 4000, height: 3000 },
      { widthMm: 400, heightMm: 300, maxPixels: 120_000 },
    );
    expect(grid.width * grid.height).toBeLessThanOrEqual(120_000);
    expect(grid.width / grid.height).toBeCloseTo(4 / 3, 2);
    expect(grid.pxPerMm).toBeCloseTo(grid.width / 400, 5);
  });

  it('falls back to 10 px per mm when the placed size is unknown', () => {
    expect(depthGrid({ width: 50, height: 40 }, { widthMm: 0, heightMm: Number.NaN }).pxPerMm).toBe(10);
  });
});

describe('edgeDistance', () => {
  it('measures hard-edged art to half a pixel past its last pixels, beyond the image edge too', () => {
    let seed = 7;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let round = 0; round < 20; round++) {
      const w = 3 + Math.floor(random() * 14);
      const h = 3 + Math.floor(random() * 14);
      const coverage = new Float32Array(w * h).map(() => (random() < 0.75 ? 1 : 0));
      const inside = (x: number, y: number) =>
        x >= 0 && y >= 0 && x < w && y < h && coverage[y * w + x] === 1;
      const boundary: Array<[number, number]> = [];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const closed = inside(x - 1, y) && inside(x + 1, y) && inside(x, y - 1) && inside(x, y + 1);
          if (inside(x, y) && !closed) boundary.push([x, y]);
        }
      }
      const got = edgeDistance(coverage, w, h);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const want = inside(x, y)
            ? Math.min(...boundary.map(([bx, by]) => Math.hypot(bx - x, by - y))) + 0.5
            : 0;
          expect(got[y * w + x]).toBeCloseTo(want, 4);
        }
      }
    }
  });

  it('places anti-aliased edges within a pixel', () => {
    // A disc of radius 30.3 px, anti-aliased by 8 × 8 supersampling and stored in 8 bits.
    const n = 80;
    const [cx, cy, radius] = [40.3, 39.6, 30.3];
    const coverage = new Float32Array(n * n);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        let hits = 0;
        for (let sy = 0; sy < 8; sy++) {
          for (let sx = 0; sx < 8; sx++) {
            if (Math.hypot(x + (sx + 0.5) / 8 - cx, y + (sy + 0.5) / 8 - cy) < radius) hits++;
          }
        }
        coverage[y * n + x] = Math.round((hits / 64) * 255) / 255;
      }
    }
    const got = edgeDistance(coverage, n, n);
    let total = 0;
    let worst = 0;
    let count = 0;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const truth = radius - Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        if (coverage[y * n + x] < 0.5 || truth > 10) continue;
        const error = Math.abs(got[y * n + x] - truth);
        total += error;
        worst = Math.max(worst, error);
        count++;
      }
    }
    expect(total / count).toBeLessThan(0.12);
    expect(worst).toBeLessThan(0.5);
  });

  it('is 0 outside the art and when there is no art', () => {
    expect([...edgeDistance(new Float32Array(9), 3, 3)]).toEqual(new Array(9).fill(0));
  });
});

describe('edgeOffset', () => {
  it('reads coverage straight across an edge along an axis', () => {
    expect(edgeOffset(1, 0, 0.5)).toBeCloseTo(0, 9);
    expect(edgeOffset(0, -1, 0.8)).toBeCloseTo(-0.3, 9);
    expect(edgeOffset(1, 0, 0.1)).toBeCloseTo(0.4, 9);
  });

  it('reaches the corners across a diagonal edge', () => {
    expect(edgeOffset(1, 1, 0.5)).toBeCloseTo(0, 9);
    expect(edgeOffset(1, 1, 1)).toBeCloseTo(-Math.SQRT1_2, 9);
    expect(edgeOffset(-2, 2, 0)).toBeCloseTo(Math.SQRT1_2, 9);
    // Half a pixel's diagonal in from the corner: an eighth of the pixel covered.
    expect(edgeOffset(1, 1, 0.125)).toBeCloseTo(Math.SQRT1_2 / 2, 9);
  });
});

describe('gaussianBlur', () => {
  it('leaves a flat image flat and returns a copy under half a pixel', () => {
    const flat = new Float32Array(64).fill(0.4);
    expect([...gaussianBlur(flat, 8, 8, 3)].every((v) => Math.abs(v - 0.4) < 1e-6)).toBe(true);
    const tiny = gaussianBlur(flat, 8, 8, 0.2);
    expect(tiny).not.toBe(flat);
    expect([...tiny]).toEqual([...flat]);
  });

  it('spreads a point evenly and keeps its total', () => {
    const n = 41;
    const point = new Float32Array(n * n);
    point[20 * n + 20] = 1;
    const out = gaussianBlur(point, n, n, 3);
    expect(out.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 4);
    expect(out[20 * n + 17]).toBeCloseTo(out[20 * n + 23], 6);
    expect(out[17 * n + 20]).toBeCloseTo(out[23 * n + 20], 6);
    expect(out[20 * n + 20]).toBeGreaterThan(out[20 * n + 23]);
  });
});

describe('profileHeight', () => {
  it('runs from the edge (0) to full height (1)', () => {
    for (const p of ['round', 'chamfer', 'cove'] as const) {
      expect(profileHeight(p, 0)).toBe(0);
      expect(profileHeight(p, 1)).toBe(1);
    }
  });

  it('rounds above the straight chamfer and coves below it', () => {
    expect(profileHeight('round', 0.3)).toBeGreaterThan(profileHeight('chamfer', 0.3));
    expect(profileHeight('cove', 0.3)).toBeLessThan(profileHeight('chamfer', 0.3));
    expect(profileHeight('chamfer', 0.3)).toBeCloseTo(0.3, 9);
  });
});

describe('depthMap from photo tones', () => {
  // Black on the left to white on the right.
  const ramp = graySource(100, 20, (x) => (x * 255) / 99);

  it('raises light tones and sinks dark ones by default, using the full depth', () => {
    const map = depthMap(ramp, settings({ detail: 100 }), size(100, 20));
    expect(map.width).toBe(100);
    expect(map.alpha).toBeNull();
    expect(at(map, 0, 10)).toBe(0);
    expect(at(map, 99, 10)).toBe(255);
    for (let x = 1; x < 100; x++) expect(at(map, x, 10)).toBeGreaterThanOrEqual(at(map, x - 1, 10));
  });

  it('raises dark tones instead, or carves, when asked', () => {
    const dark = depthMap(ramp, settings({ detail: 100, subject: 'dark' }), size(100, 20));
    expect(at(dark, 0, 10)).toBe(255);
    expect(at(dark, 99, 10)).toBe(0);
    const carved = depthMap(ramp, settings({ detail: 100, carve: true }), size(100, 20));
    expect(at(carved, 0, 10)).toBe(255);
    expect(at(carved, 99, 10)).toBe(0);
  });

  it('stretches a dull photo to the full depth', () => {
    const dull = graySource(100, 20, (x) => 100 + (x * 50) / 99);
    const map = depthMap(dull, settings({ detail: 100 }), size(100, 20));
    expect(at(map, 0, 10)).toBe(0);
    expect(at(map, 99, 10)).toBe(255);
  });

  it('keeps fine detail at full Detail and blurs it into the broad form at none', () => {
    // A thin dark line across a light field.
    const line = graySource(200, 200, (x) => (x >= 99 && x < 101 ? 0 : 230));
    const sharp = depthMap(line, settings({ detail: 100 }), size(200, 200));
    const soft = depthMap(line, settings({ detail: 0 }), size(200, 200));
    expect(at(sharp, 100, 100)).toBe(0);
    expect(at(soft, 100, 100)).toBeGreaterThan(150);
  });

  it('treats transparent pixels as untouched paper and keeps them transparent', () => {
    const cutout = makeSource(40, 40, (x) => (x < 20 ? [60, 60, 60, 255] : [0, 0, 0, 0]));
    const map = depthMap(cutout, settings({ detail: 100 }), size(40, 40));
    expect(map.alpha).not.toBeNull();
    expect(at(map, 30, 20)).toBe(255);
    expect(map.alpha![20 * 40 + 30]).toBe(0);
    // The subject burns, opaque.
    expect(at(map, 5, 20)).toBeLessThan(255);
    expect(map.alpha![20 * 40 + 5]).toBe(255);
  });

  it('burns a cut-out photo only inside its shape, however far blur and smoothing spread', () => {
    // A dark disc on transparency, as a photo clipped to a circle.
    const disc = makeSource(80, 80, (x, y) =>
      Math.hypot(x - 39.5, y - 39.5) < 25 ? [40, 40, 40, 255] : [0, 0, 0, 0],
    );
    for (const change of [{ detail: 0 }, { smoothing: 2 }, { carve: true }, { subject: 'dark' as const }]) {
      const map = depthMap(disc, settings(change), size(80, 80));
      for (let y = 0; y < 80; y++) {
        for (let x = 0; x < 80; x++) {
          if (Math.hypot(x - 39.5, y - 39.5) > 26) expect(map.alpha![y * 80 + x]).toBe(0);
        }
      }
      expect(map.alpha![40 * 80 + 40]).toBe(255);
    }
  });
});

describe('depthMap from the shape', () => {
  it('rises from the edge of dark art along a chamfer, the background sunk to the floor', () => {
    // 60 px square, a 2 mm (20 px) slope: full height from 20 px in.
    const map = depthMap(
      square(100, 60),
      settings({ method: 'shape', subject: 'dark', profile: 'chamfer', bevel: 2 }),
      size(100, 100),
    );
    expect(at(map, 5, 50)).toBe(0);
    expect(at(map, 50, 50)).toBe(255);
    // 10 px in from the left edge at x = 20: halfway up.
    expect(at(map, 29, 50)).toBeGreaterThan(110);
    expect(at(map, 29, 50)).toBeLessThan(140);
    expect(at(map, 25, 50)).toBeLessThan(at(map, 29, 50));
  });

  it('carves the art in when carved, leaving the background at the surface', () => {
    const map = depthMap(
      square(100, 60),
      settings({ method: 'shape', subject: 'dark', carve: true, profile: 'chamfer', bevel: 2 }),
      size(100, 100),
    );
    expect(at(map, 5, 50)).toBe(255);
    expect(at(map, 50, 50)).toBe(0);
  });

  it('domes a whole shape when the slope is wider than the shape', () => {
    const map = depthMap(
      square(100, 60),
      settings({ method: 'shape', subject: 'dark', profile: 'round', bevel: 50 }),
      size(100, 100),
    );
    const center = at(map, 50, 50);
    expect(center).toBeLessThan(255);
    expect(at(map, 40, 50)).toBeLessThan(center);
    expect(at(map, 30, 50)).toBeLessThan(at(map, 40, 50));
  });

  it('takes light art on dark with the threshold on the other side', () => {
    const inverted = graySource(100, 100, (x, y) => (x >= 20 && x < 80 && y >= 20 && y < 80 ? 255 : 0));
    const map = depthMap(
      inverted,
      settings({ method: 'shape', subject: 'light', profile: 'chamfer', bevel: 1 }),
      size(100, 100),
    );
    expect(at(map, 5, 50)).toBe(0);
    expect(at(map, 50, 50)).toBe(255);
  });

  it('uses the opaque part of an image with transparency as the subject, whatever its tones', () => {
    const logo = makeSource(100, 100, (x, y) =>
      x >= 20 && x < 80 && y >= 20 && y < 80 ? [250, 250, 250, 255] : [0, 0, 0, 0],
    );
    const map = depthMap(logo, settings({ method: 'shape', profile: 'chamfer', bevel: 1 }), size(100, 100));
    expect(at(map, 50, 50)).toBe(255);
    // Sunk to the floor, the background burns: it is opaque now.
    expect(at(map, 5, 50)).toBe(0);
    expect(map.alpha![50 * 100 + 5]).toBe(255);
  });

  it('lays the photo’s texture over the shape only', () => {
    const textured = graySource(100, 100, (x, y) =>
      x >= 20 && x < 80 && y >= 20 && y < 80 ? ((x + y) % 4 < 2 ? 0 : 90) : 255,
    );
    const plain = { method: 'shape', subject: 'dark', profile: 'chamfer', bevel: 0.5 } as const;
    const flat = depthMap(textured, settings(plain), size(100, 100));
    const rough = depthMap(textured, settings({ ...plain, texture: 100 }), size(100, 100));
    const spread = (m: DepthMap) => {
      let lo = 255;
      let hi = 0;
      for (let x = 40; x < 60; x++) {
        lo = Math.min(lo, at(m, x, 50));
        hi = Math.max(hi, at(m, x, 50));
      }
      return hi - lo;
    };
    expect(spread(flat)).toBe(0);
    expect(spread(rough)).toBeGreaterThan(20);
    expect(at(rough, 5, 5)).toBe(0);
  });
});

describe('depthMap finishing', () => {
  const ramp = graySource(256, 4, (x) => x);

  it('cuts the relief into flat steps', () => {
    const map = depthMap(ramp, settings({ detail: 100, steps: 5 }), size(256, 4));
    expect(new Set(map.levels)).toEqual(new Set([0, 64, 128, 191, 255]));
  });

  it('lifts the middle heights with a curve above 1', () => {
    const plain = depthMap(ramp, settings({ detail: 100 }), size(256, 4));
    const lifted = depthMap(ramp, settings({ detail: 100, gamma: 2 }), size(256, 4));
    expect(at(lifted, 128, 1)).toBeGreaterThan(at(plain, 128, 1) + 40);
    expect(at(lifted, 0, 1)).toBe(0);
    expect(at(lifted, 255, 1)).toBe(255);
  });

  it('smooths hard edges into slopes', () => {
    const step = graySource(100, 10, (x) => (x < 50 ? 0 : 255));
    const hard = depthMap(step, settings({ detail: 100 }), size(100, 10));
    const smooth = depthMap(step, settings({ detail: 100, smoothing: 0.5 }), size(100, 10));
    const steepest = (m: DepthMap) =>
      Math.max(...Array.from({ length: 99 }, (_, x) => Math.abs(at(m, x + 1, 5) - at(m, x, 5))));
    expect(steepest(hard)).toBe(255);
    expect(steepest(smooth)).toBeLessThan(80);
  });
});

describe('settings and presets', () => {
  it('brings every value back in range', () => {
    const fixed = normalizeDepthSettings({
      method: 'nope' as never,
      detail: 500,
      bevel: -3,
      threshold: Number.NaN,
      smoothing: Infinity,
      gamma: 0,
      steps: 3.6,
      profile: 'square' as never,
    });
    expect(fixed).toMatchObject({
      method: 'photo',
      detail: 100,
      bevel: 0,
      threshold: DEFAULT_DEPTH_SETTINGS.threshold,
      smoothing: DEFAULT_DEPTH_SETTINGS.smoothing,
      gamma: 0.1,
      steps: 4,
      profile: 'round',
    });
  });

  it('has presets that are already in range', () => {
    for (const preset of DEPTH_PRESETS)
      expect(normalizeDepthSettings(preset.settings)).toEqual(preset.settings);
    expect(depthPreset('chisel').settings).toMatchObject({
      method: 'shape',
      carve: true,
      profile: 'chamfer',
    });
    expect(() => depthPreset('nope' as never)).toThrow();
  });
});

describe('depthMapRgba', () => {
  it('writes gray heights with the map’s transparency', () => {
    const rgba = depthMapRgba({
      width: 2,
      height: 1,
      levels: Uint8ClampedArray.from([40, 255]),
      alpha: Uint8ClampedArray.from([255, 0]),
      pxPerMm: 10,
    });
    expect([...rgba]).toEqual([40, 40, 40, 255, 255, 255, 255, 0]);
  });
});

describe('shadeRelief', () => {
  const map = (levels: (x: number) => number, width = 40): DepthMap => ({
    width,
    height: 3,
    levels: Uint8ClampedArray.from({ length: width * 3 }, (_, i) => levels(i % width)),
    alpha: null,
    pxPerMm: 10,
  });
  const red = (rgba: Uint8ClampedArray, x: number, width = 40) => rgba[(width + x) * 4];

  it('shows flat ground evenly, darker where it is burned deeper', () => {
    const surface = shadeRelief(map(() => 255));
    const floor = shadeRelief(map(() => 0));
    expect(red(surface, 5)).toBe(red(surface, 30));
    expect(red(floor, 5)).toBeLessThan(red(surface, 5));
    expect(surface[3]).toBe(255);
  });

  it('lights slopes that face the top-left light and shades those that turn away', () => {
    const facing = shadeRelief(map((x) => (x * 255) / 39));
    const away = shadeRelief(map((x) => 255 - (x * 255) / 39));
    const flat = shadeRelief(map(() => 128));
    expect(red(facing, 20)).toBeGreaterThan(red(flat, 20));
    expect(red(away, 20)).toBeLessThan(red(flat, 20));
  });

  it('shades a gentle slope evenly from its unrounded heights, with no 8-bit bands', () => {
    // A slope that climbs 40 levels over 400 px: rounded, it is flat steps with sharp risers.
    const width = 400;
    const gentle = (x: number) => 0.2 + (0.16 * x) / (width - 1);
    const rounded = map((x) => Math.round(gentle(x) * 255), width);
    const banded = shadeRelief(rounded);
    const smooth = shadeRelief({
      ...rounded,
      heights: Float32Array.from({ length: width * 3 }, (_, i) => gentle(i % width)),
    });
    // Banding shows as jumps between neighbours; the char deepening along the slope does not.
    const jump = (rgba: Uint8ClampedArray) =>
      Math.max(
        ...Array.from({ length: 380 }, (_, k) =>
          Math.abs(red(rgba, k + 11, width) - red(rgba, k + 10, width)),
        ),
      );
    expect(jump(banded)).toBeGreaterThanOrEqual(3);
    expect(jump(smooth)).toBeLessThanOrEqual(1);
  });

  it('keeps unrounded heights on the map it builds', () => {
    const made = depthMap(
      graySource(64, 4, (x) => x * 4),
      settings({ detail: 100 }),
      size(64, 4),
    );
    expect(made.heights).toHaveLength(made.levels.length);
    made.levels.forEach((level, i) =>
      expect(Math.abs(made.heights![i] * 255 - level)).toBeLessThanOrEqual(0.5),
    );
  });
});

describe('depth limit', () => {
  it('raises the floor so the deepest point is the chosen share of full depth', () => {
    const source = square(40, 20);
    const full = depthMap(source, settings({ detail: 100 }), size(40, 40));
    const half = depthMap(source, settings({ detail: 100, maxDepth: 50 }), size(40, 40));
    expect(Math.min(...full.levels)).toBe(0);
    // The deepest gray is half way: half the layer's power, about half the depth.
    expect(Math.min(...half.levels)).toBeGreaterThanOrEqual(127);
    expect(Math.min(...half.levels)).toBeLessThanOrEqual(128);
    // The surface stays at the surface.
    expect(Math.max(...half.levels)).toBe(255);
  });

  it('is kept in range and defaults to no limit', () => {
    expect(normalizeDepthSettings({}).maxDepth).toBe(100);
    expect(normalizeDepthSettings({ maxDepth: 0 }).maxDepth).toBe(1);
    expect(normalizeDepthSettings({ maxDepth: 500 }).maxDepth).toBe(100);
  });
});
