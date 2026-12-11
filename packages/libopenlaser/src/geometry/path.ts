import { DEFAULT_TOLERANCE, flattenCubic } from './bezier';
import { apply, boundsOfPoints, IDENTITY } from './mat2d';
import type { Mat2D, PathData, Polyline, Rect, Segment, Vec2 } from './types';

const DUPLICATE_EPSILON = 1e-9;

/**
 * Flattens a path to a polyline in the transform's target space. Control points are transformed
 * before flattening (exact for affine transforms), so `tolerance` is measured in target mm.
 * Consecutive duplicate points are dropped; closed polylines do not repeat their first point.
 */
export function flattenPath(
  path: PathData,
  transform: Mat2D = IDENTITY,
  tolerance = DEFAULT_TOLERANCE,
): Polyline {
  const raw: Vec2[] = [apply(transform, path.start)];
  for (const segment of path.segments) {
    const from = raw[raw.length - 1];
    if (segment.type === 'L') {
      raw.push(apply(transform, segment.to));
    } else {
      flattenCubic(
        from,
        apply(transform, segment.c1),
        apply(transform, segment.c2),
        apply(transform, segment.to),
        tolerance,
        raw,
      );
    }
  }
  const points: Vec2[] = [];
  for (const p of raw) {
    const last = points[points.length - 1];
    if (!last || !nearlyEqual(last, p)) points.push(p);
  }
  if (path.closed && points.length > 1 && nearlyEqual(points[0], points[points.length - 1])) points.pop();
  return { points, closed: path.closed };
}

export function flattenPaths(
  paths: PathData[],
  transform: Mat2D = IDENTITY,
  tolerance = DEFAULT_TOLERANCE,
): Polyline[] {
  return paths.map((p) => flattenPath(p, transform, tolerance));
}

export function polylinesBounds(polylines: Polyline[]): Rect | null {
  return boundsOfPoints(iteratePoints(polylines));
}

/** Bounds of paths after the transform, accurate to the flattening tolerance. */
export function pathsBounds(
  paths: PathData[],
  transform: Mat2D = IDENTITY,
  tolerance = DEFAULT_TOLERANCE,
): Rect | null {
  return polylinesBounds(flattenPaths(paths, transform, tolerance));
}

/** Length including the closing segment of closed polylines. */
export function polylineLength(polyline: Polyline): number {
  const pts = polyline.points;
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  if (polyline.closed && pts.length > 2) {
    const first = pts[0];
    const last = pts[pts.length - 1];
    total += Math.hypot(first.x - last.x, first.y - last.y);
  }
  return total;
}

function* iteratePoints(polylines: Polyline[]): Generator<Vec2> {
  for (const pl of polylines) yield* pl.points;
}

function nearlyEqual(a: Vec2, b: Vec2): boolean {
  return Math.abs(a.x - b.x) <= DUPLICATE_EPSILON && Math.abs(a.y - b.y) <= DUPLICATE_EPSILON;
}

/** Whether any segment of the paths is marked `skip`. */
export function hasSkips(paths: readonly PathData[]): boolean {
  return paths.some((p) => p.segments.some((s) => s.skip));
}

/** A path's segments in order, a closed path's implicit closing line written out. */
function everySegment(path: PathData): Segment[] {
  const last = path.segments.at(-1);
  if (!path.closed || !last || (last.to.x === path.start.x && last.to.y === path.start.y))
    return path.segments;
  return [...path.segments, { type: 'L', to: path.start }];
}

/** The open stretches of a path whose segments are skipped (`skipped`) or burn (not `skipped`). */
function stretches(path: PathData, skipped: boolean): PathData[] {
  const segments = everySegment(path);
  const m = segments.length;
  const other = segments.findIndex((s) => !!s.skip !== skipped);
  if (other < 0) return m ? [path] : [];
  // A closed path is walked from just after a segment of the other kind, so no stretch wraps
  // round its seam.
  const first = path.closed ? (other + 1) % m : 0;
  const out: PathData[] = [];
  let piece: PathData | null = null;
  for (let t = 0; t < m; t++) {
    const k = (first + t) % m;
    const segment = segments[k];
    if (!!segment.skip !== skipped) {
      if (piece) out.push(piece);
      piece = null;
    } else if (piece) piece.segments.push(segment);
    else piece = { start: k ? segments[k - 1].to : path.start, segments: [segment], closed: false };
  }
  if (piece) out.push(piece);
  return out;
}

/**
 * What the laser burns of the paths: each path as it is, or, where segments are marked `skip`,
 * the open stretches between them. Returns `paths` itself when nothing is skipped.
 */
export function burnedPaths(paths: PathData[]): PathData[] {
  if (!hasSkips(paths)) return paths;
  return paths.flatMap((p) => (p.segments.some((s) => s.skip) ? stretches(p, false) : [p]));
}

/** The stretches of the paths marked `skip`, as open paths: what the laser leaves out. */
export function skippedPaths(paths: PathData[]): PathData[] {
  return paths.flatMap((p) => (p.segments.some((s) => s.skip) ? stretches(p, true) : []));
}
