import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  burnedPaths,
  skippedPaths,
  type Mat2D,
  type PathData,
  type Segment,
  type Vec2,
} from 'libopenlaser/geometry';
import {
  allSegments,
  deleteNode,
  insertNode,
  invertSkipped,
  joinNodes,
  pathNodes,
  segmentSkipped,
  segmentsBetweenPicks,
  setSkipped,
  simplifyNodes,
  type NodeRef,
  type SegmentRef,
} from '../../../src/app/canvas/node-edit';

const pt = (x: number, y: number): Vec2 => ({ x, y });
const line = (x: number, y: number): Segment => ({ type: 'L', to: pt(x, y) });
const skipped = (x: number, y: number): Segment => ({ type: 'L', to: pt(x, y), skip: true });
const node = (path: number, index: number): NodeRef => ({ path, index });
const ref = (path: number, segment: number): SegmentRef => ({ path, segment });
const closed = (start: Vec2, ...segments: Segment[]): PathData => ({ start, segments, closed: true });
const open = (start: Vec2, ...segments: Segment[]): PathData => ({ start, segments, closed: false });

/** A 10 mm square, closed by an implicit line back to (0, 0). */
const square = closed(pt(0, 0), line(10, 0), line(10, 10), line(0, 10));

/** A tall box with a node part-way along its floor: (0,0) (1,0) (2,0) (2,10) (0,10). */
const box = closed(pt(0, 0), line(1, 0), line(2, 0), line(2, 10), line(0, 10));

describe('the line between picked nodes', () => {
  it('is the segment between two neighbours, the implicit closing line included', () => {
    expect(segmentsBetweenPicks([square], [node(0, -1), node(0, 0)])).toEqual([ref(0, 0)]);
    expect(segmentsBetweenPicks([square], [node(0, 2), node(0, -1)])).toEqual([ref(0, 3)]);
  });

  it('is the shorter way round a closed path between two nodes that are not neighbours', () => {
    // (0,0) to (2,0): 2 mm along the floor, through the node between them, or 22 mm round the rest.
    expect(segmentsBetweenPicks([box], [node(0, -1), node(0, 1)])).toEqual([ref(0, 0), ref(0, 1)]);
    // (1,0) to (0,10): 13 mm forward, or 11 mm back through the start.
    expect(segmentsBetweenPicks([box], [node(0, 0), node(0, 3)])).toEqual([ref(0, 0), ref(0, 4)]);
  });

  it('measures the shorter way on the bed, through the object transform', () => {
    // A tall, narrow loop up from (0,0) and back down to (1,0), then a wide flat run home along
    // the bottom: 11 mm up and over against 12.1 mm round the bottom.
    const hook = closed(pt(0, 0), line(0, 5), line(1, 5), line(1, 0), line(6, -1), line(0, -1));
    const ends = [node(0, -1), node(0, 2)];
    expect(segmentsBetweenPicks([hook], ends)).toEqual([ref(0, 0), ref(0, 1), ref(0, 2)]);
    // Squashed to a tenth of its width on the bed, the bottom run is only 2.7 mm against 10.1 mm.
    const narrow: Mat2D = [0.1, 0, 0, 1, 0, 0];
    expect(segmentsBetweenPicks([hook], ends, narrow)).toEqual([ref(0, 3), ref(0, 4), ref(0, 5)]);
  });

  it('is the stretch between two nodes of an open path', () => {
    const rail = open(pt(0, 0), line(1, 0), line(2, 0), line(3, 0));
    expect(segmentsBetweenPicks([rail], [node(0, 0), node(0, 1)])).toEqual([ref(0, 1)]);
    expect(segmentsBetweenPicks([rail], [node(0, -1), node(0, 1)])).toEqual([ref(0, 0), ref(0, 1)]);
  });

  it('is every segment between picked neighbours when three or more nodes are picked', () => {
    expect(segmentsBetweenPicks([square], [node(0, -1), node(0, 0), node(0, 1)])).toEqual([
      ref(0, 0),
      ref(0, 1),
    ]);
    const hexagon = closed(pt(0, 0), line(2, 0), line(3, 2), line(2, 4), line(0, 4), line(-1, 2));
    expect(segmentsBetweenPicks([hexagon], [node(0, -1), node(0, 1), node(0, 3)])).toEqual([]);
  });

  it('is worked out for each path on its own, and ignores single picks, handles and unknown nodes', () => {
    const both = [square, box];
    expect(segmentsBetweenPicks(both, [node(0, -1), node(0, 0), node(1, 0), node(1, 1)])).toEqual([
      ref(0, 0),
      ref(1, 1),
    ]);
    expect(segmentsBetweenPicks(both, [node(0, 0)])).toEqual([]);
    expect(segmentsBetweenPicks(both, [node(0, 0), node(1, 0)])).toEqual([]);
    expect(segmentsBetweenPicks(both, [{ path: 0, index: 0, control: 'c1' }, node(0, 1)])).toEqual([]);
    expect(segmentsBetweenPicks(both, [node(0, 7), node(3, 0), node(0, 1)])).toEqual([]);
  });
});

