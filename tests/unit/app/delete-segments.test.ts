import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { Mat2D, PathData, Segment, Vec2 } from 'libopenlaser/geometry';
import { deleteSegments, pathNodes, type NodeRef } from '../../../src/app/canvas/node-edit';

const pt = (x: number, y: number): Vec2 => ({ x, y });
const line = (x: number, y: number): Segment => ({ type: 'L', to: pt(x, y) });
const node = (path: number, index: number): NodeRef => ({ path, index });
const closed = (start: Vec2, ...segments: Segment[]): PathData => ({ start, segments, closed: true });
const open = (start: Vec2, ...segments: Segment[]): PathData => ({ start, segments, closed: false });

/** A 10 mm square, closed by an implicit line back to (0, 0). */
const square = closed(pt(0, 0), line(10, 0), line(10, 10), line(0, 10));

/** A tall box with a node part-way along its floor: (0,0) (1,0) (2,0) (2,10) (0,10). */
const box = closed(pt(0, 0), line(1, 0), line(2, 0), line(2, 10), line(0, 10));

/** Every piece of line the paths draw, either way round, closing lines included. */
function drawn(paths: PathData[]): string[] {
  const key = (points: Vec2[]) => {
    const forward = points.map((p) => `${p.x},${p.y}`).join(' ');
    const back = [...points]
      .reverse()
      .map((p) => `${p.x},${p.y}`)
      .join(' ');
    return forward < back ? forward : back;
  };
  return paths.flatMap((p) => {
    const last = p.segments.at(-1)?.to ?? p.start;
    const closing = p.closed && (last.x !== p.start.x || last.y !== p.start.y);
    let from = p.start;
    return [...p.segments, ...(closing ? [line(p.start.x, p.start.y)] : [])].map((s) => {
      const points = s.type === 'L' ? [from, s.to] : [from, s.c1, s.c2, s.to];
      from = s.to;
      return key(points);
    });
  });
}

