import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { convexHull, convexHullOfPoints } from 'libopenlaser/geometry/hull';
import type { Vec2 } from 'libopenlaser/geometry/types';

const flat = (points: Vec2[]) => points.flatMap((p) => [p.x, p.y]);

/** Plain gift wrapping, for comparison: counter-clockwise, no collinear points. */
function referenceHull(points: Vec2[]): Vec2[] {
  const unique = points.filter((p, i) => points.findIndex((q) => q.x === p.x && q.y === p.y) === i);
  if (unique.length < 3) return [...unique].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: Vec2, a: Vec2, b: Vec2) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const d2 = (a: Vec2, b: Vec2) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
  const start = [...unique].sort((a, b) => a.x - b.x || a.y - b.y)[0];
  const hull: Vec2[] = [];
  let current = start;
  do {
    hull.push(current);
    let next = unique[0] === current ? unique[1] : unique[0];
    for (const p of unique) {
      if (p === current) continue;
      const c = cross(current, next, p);
      if (c < 0 || (c === 0 && d2(current, p) > d2(current, next))) next = p;
    }
    current = next;
  } while (current !== start && hull.length <= unique.length);
  return hull;
}

describe('convexHull', () => {
  it('wraps a square and drops the points inside and on its edges', () => {
    const points = [
      { x: 10, y: 10 },
      { x: 0, y: 0 },
      { x: 5, y: 0 },
      { x: 10, y: 0 },
      { x: 0, y: 10 },
      { x: 3, y: 4 },
      { x: 0, y: 5 },
    ];
    expect(convexHullOfPoints(points)).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ]);
  });

  it('follows a round shape instead of its bounding box', () => {
    const circle = Array.from({ length: 64 }, (_, i) => ({
      x: 50 + 20 * Math.cos((i / 64) * 2 * Math.PI),
      y: 50 + 20 * Math.sin((i / 64) * 2 * Math.PI),
    }));
    const hull = convexHullOfPoints([...circle, { x: 50, y: 50 }]);
    expect(hull).toHaveLength(64);
    for (const p of hull) expect(Math.hypot(p.x - 50, p.y - 50)).toBeCloseTo(20, 6);
  });

  it('handles empty, single-point and straight-line sets', () => {
    expect(convexHull([])).toEqual([]);
    expect(convexHull([4, 5, 4, 5])).toEqual([{ x: 4, y: 5 }]);
    expect(convexHull([0, 0, 2, 2, 1, 1, 3, 3])).toEqual([
      { x: 0, y: 0 },
      { x: 3, y: 3 },
    ]);
  });

  it('counts only the pairs `include` keeps', () => {
    const coords = [0, 0, 100, 100, 10, 0, 10, 10, 0, 10];
    const hull = convexHull(coords, (pair) => pair !== 1);
    expect(hull).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ]);
    expect(convexHull(coords, () => false)).toEqual([]);
  });

  it('reads typed arrays, as move lists store them', () => {
    const coords = new Float32Array([0, 0, 8, 0, 8, 0, 8, 6, 8, 6, 0, 0]);
    expect(convexHull(coords)).toEqual([
      { x: 0, y: 0 },
      { x: 8, y: 0 },
      { x: 8, y: 6 },
    ]);
  });

  it('matches gift wrapping on random point sets', () => {
    const point = fc.record({
      x: fc.integer({ min: -50, max: 50 }),
      y: fc.integer({ min: -50, max: 50 }),
    });
    fc.assert(
      fc.property(fc.array(point, { minLength: 1, maxLength: 80 }), (points) => {
        expect(convexHull(flat(points))).toEqual(referenceHull(points));
      }),
      { numRuns: 300 },
    );
  });

  it('stays fast on a raster-sized job', () => {
    const coords = new Float32Array(4_000_000);
    for (let i = 0; i < coords.length; i += 2) {
      coords[i] = (i * 7919) % 2000;
      coords[i + 1] = (i * 104729) % 1500;
    }
    const start = performance.now();
    const hull = convexHull(coords);
    expect(performance.now() - start).toBeLessThan(1500);
    expect(hull.length).toBeGreaterThanOrEqual(3);
  });
});
