import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { simplifyPath, type Mat2D, type PathData, type Segment, type Vec2 } from 'libopenlaser/geometry';
import {
  anchorCount,
  insertNode,
  pathNodes,
  simplifyNodes,
  type NodeRef,
} from '../../../src/app/canvas/node-edit';

const node = (path: number, index: number): NodeRef => ({ path, index });
const line = (x: number, y: number): Segment => ({ type: 'L', to: { x, y } });
const anchorsOf = (p: PathData): Vec2[] =>
  pathNodes([p])
    .filter((n) => !n.control)
    .map((n) => n.point);
const key = (p: Vec2) => `${p.x},${p.y}`;

/** A 20 mm square whose top edge was traced roughly: nine wobbling nodes between its corners. */
const wobbly: PathData = {
  start: { x: 0, y: 0 },
  closed: true,
  segments: [
    line(20, 0),
    line(20, 20),
    ...[18, 16, 14, 12, 10, 8, 6, 4, 2].map((x, i) => line(x, 20 + (i % 2 ? 0.1 : -0.1))),
    line(0, 20),
  ],
};
/** Anchors 3 to 11 are the wobble (`NodeRef.index` 2 to 10). */
const wobble = Array.from({ length: 9 }, (_, i) => node(0, i + 2));

describe('simplifying picked nodes', () => {
  it('smooths only the picked stretch of an outline and leaves its corners and seam', () => {
    const [next] = simplifyNodes([wobbly], wobble, 0.5);
    expect(next.start).toEqual(wobbly.start);
    expect(next.closed).toBe(true);
    expect(anchorsOf(next)).toEqual([
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 20 },
      { x: 0, y: 20 },
    ]);
    // The closing line back to the start stays implicit.
    expect(next.segments).toHaveLength(3);
  });

  it('leaves nodes that are not picked, however straight the line through them', () => {
    // Pick only half the wobble: the other half stays exactly as it was.
    const [next] = simplifyNodes([wobbly], wobble.slice(0, 4), 0.5);
    const kept = anchorsOf(next).map(key);
    for (const n of wobble.slice(4)) expect(kept).toContain(key(wobbly.segments[n.index].to));
    for (const n of wobble.slice(0, 4)) expect(kept).not.toContain(key(wobbly.segments[n.index].to));
    // A collinear node that is not picked stays too.
    const straight: PathData = {
      start: { x: 0, y: 0 },
      closed: false,
      segments: [line(1, 0), line(2, 0), line(3, 0)],
    };
    expect(simplifyNodes([straight], [node(0, 0)], 0.1)[0].segments).toEqual([line(2, 0), line(3, 0)]);
  });

  it('keeps picked nodes the tolerance or a sharp corner needs', () => {
    expect(simplifyNodes([wobbly], wobble, 0.05)).toStrictEqual([wobbly]);
    const notch: PathData = {
      start: { x: 0, y: 0 },
      closed: false,
      segments: [line(5, 0), line(5, 0.05), line(10, 0.05)],
    };
    // Each bend is a right angle, so both stay even though the notch is within the tolerance.
    expect(simplifyNodes([notch], [node(0, 0), node(0, 1)], 1)[0]).toBe(notch);
  });

  it('keeps the ends of an open path, and simplifies one picked whole as Simplify Path does', () => {
    const open: PathData = {
      start: { x: 0, y: 0 },
      closed: false,
      segments: [line(1, 0.01), line(2, 0), line(3, 0.01), line(4, 0)],
    };
    const all = pathNodes([open]).filter((n) => !n.control);
    expect(simplifyNodes([open], all, 0.1)[0]).toEqual(simplifyPath(open, 0.1));
    expect(simplifyNodes([open], all, 0.1)[0].segments).toEqual([line(4, 0)]);
    // Only the ends picked: nothing can go.
    const paths = [open];
    expect(simplifyNodes(paths, [node(0, -1), node(0, 3)], 10)).toBe(paths);
  });

  it('simplifies a closed path picked whole as Simplify Path does', () => {
    const all = pathNodes([wobbly]).filter((n) => !n.control);
    expect(simplifyNodes([wobbly], all, 0.5)[0]).toEqual(simplifyPath(wobbly, 0.5));
  });

  it('moves the seam to the next node that stays when the start node goes', () => {
    const square: PathData = {
      start: { x: 10, y: 0 },
      closed: true,
      segments: [line(20, 0), line(20, 20), line(0, 20), line(0, 0)],
    };
    const [next] = simplifyNodes([square], [node(0, -1)], 0.1);
    expect(next.start).toEqual({ x: 20, y: 0 });
    expect(next.closed).toBe(true);
    expect(anchorsOf(next)).toEqual([
      { x: 20, y: 0 },
      { x: 20, y: 20 },
      { x: 0, y: 20 },
      { x: 0, y: 0 },
    ]);
  });

  it('keeps an explicit closing segment landing exactly on the start', () => {
    const explicit: PathData = { ...wobbly, segments: [...wobbly.segments, line(0, 0)] };
    const [next] = simplifyNodes([explicit], wobble, 0.5);
    expect(next.segments.at(-1)).toEqual(line(0, 0));
    expect(next.segments).toHaveLength(4);
  });

  it('never folds a loop into a line, even with every node but one picked', () => {
    const sliver: PathData = {
      start: { x: 0, y: 0 },
      closed: true,
      segments: [line(5, 0.1), line(10, 0), line(5, -0.1)],
    };
    const picks = [node(0, 0), node(0, 1), node(0, 2)];
    const paths = [sliver];
    expect(simplifyNodes(paths, picks, 1)).toBe(paths);
    // A round loop held by one node keeps the far side, so it still has three corners or more.
    const ring: PathData = {
      start: { x: 10, y: 0 },
      closed: true,
      segments: Array.from({ length: 12 }, (_, i) => {
        const a = ((i + 1) / 12) * 2 * Math.PI;
        return line(10 * Math.cos(a), 10 * Math.sin(a));
      }).slice(0, 11),
    };
    const [next] = simplifyNodes(
      [ring],
      pathNodes([ring])
        .filter((n) => !n.control && n.index >= 0)
        .map(({ path, index }) => ({ path, index })),
      2,
    );
    expect(anchorCount(next)).toBeGreaterThanOrEqual(3);
    expect(anchorCount(next)).toBeLessThan(anchorCount(ring));
    expect(next.start).toEqual(ring.start);
  });

  it('merges a curve split at a picked node back into one, and leaves an unpicked split alone', () => {
    const curve: PathData = {
      start: { x: 0, y: 0 },
      closed: false,
      segments: [{ type: 'C', c1: { x: 0, y: 10 }, c2: { x: 20, y: 10 }, to: { x: 20, y: 0 } }],
    };
    const split = insertNode([curve], 0, 0, 0.4);
    const merged = simplifyNodes(split, [node(0, 0)], 0.01);
    expect(merged[0].segments).toHaveLength(1);
    const back = merged[0].segments[0];
    const original = curve.segments[0];
    if (back.type !== 'C' || original.type !== 'C') throw new Error('Expected a curve');
    for (const k of ['c1', 'c2', 'to'] as const) {
      expect(back[k].x).toBeCloseTo(original[k].x, 9);
      expect(back[k].y).toBeCloseTo(original[k].y, 9);
    }
    expect(simplifyNodes(split, [node(0, -1)], 0.01)).toBe(split);
  });

  it('measures the tolerance on the bed, through the object transform', () => {
    const bump: PathData = { start: { x: 0, y: 0 }, closed: false, segments: [line(1, 0.05), line(2, 0)] };
    const big: Mat2D = [10, 0, 0, 10, 0, 0];
    // 0.05 mm in the object is 0.5 mm on the bed at ten times the size.
    expect(simplifyNodes([bump], [node(0, 0)], 0.1)[0].segments).toHaveLength(1);
    expect(simplifyNodes([bump], [node(0, 0)], 0.1, big)[0]).toBe(bump);
    expect(simplifyNodes([bump], [node(0, 0)], 1, big)[0].segments).toHaveLength(1);
  });

  it('ignores curve handles, unknown nodes and a bad tolerance, and only touches picked paths', () => {
    const paths = [wobbly, wobbly];
    expect(simplifyNodes(paths, [{ path: 0, index: 2, control: 'c1' }], 1)).toBe(paths);
    expect(simplifyNodes(paths, [node(0, 40), node(5, 2)], 1)).toBe(paths);
    expect(simplifyNodes(paths, wobble, 0)).toBe(paths);
    expect(simplifyNodes(paths, wobble, Number.NaN)).toBe(paths);
    const next = simplifyNodes(paths, wobble, 0.5);
    expect(next[1]).toBe(wobbly);
    expect(next[0]).not.toBe(wobbly);
  });

  it('keeps every node that is not picked and the shape within the tolerance, and never opens or folds a path', () => {
    const point = fc.record({
      x: fc.integer({ min: 0, max: 40 }).map((v) => v / 4),
      y: fc.integer({ min: 0, max: 40 }).map((v) => v / 4),
    });
    const segment = fc.oneof(
      { weight: 3, arbitrary: point.map((to): Segment => ({ type: 'L', to })) },
      {
        weight: 1,
        arbitrary: fc.tuple(point, point, point).map(([c1, c2, to]): Segment => ({ type: 'C', c1, c2, to })),
      },
    );
    const shape = fc.record({
      start: point,
      segments: fc.array(segment, { minLength: 1, maxLength: 12 }),
      closed: fc.boolean(),
    });
    fc.assert(
      fc.property(
        fc.array(shape, { minLength: 1, maxLength: 3 }),
        fc.array(fc.boolean(), { maxLength: 40 }),
        fc.integer({ min: 1, max: 20 }).map((t) => t / 10),
        (paths, choose, tolerance) => {
          const anchors = pathNodes(paths).filter((n) => !n.control);
          const picks = anchors.filter((_, i) => choose[i]).map(({ path, index }) => ({ path, index }));
          const before = structuredClone(paths);
          const after = simplifyNodes(paths, picks, tolerance);
          expect(paths).toEqual(before);
          if (after === paths) return;
          expect(after).toHaveLength(paths.length);
          after.forEach((next, i) => {
            const was = paths[i];
            if (next === was) return;
            expect(next.closed).toBe(was.closed);
            const now = anchorsOf(next).map(key);
            const then = anchorsOf(was);
            for (const p of now) expect(then.map(key)).toContain(p);
            then.forEach((p, k) => {
              const picked = picks.some((n) => n.path === i && n.index === k - 1);
              const end = !was.closed && (k === 0 || k === then.length - 1);
              if (!picked || end) expect(now, `kept ${key(p)}`).toContain(key(p));
            });
            if (next.closed)
              expect(anchorCount(next)).toBeGreaterThanOrEqual(
                next.segments.some((s) => s.type === 'C') ? 1 : 3,
              );
            // Straight runs: each node that went lies within the tolerance of the new outline.
            if (was.segments.every((s) => s.type === 'L')) {
              const corners = anchorsOf(next);
              const sides = corners.map((a, k) => [a, corners[(k + 1) % corners.length]] as const);
              const reach = next.closed ? sides : sides.slice(0, -1);
              for (const p of then) {
                const gap = Math.min(...reach.map(([a, b]) => distance(p, a, b)));
                expect(gap).toBeLessThanOrEqual(tolerance + 1e-9);
              }
            }
          });
        },
      ),
      { numRuns: 2000 },
    );
  });
});

function distance(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
