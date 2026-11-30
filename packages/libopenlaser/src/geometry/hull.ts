import type { Vec2 } from './types';

/**
 * Convex hull of interleaved x,y pairs (`x0,y0,x1,y1,…`), counter-clockwise in Y-up space, starting
 * at the leftmost (then lowest) point. Collinear and repeated points are dropped, so a set of one
 * point gives one vertex and a straight line gives its two ends. `include` picks which pairs count
 * (by pair index); every pair counts without it.
 *
 * Built for millions of points (a raster job's moves): a first pass finds the extreme points in
 * eight directions, and only points outside that octagon go on to the sort (Akl–Toussaint).
 */
export function convexHull(coords: ArrayLike<number>, include?: (pair: number) => boolean): Vec2[] {
  const pairs = Math.floor(coords.length / 2);
  // Extremes along -x, -(x+y), -y, x-y, x, x+y, y and -(x-y): their support points, in that order,
  // run counter-clockwise around the hull.
  const best = new Float64Array(8).fill(-Infinity);
  const at = new Int32Array(8).fill(-1);
  const consider = (k: number, score: number, p: number) => {
    if (score > best[k]) {
      best[k] = score;
      at[k] = p;
    }
  };
  for (let p = 0; p < pairs; p++) {
    if (include && !include(p)) continue;
    const x = coords[2 * p];
    const y = coords[2 * p + 1];
    consider(0, -x, p);
    consider(1, -(x + y), p);
    consider(2, -y, p);
    consider(3, x - y, p);
    consider(4, x, p);
    consider(5, x + y, p);
    consider(6, y, p);
    consider(7, y - x, p);
  }
  if (at[0] < 0) return [];

  const octagon: Vec2[] = [];
  for (const p of at) {
    const v = { x: coords[2 * p], y: coords[2 * p + 1] };
    const last = octagon[octagon.length - 1];
    if (!last || last.x !== v.x || last.y !== v.y) octagon.push(v);
  }
  if (octagon.length > 1 && same(octagon[0], octagon[octagon.length - 1])) octagon.pop();

  const candidates: Vec2[] = [...octagon];
  const filter = octagon.length >= 3;
  for (let p = 0; p < pairs; p++) {
    if (include && !include(p)) continue;
    const v = { x: coords[2 * p], y: coords[2 * p + 1] };
    if (!filter || !insideOrOn(octagon, v)) candidates.push(v);
  }
  return monotoneChain(candidates);
}

/** Convex hull of points; see `convexHull`. */
export function convexHullOfPoints(points: readonly Vec2[]): Vec2[] {
  const coords = new Float64Array(points.length * 2);
  points.forEach((p, i) => {
    coords[2 * i] = p.x;
    coords[2 * i + 1] = p.y;
  });
  return convexHull(coords);
}

function same(a: Vec2, b: Vec2): boolean {
  return a.x === b.x && a.y === b.y;
}

function cross(o: Vec2, a: Vec2, b: Vec2): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

/** Inside or on a convex counter-clockwise ring: such a point is never a hull corner. */
function insideOrOn(ring: readonly Vec2[], p: Vec2): boolean {
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    if (cross(ring[j], ring[i], p) < 0) return false;
  }
  return true;
}

/** Andrew's monotone chain. Counter-clockwise, no collinear or repeated vertices. */
function monotoneChain(points: Vec2[]): Vec2[] {
  points.sort((a, b) => a.x - b.x || a.y - b.y);
  const unique: Vec2[] = [];
  for (const p of points) if (!unique.length || !same(unique[unique.length - 1], p)) unique.push(p);
  if (unique.length < 3) return unique;

  const lower: Vec2[] = [];
  for (const p of unique) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Vec2[] = [];
  for (let i = unique.length - 1; i >= 0; i--) {
    const p = unique[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}
