/**
 * Hand selection on the working image: a round brush, a lasso, and a magic wand that matches by
 * color and depth together. Depth is what makes the wand pick out a subject: a deer stands at a
 * different depth from the field behind it even where their colors are alike.
 *
 * Points are in pixels of the working image (x right, y down).
 */
import type { Vec2 } from '../geometry/types';
import type { PixelRect } from './types';

/** Calls `visit` once for every pixel within `radius` of the segment a–b. Returns the area touched. */
export function forEachInCapsule(
  width: number,
  height: number,
  a: Vec2,
  b: Vec2,
  radius: number,
  visit: (index: number) => void,
): PixelRect | null {
  const r = Math.max(0.5, radius);
  const x0 = Math.max(0, Math.floor(Math.min(a.x, b.x) - r));
  const y0 = Math.max(0, Math.floor(Math.min(a.y, b.y) - r));
  const x1 = Math.min(width, Math.ceil(Math.max(a.x, b.x) + r) + 1);
  const y1 = Math.min(height, Math.ceil(Math.max(a.y, b.y) + r) + 1);
  if (x0 >= x1 || y0 >= y1) return null;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const r2 = r * r;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const px = x + 0.5 - a.x;
      const py = y + 0.5 - a.y;
      const t = len2 > 0 ? Math.max(0, Math.min(1, (px * dx + py * dy) / len2)) : 0;
      const ex = px - t * dx;
      const ey = py - t * dy;
      if (ex * ex + ey * ey <= r2) visit(y * width + x);
    }
  }
  return { x0, y0, x1, y1 };
}

/** Union of two areas (either may be null). */
export function unionRect(a: PixelRect | null, b: PixelRect | null): PixelRect | null {
  if (!a) return b;
  if (!b) return a;
  return {
    x0: Math.min(a.x0, b.x0),
    y0: Math.min(a.y0, b.y0),
    x1: Math.max(a.x1, b.x1),
    y1: Math.max(a.y1, b.y1),
  };
}

/** 1 inside the closed polygon `points` (even-odd), sampled at pixel centers. */
export function polygonMask(width: number, height: number, points: readonly Vec2[]): Uint8Array {
  const mask = new Uint8Array(width * height);
  if (points.length < 3) return mask;
  const xs: number[] = [];
  for (let y = 0; y < height; y++) {
    const cy = y + 0.5;
    xs.length = 0;
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      const q = points[(i + 1) % points.length];
      if (p.y <= cy === q.y <= cy) continue;
      xs.push(p.x + ((cy - p.y) / (q.y - p.y)) * (q.x - p.x));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const from = Math.max(0, Math.ceil(xs[k] - 0.5));
      const to = Math.min(width - 1, Math.floor(xs[k + 1] - 0.5));
      for (let x = from; x <= to; x++) mask[y * width + x] = 1;
    }
  }
  return mask;
}

export interface WandOptions {
  /** 0..100: how different a pixel may be from the clicked spot and still be picked. */
  tolerance: number;
  /** 0..1: how much depth counts against color. 0 is a plain color wand. */
  depthWeight: number;
  /** Only the area connected to the click (otherwise every matching pixel). */
  contiguous: boolean;
}

export const DEFAULT_WAND: Readonly<WandOptions> = Object.freeze({
  tolerance: 35,
  depthWeight: 0.7,
  contiguous: true,
});

/** OKLab color differences this large count as "completely different" at full tolerance. */
const COLOR_SCALE = 0.35;
/** Depth differences this large count as "completely different" at full tolerance. */
const DEPTH_SCALE = 0.35;
/** Neighbors of the clicked pixel closer than this in color help decide what was clicked. */
const SEED_SIMILAR = 0.06;

/**
 * Magic wand: the pixels like the one at `seed` in color (`lab`, three floats per pixel, from
 * `toOklab` of each pixel) and depth, as 0/1. The clicked pixel is averaged with the neighbors like it, so
 * one noisy pixel does not decide it.
 */
export function wandSelect(
  lab: Float32Array,
  depth: Float32Array,
  opaque: Uint8Array,
  width: number,
  height: number,
  seed: Vec2,
  options: WandOptions = DEFAULT_WAND,
): Uint8Array {
  const out = new Uint8Array(width * height);
  const sx = Math.min(width - 1, Math.max(0, Math.floor(seed.x)));
  const sy = Math.min(height - 1, Math.max(0, Math.floor(seed.y)));
  if (!opaque[sy * width + sx]) return out;
  // The clicked pixel, steadied by the neighbors that look like it (not by a different texture).
  const c = sy * width + sx;
  let L = 0;
  let A = 0;
  let B = 0;
  let D = 0;
  let n = 0;
  for (let y = Math.max(0, sy - 1); y <= Math.min(height - 1, sy + 1); y++) {
    for (let x = Math.max(0, sx - 1); x <= Math.min(width - 1, sx + 1); x++) {
      const i = y * width + x;
      if (!opaque[i]) continue;
      const near = Math.hypot(
        lab[i * 3] - lab[c * 3],
        lab[i * 3 + 1] - lab[c * 3 + 1],
        lab[i * 3 + 2] - lab[c * 3 + 2],
      );
      if (near > SEED_SIMILAR) continue;
      L += lab[i * 3];
      A += lab[i * 3 + 1];
      B += lab[i * 3 + 2];
      D += depth[i];
      n++;
    }
  }
  L /= n;
  A /= n;
  B /= n;
  D /= n;
  const w = Math.max(0, Math.min(1, options.depthWeight));
  const limit = Math.max(0.005, Math.min(1, options.tolerance / 100));
  const matches = (i: number) => {
    if (!opaque[i]) return false;
    const dl = lab[i * 3] - L;
    const da = lab[i * 3 + 1] - A;
    const db = lab[i * 3 + 2] - B;
    const color = Math.sqrt(dl * dl + da * da + db * db) / COLOR_SCALE;
    const deep = Math.abs(depth[i] - D) / DEPTH_SCALE;
    return (1 - w) * color + w * deep <= limit;
  };
  if (!options.contiguous) {
    for (let i = 0; i < out.length; i++) if (matches(i)) out[i] = 1;
    return out;
  }
  const stack = [sy * width + sx];
  out[stack[0]] = 1;
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % width;
    const y = (i - x) / width;
    const next = [
      x > 0 ? i - 1 : -1,
      x < width - 1 ? i + 1 : -1,
      y > 0 ? i - width : -1,
      y < height - 1 ? i + width : -1,
    ];
    for (const j of next) {
      if (j < 0 || out[j] || !matches(j)) continue;
      out[j] = 1;
      stack.push(j);
    }
  }
  return out;
}

/** Fills holes in a selection: unselected areas that do not reach the image border. */
export function fillHoles(selection: Uint8Array, width: number, height: number): Uint8Array {
  const outside = new Uint8Array(width * height);
  const stack: number[] = [];
  const seed = (i: number) => {
    if (!selection[i] && !outside[i]) {
      outside[i] = 1;
      stack.push(i);
    }
  };
  for (let x = 0; x < width; x++) {
    seed(x);
    seed((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    seed(y * width);
    seed(y * width + width - 1);
  }
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % width;
    const y = (i - x) / width;
    if (x > 0) seed(i - 1);
    if (x < width - 1) seed(i + 1);
    if (y > 0) seed(i - width);
    if (y < height - 1) seed(i + width);
  }
  const out = new Uint8Array(width * height);
  for (let i = 0; i < out.length; i++) out[i] = outside[i] ? 0 : 1;
  return out;
}