describe('skipping segments', () => {
  it('marks a segment for the laser to skip and moves nothing', () => {
    const [next] = setSkipped([square], [ref(0, 1)], true);
    expect(next).toEqual(closed(pt(0, 0), line(10, 0), skipped(10, 10), line(0, 10)));
    expect(segmentSkipped([next], ref(0, 1))).toBe(true);
    expect(segmentSkipped([next], ref(0, 0))).toBe(false);
    // The square still burns its other three sides, as one open stretch round from the gap.
    expect(burnedPaths([next])).toEqual([open(pt(10, 10), line(0, 10), line(0, 0), line(10, 0))]);
  });

  it('writes out an implicit closing line to mark it, and burns it again on request', () => {
    const [next] = setSkipped([square], [ref(0, 3)], true);
    expect(next).toEqual(closed(pt(0, 0), line(10, 0), line(10, 10), line(0, 10), skipped(0, 0)));
    expect(segmentSkipped([next], ref(0, 3))).toBe(true);
    // The node count is the same: the written-out closing line ends on the start.
    expect(pathNodes([next]).length).toBe(pathNodes([square]).length);
    const [again] = setSkipped([next], [ref(0, 3)], false);
    expect(again).toEqual(closed(pt(0, 0), line(10, 0), line(10, 10), line(0, 10), line(0, 0)));
    expect(burnedPaths([again])).toEqual([again]);
  });

  it('returns the same paths when nothing changes', () => {
    const paths = [square];
    expect(setSkipped(paths, [ref(0, 1)], false)).toBe(paths);
    expect(setSkipped(paths, [ref(0, 3)], false)).toBe(paths);
    expect(setSkipped(paths, [ref(4, 1), ref(0, 9)], true)).toBe(paths);
    const marked = setSkipped(paths, [ref(0, 1)], true);
    expect(setSkipped(marked, [ref(0, 1)], true)).toBe(marked);
  });

  it('keeps the mark through node edits', () => {
    const marked = closed(pt(0, 0), line(10, 0), skipped(10, 10), line(0, 10), skipped(0, 0));
    // A node added on a skipped segment leaves both halves skipped.
    expect(insertNode([marked], 0, 1, 0.5)[0].segments.slice(1, 3)).toEqual([
      skipped(10, 5),
      skipped(10, 10),
    ]);
    // A node deleted between two skipped segments leaves one skipped segment, between a skipped
    // and a burned one a burned segment.
    const quad = closed(pt(0, 0), skipped(10, 0), skipped(10, 10), line(0, 10), line(0, 0));
    expect(deleteNode([quad], node(0, 0))[0].segments).toEqual([skipped(10, 10), line(0, 10), line(0, 0)]);
    expect(deleteNode([quad], node(0, 1))[0].segments).toEqual([skipped(10, 0), line(0, 10), line(0, 0)]);
    // A skipped closing line stays when its neighbour goes.
    expect(deleteNode([marked], node(0, 1))[0].segments).toEqual([line(10, 0), line(0, 10), skipped(0, 0)]);
    // Joining keeps every skipped segment skipped, walked either way round.
    const a = open(pt(0, 0), skipped(5, 0), line(5, 5));
    const b = open(pt(10, 10), line(10, 5), skipped(20, 5));
    const joined = joinNodes([a, b], node(0, -1), node(1, -1));
    const skips = joined.flatMap((p) => p.segments.filter((s) => s.skip).map((s) => `${s.to.x},${s.to.y}`));
    expect(skips.length).toBe(2);
    // Simplifying keeps skipped and burned stretches apart.
    const rough = open(pt(0, 0), line(1, 0.01), line(2, 0), skipped(3, 0.01), skipped(4, 0), line(5, 0));
    const [smooth] = simplifyNodes([rough], pathNodes([rough]), 0.1);
    expect(smooth).toEqual(open(pt(0, 0), line(2, 0), skipped(4, 0), line(5, 0)));
  });

  it('only ever marks segments, never moving or removing one', () => {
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
          const refs = segmentsBetweenPicks(paths, nodes);
          const after = setSkipped(paths, refs, true);
          expect(paths).toEqual(before);
          expect(after.length).toBe(paths.length);
          after.forEach((p, i) => {
            expect(p.start).toEqual(paths[i].start);
            expect(p.closed).toBe(paths[i].closed);
            const tos = (q: PathData) => q.segments.map((s) => s.to);
            expect(tos(p).slice(0, paths[i].segments.length)).toEqual(tos(paths[i]));
            // At most the closing line was written out, ending on the start.
            expect(p.segments.length - paths[i].segments.length).toBeLessThanOrEqual(1);
            if (p.segments.length > paths[i].segments.length) expect(p.segments.at(-1)!.to).toEqual(p.start);
          });
          for (const r of refs) expect(segmentSkipped(after, r)).toBe(true);
          // Burning them again leaves no mark behind.
          const back = setSkipped(after, refs, false);
          expect(back.some((p) => p.segments.some((s) => s.skip))).toBe(false);
        },
      ),
      { numRuns: 1000 },
    );
  });
});