describe('deleting the line between picked nodes', () => {
  it('opens a closed path where the segment between two neighbours goes', () => {
    expect(deleteSegments([square], [node(0, -1), node(0, 0)])).toEqual([
      open(pt(10, 0), line(10, 10), line(0, 10), line(0, 0)),
    ]);
  });

  it('deletes the implicit closing line between the last node and the first', () => {
    expect(deleteSegments([square], [node(0, 2), node(0, -1)])).toEqual([
      open(pt(0, 0), line(10, 0), line(10, 10), line(0, 10)),
    ]);
  });

  it('takes the shorter way round a closed path between two nodes that are not neighbours', () => {
    // (0,0) to (2,0): 2 mm along the floor, through the node between them, or 22 mm round the rest.
    expect(deleteSegments([box], [node(0, -1), node(0, 1)])).toEqual([
      open(pt(2, 0), line(2, 10), line(0, 10), line(0, 0)),
    ]);
    // (1,0) to (0,10): 13 mm forward, or 11 mm back through the start, which goes.
    expect(deleteSegments([box], [node(0, 0), node(0, 3)])).toEqual([
      open(pt(1, 0), line(2, 0), line(2, 10), line(0, 10)),
    ]);
  });

  it('measures the shorter way on the bed, through the object transform', () => {
    // A tall, narrow loop up from (0,0) and back down to (1,0), then a wide flat run home along
    // the bottom: 11 mm up and over against 12.1 mm round the bottom.
    const hook = closed(pt(0, 0), line(0, 5), line(1, 5), line(1, 0), line(6, -1), line(0, -1));
    const ends = [node(0, -1), node(0, 2)];
    expect(deleteSegments([hook], ends)).toEqual([open(pt(1, 0), line(6, -1), line(0, -1), line(0, 0))]);
    // Squashed to a tenth of its width on the bed, the bottom run is only 2.7 mm against 10.1 mm.
    const narrow: Mat2D = [0.1, 0, 0, 1, 0, 0];
    expect(deleteSegments([hook], ends, narrow)).toEqual([
      open(pt(0, 0), line(0, 5), line(1, 5), line(1, 0)),
    ]);
  });

  it('decides between the two segments of a two-node loop by their length', () => {
    // A straight 10 mm floor and a curve back over it, explicitly closed on the start.
    const bump = closed(pt(0, 0), line(10, 0), {
      type: 'C',
      c1: pt(10, 10),
      c2: pt(0, 10),
      to: pt(0, 0),
    });
    expect(deleteSegments([bump], [node(0, -1), node(0, 0)])).toEqual([
      open(pt(10, 0), { type: 'C', c1: pt(10, 10), c2: pt(0, 10), to: pt(0, 0) }),
    ]);
  });

  it('splits an open path at a gap, and trims it when the gap reaches an end', () => {
    const rail = open(pt(0, 0), line(1, 0), line(2, 0), line(3, 0));
    expect(deleteSegments([rail], [node(0, 0), node(0, 1)])).toEqual([
      open(pt(0, 0), line(1, 0)),
      open(pt(2, 0), line(3, 0)),
    ]);
    expect(deleteSegments([rail], [node(0, -1), node(0, 1)])).toEqual([open(pt(2, 0), line(3, 0))]);
  });

  it('deletes every segment between picked neighbours when three or more nodes are picked', () => {
    expect(deleteSegments([square], [node(0, -1), node(0, 0), node(0, 1)])).toEqual([
      open(pt(10, 10), line(0, 10), line(0, 0)),
    ]);
    // Two separate gaps on one outline leave two pieces.
    const hexagon = closed(pt(0, 0), line(2, 0), line(3, 2), line(2, 4), line(0, 4), line(-1, 2));
    expect(deleteSegments([hexagon], [node(0, -1), node(0, 0), node(0, 2), node(0, 3)])).toEqual([
      open(pt(2, 0), line(3, 2), line(2, 4)),
      open(pt(0, 4), line(-1, 2), line(0, 0)),
    ]);
    // Three picks with no two next to each other have no segment between them.
    expect(deleteSegments([hexagon], [node(0, -1), node(0, 1), node(0, 3)])).toEqual([hexagon]);
  });

  it('removes a path whose every segment goes, and works on each path separately', () => {
    const triangle = closed(pt(20, 0), line(30, 0), line(25, 5));
    const both = [square, triangle];
    expect(deleteSegments(both, [node(1, -1), node(1, 0), node(1, 1)])).toEqual([square]);
    expect(deleteSegments(both, [node(0, -1), node(0, 0), node(1, 0), node(1, 1)])).toEqual([
      open(pt(10, 0), line(10, 10), line(0, 10), line(0, 0)),
      open(pt(25, 5), line(20, 0), line(30, 0)),
    ]);
  });

  it('returns the same paths for one pick, picks on different paths, handles and unknown nodes', () => {
    const both = [square, box];
    expect(deleteSegments(both, [node(0, 0)])).toBe(both);
    expect(deleteSegments(both, [node(0, 0), node(1, 0)])).toBe(both);
    expect(deleteSegments(both, [{ path: 0, index: 0, control: 'c1' }, node(0, 1)])).toBe(both);
    expect(deleteSegments(both, [node(0, 7), node(3, 0), node(0, 1)])).toBe(both);
    expect(deleteSegments(both, [])).toBe(both);
  });

  it('only ever takes line away, leaving open pieces with every end where it was', () => {
    const polygon = fc
      .array(fc.tuple(fc.integer({ min: -20, max: 20 }), fc.integer({ min: -20, max: 20 })), {
        minLength: 2,
        maxLength: 9,
      })
      .map((points) => points.map(([x, y]) => pt(x, y)));
    fc.assert(
      fc.property(
        fc.array(fc.tuple(polygon, fc.boolean()), { minLength: 1, maxLength: 3 }),
        fc.array(fc.nat(40), { maxLength: 8 }),
        (shapes, picks) => {
          const paths = shapes.map(([[start, ...rest], isClosed]) => ({
            start,
            segments: rest.map((p) => line(p.x, p.y)),
            closed: isClosed,
          }));
          const anchors = pathNodes(paths);
          const nodes = picks.map((k) => anchors[k % anchors.length]);
          const before = structuredClone(paths);
          const after = deleteSegments(paths, nodes);
          expect(paths).toEqual(before);
          if (after === paths) return;
          const left = [...drawn(paths)];
          for (const piece of drawn(after)) {
            const at = left.indexOf(piece);
            expect(at, `kept ${piece}`).toBeGreaterThanOrEqual(0);
            left.splice(at, 1);
          }
          expect(left.length).toBeGreaterThan(0);
          for (const p of after) {
            expect(p.segments.length).toBeGreaterThan(0);
            // Each piece of a path that lost line is open; untouched paths stay as they were.
            if (!paths.includes(p)) expect(p.closed).toBe(false);
          }
        },
      ),
      { numRuns: 2000 },
    );
  });
});