describe('inverting what the laser skips', () => {
  it('reaches every line of a shape, the implicit closing line included', () => {
    expect(allSegments([square])).toEqual([ref(0, 0), ref(0, 1), ref(0, 2), ref(0, 3)]);
    // An explicit closing line is the last segment already; an open path has no closing line.
    const shut = closed(pt(0, 0), line(10, 0), line(10, 10), line(0, 0));
    const rail = open(pt(0, 0), line(1, 0), line(2, 0));
    expect(allSegments([shut, rail])).toEqual([ref(0, 0), ref(0, 1), ref(0, 2), ref(1, 0), ref(1, 1)]);
    // A lone node has no line to skip.
    expect(allSegments([closed(pt(3, 3)), open(pt(4, 4))])).toEqual([]);
  });

  it('skips a whole plain shape, so nothing of it burns, and turns it back', () => {
    const [inverted] = invertSkipped([square], allSegments([square]));
    expect(inverted).toEqual(
      closed(pt(0, 0), skipped(10, 0), skipped(10, 10), skipped(0, 10), skipped(0, 0)),
    );
    expect(burnedPaths([inverted])).toEqual([]);
    const [back] = invertSkipped([inverted], allSegments([inverted]));
    expect(back).toEqual(closed(pt(0, 0), line(10, 0), line(10, 10), line(0, 10), line(0, 0)));
    expect(burnedPaths([back])).toEqual([back]);
  });

  it('burns only the gap of a shape with a skipped line', () => {
    const gapped = closed(pt(0, 0), line(10, 0), skipped(10, 10), line(0, 10));
    const [inverted] = invertSkipped([gapped], allSegments([gapped]));
    expect(inverted).toEqual(closed(pt(0, 0), skipped(10, 0), line(10, 10), skipped(0, 10), skipped(0, 0)));
    // The laser burns the one side that was skipped, and nothing else.
    expect(burnedPaths([inverted])).toEqual([open(pt(10, 0), line(10, 10))]);
  });

  it('inverts only the lines asked for, each on its own', () => {
    const mixed = open(pt(0, 0), line(1, 0), skipped(2, 0), line(3, 0), skipped(4, 0));
    const [next] = invertSkipped([mixed], [ref(0, 1), ref(0, 2)]);
    expect(next).toEqual(open(pt(0, 0), line(1, 0), line(2, 0), skipped(3, 0), skipped(4, 0)));
    // The lines between picked nodes, as D finds them, invert the same way.
    const refs = segmentsBetweenPicks([square], [node(0, -1), node(0, 0), node(0, 1)]);
    expect(invertSkipped([square], refs)).toEqual([
      closed(pt(0, 0), skipped(10, 0), skipped(10, 10), line(0, 10)),
    ]);
  });

  it('returns the same paths when there is nothing to invert', () => {
    const paths = [square];
    expect(invertSkipped(paths, [])).toBe(paths);
    expect(invertSkipped(paths, [ref(3, 0), ref(0, 9)])).toBe(paths);
  });

  it('swaps what burns and what is skipped without moving a line, and twice is a round trip', () => {
    const segment = fc
      .tuple(fc.integer({ min: -20, max: 20 }), fc.integer({ min: -20, max: 20 }), fc.boolean())
      .map(([x, y, skip]) => (skip ? skipped(x, y) : line(x, y)));
    fc.assert(
      fc.property(
        fc.array(
          fc.tuple(
            fc.integer({ min: -20, max: 20 }),
            fc.array(segment, { minLength: 1, maxLength: 8 }),
            fc.boolean(),
          ),
          { minLength: 1, maxLength: 3 },
        ),
        (shapes) => {
          const paths = shapes.map(([x, segments, isClosed]) => ({
            start: pt(x, 0),
            segments,
            closed: isClosed,
          }));
          const before = structuredClone(paths);
          const inverted = invertSkipped(paths, allSegments(paths));
          expect(paths).toEqual(before);
          const lines = (list: PathData[]) =>
            list.map((p) => [p.start, p.closed, p.segments.map((s) => s.to)]);
          const marks = (list: PathData[]) => allSegments(list).map((r) => segmentSkipped(list, r));
          // Writing out an implicit closing line adds a segment that ends on the start.
          inverted.forEach((p, i) => {
            expect(p.segments.slice(0, paths[i].segments.length).map((s) => s.to)).toEqual(
              paths[i].segments.map((s) => s.to),
            );
          });
          expect(allSegments(inverted).length).toBe(allSegments(paths).length);
          expect(marks(inverted)).toEqual(marks(paths).map((m) => !m));
          // The laser now burns exactly the stretches it used to skip.
          const unmarked = (list: PathData[]) =>
            list.map((p) => ({ ...p, segments: p.segments.map(({ skip: _, ...s }) => s) }));
          expect(unmarked(burnedPaths(inverted))).toEqual(unmarked(skippedPaths(paths)));
          const twice = invertSkipped(inverted, allSegments(inverted));
          expect(lines(twice)).toEqual(lines(inverted));
          expect(marks(twice)).toEqual(marks(paths));
        },
      ),
      { numRuns: 500 },
    );
  });
});
