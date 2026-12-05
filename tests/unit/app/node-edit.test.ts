import { describe, it, expect } from 'vitest';
import { moveNode, pathNodes } from '../../../src/app/canvas/node-edit';
import type { PathData } from 'libopenlaser/geometry';
const path: PathData = {
  start: { x: 0, y: 0 },
  closed: true,
  segments: [
    { type: 'C', c1: { x: 1, y: 0 }, c2: { x: 4, y: 5 }, to: { x: 5, y: 5 } },
    { type: 'C', c1: { x: 6, y: 5 }, c2: { x: 0, y: 1 }, to: { x: 0, y: 0 } },
  ],
};
describe('node editing', () => {
  it('deduplicates the closing anchor and exposes cubic handles', () => {
    expect(pathNodes([path]).filter((n) => !n.control)).toHaveLength(2);
    expect(pathNodes([path]).filter((n) => n.control)).toHaveLength(4);
  });
  it('moves the closing anchor and both adjacent handles without mutating the source', () => {
    const [next] = moveNode([path], { path: 0, index: -1 }, { x: 2, y: 3 });
    expect(next.start).toEqual({ x: 2, y: 3 });
    expect(next.segments[1].to).toEqual(next.start);
    expect(next.segments[0]).toMatchObject({ c1: { x: 3, y: 3 } });
    expect(next.segments[1]).toMatchObject({ c2: { x: 2, y: 4 } });
    expect(path.start).toEqual({ x: 0, y: 0 });
  });
  it('moves a curve handle independently', () => {
    const [next] = moveNode([path], { path: 0, index: 0, control: 'c1' }, { x: 8, y: 9 });
    expect(next.segments[0]).toMatchObject({ c1: { x: 8, y: 9 }, c2: { x: 4, y: 5 }, to: { x: 5, y: 5 } });
  });
});

import { insertNode } from '../../../src/app/canvas/node-edit';
import { cubicPoint } from 'libopenlaser/geometry';
it('splits cubic curves exactly without changing their geometry', () => {
  const [next] = insertNode([path], 0, 0, 0.4);
  expect(next.segments).toHaveLength(3);
  const left = next.segments[0],
    right = next.segments[1],
    original = path.segments[0];
  if (left.type !== 'C' || right.type !== 'C' || original.type !== 'C')
    throw new Error('Expected cubic segments');
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    const expected = cubicPoint(path.start, original.c1, original.c2, original.to, t);
    const actual =
      t <= 0.4
        ? cubicPoint(path.start, left.c1, left.c2, left.to, t / 0.4)
        : cubicPoint(left.to, right.c1, right.c2, right.to, (t - 0.4) / 0.6);
    expect(actual.x).toBeCloseTo(expected.x, 10);
    expect(actual.y).toBeCloseTo(expected.y, 10);
  }
});
it('splits implicit closing lines and refuses endpoint duplicates', () => {
  const p: PathData = {
    start: { x: 0, y: 0 },
    closed: true,
    segments: [
      { type: 'L', to: { x: 10, y: 0 } },
      { type: 'L', to: { x: 10, y: 10 } },
    ],
  };
  const paths = [p];
  expect(insertNode(paths, 0, 2, 0.5)[0].segments[2].to).toEqual({ x: 5, y: 5 });
  expect(insertNode(paths, 0, 0, 0)).toBe(paths);
  expect(p.segments).toHaveLength(2);
});

import { deleteNode } from '../../../src/app/canvas/node-edit';
describe('deleting nodes', () => {
  const square: PathData = {
    start: { x: 0, y: 0 },
    closed: true,
    segments: [
      { type: 'L', to: { x: 10, y: 0 } },
      { type: 'L', to: { x: 10, y: 10 } },
      { type: 'L', to: { x: 0, y: 10 } },
    ],
  };
  const anchors = (p: PathData) =>
    pathNodes([p])
      .filter((n) => !n.control)
      .map((n) => n.point);
  it('removes a middle anchor of a closed path, keeping closure implicit', () => {
    const [next] = deleteNode([square], { path: 0, index: 0 });
    expect(anchors(next)).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ]);
    expect(next.closed).toBe(true);
    expect(next.segments).toHaveLength(2);
    expect(square.segments).toHaveLength(3);
  });
  it('removes the start anchor of a closed path', () => {
    const [next] = deleteNode([square], { path: 0, index: -1 });
    expect(anchors(next)).toEqual([
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ]);
  });
  it('removes the start anchor of an explicitly closed cubic path and re-closes it', () => {
    const tri: PathData = {
      ...path,
      segments: [
        ...path.segments.slice(0, 1),
        { type: 'L', to: { x: 0, y: 5 } },
        { type: 'C', c1: { x: -1, y: 4 }, c2: { x: -1, y: 1 }, to: { x: 0, y: 0 } },
      ],
    };
    const [next] = deleteNode([tri], { path: 0, index: -1 });
    expect(next.start).toEqual({ x: 5, y: 5 });
    expect(next.segments.at(-1)).toMatchObject({
      type: 'C',
      c1: { x: -1, y: 4 },
      c2: { x: 4, y: 5 },
      to: { x: 5, y: 5 },
    });
    expect(pathNodes([next]).filter((n) => !n.control)).toHaveLength(2);
  });
  it('trims open path ends and joins middle segments', () => {
    const open: PathData = {
      start: { x: 0, y: 0 },
      closed: false,
      segments: [
        { type: 'L', to: { x: 5, y: 0 } },
        { type: 'C', c1: { x: 6, y: 1 }, c2: { x: 9, y: 1 }, to: { x: 10, y: 0 } },
      ],
    };
    expect(deleteNode([open], { path: 0, index: -1 })[0]).toMatchObject({ start: { x: 5, y: 0 } });
    expect(deleteNode([open], { path: 0, index: 1 })[0].segments).toHaveLength(1);
    expect(deleteNode([open], { path: 0, index: 0 })[0].segments).toEqual([
      { type: 'C', c1: { x: 0, y: 0 }, c2: { x: 9, y: 1 }, to: { x: 10, y: 0 } },
    ]);
  });
  it('refuses to leave fewer than two anchors or to delete handles', () => {
    const line: PathData = {
      start: { x: 0, y: 0 },
      closed: false,
      segments: [{ type: 'L', to: { x: 1, y: 1 } }],
    };
    const paths = [line];
    expect(deleteNode(paths, { path: 0, index: 0 })).toBe(paths);
    expect(deleteNode([path], { path: 0, index: 0, control: 'c1' })[0]).toBe(path);
  });
});

import { anchorCount, deleteNodes } from '../../../src/app/canvas/node-edit';
describe('deleting several nodes', () => {
  const outline: PathData = {
    start: { x: 0, y: 0 },
    closed: true,
    segments: [
      { type: 'L', to: { x: 10, y: 0 } },
      { type: 'L', to: { x: 10, y: 10 } },
      { type: 'L', to: { x: 0, y: 10 } },
    ],
  };
  // A small traced speck: four cubic anchors, explicitly closed.
  const speck: PathData = {
    start: { x: 5, y: 4 },
    closed: true,
    segments: [
      { type: 'C', c1: { x: 5.5, y: 4 }, c2: { x: 6, y: 4.5 }, to: { x: 6, y: 5 } },
      { type: 'C', c1: { x: 6, y: 5.5 }, c2: { x: 5.5, y: 6 }, to: { x: 5, y: 6 } },
      { type: 'C', c1: { x: 4.5, y: 6 }, c2: { x: 4, y: 5.5 }, to: { x: 4, y: 5 } },
      { type: 'C', c1: { x: 4, y: 4.5 }, c2: { x: 4.5, y: 4 }, to: { x: 5, y: 4 } },
    ],
  };
  const all = (pathIndex: number, p: PathData) =>
    pathNodes([p])
      .filter((n) => !n.control)
      .map((n) => ({ path: pathIndex, index: n.index }));

  it('counts anchors without an explicit closing copy of the start', () => {
    expect(anchorCount(outline)).toBe(4);
    expect(anchorCount(speck)).toBe(4);
  });
  it('removes a whole sub-path when every one of its nodes is picked', () => {
    const next = deleteNodes([outline, speck], all(1, speck));
    expect(next).toEqual([outline]);
  });
  it('removes a sub-path that would be left with a single node', () => {
    const next = deleteNodes([outline, speck], all(1, speck).slice(1));
    expect(next).toEqual([outline]);
  });
  it('removes the picked nodes of a sub-path that keeps two or more', () => {
    const next = deleteNodes([outline, speck], all(1, speck).slice(2));
    expect(next[0]).toBe(outline);
    expect(anchorCount(next[1])).toBe(2);
    expect(next[1].start).toEqual({ x: 5, y: 4 });
  });
  it('can remove every path', () => {
    expect(deleteNodes([outline, speck], [...all(0, outline), ...all(1, speck)])).toEqual([]);
  });
  it('returns the same paths when nothing valid is picked', () => {
    const paths = [outline];
    expect(deleteNodes(paths, [])).toBe(paths);
    expect(deleteNodes(paths, [{ path: 0, index: 0, control: 'c1' }])).toBe(paths);
    expect(deleteNodes(paths, [{ path: 3, index: 0 }])).toBe(paths);
    expect(deleteNodes(paths, [{ path: 0, index: 3 }])).toBe(paths);
  });
});

import { moveGroup, moveNodes } from '../../../src/app/canvas/node-edit';
import type { Mat2D } from 'libopenlaser/geometry';
describe('moving several nodes as a group', () => {
  // A closed cubic speck, explicitly closed: every anchor owns one incoming and one outgoing handle.
  const speck: PathData = {
    start: { x: 5, y: 4 },
    closed: true,
    segments: [
      { type: 'C', c1: { x: 5.5, y: 4 }, c2: { x: 6, y: 4.5 }, to: { x: 6, y: 5 } },
      { type: 'C', c1: { x: 6, y: 5.5 }, c2: { x: 5.5, y: 6 }, to: { x: 5, y: 6 } },
      { type: 'C', c1: { x: 4.5, y: 6 }, c2: { x: 4, y: 5.5 }, to: { x: 4, y: 5 } },
      { type: 'C', c1: { x: 4, y: 4.5 }, c2: { x: 4.5, y: 4 }, to: { x: 5, y: 4 } },
    ],
  };
  const square: PathData = {
    start: { x: 0, y: 0 },
    closed: true,
    segments: [
      { type: 'L', to: { x: 10, y: 0 } },
      { type: 'L', to: { x: 10, y: 10 } },
      { type: 'L', to: { x: 0, y: 10 } },
    ],
  };
  const shift = (v: { x: number; y: number }, dx: number, dy: number) => ({ x: v.x + dx, y: v.y + dy });

  it('moves every picked anchor by the same distance and leaves the rest', () => {
    const [next] = moveNodes(
      [square],
      [
        { path: 0, index: 0 },
        { path: 0, index: 1 },
      ],
      { x: 3, y: -2 },
    );
    expect(next.start).toEqual({ x: 0, y: 0 });
    expect(next.segments[0].to).toEqual({ x: 13, y: -2 });
    expect(next.segments[1].to).toEqual({ x: 13, y: 8 });
    expect(next.segments[2].to).toEqual({ x: 0, y: 10 });
    expect(square.segments[0].to).toEqual({ x: 10, y: 0 });
  });

  it('carries each handle with its own anchor exactly once, including the closing anchor', () => {
    // Every anchor picked: the whole speck must translate rigidly.
    const all = [-1, 0, 1, 2].map((index) => ({ path: 0, index }));
    const [next] = moveNodes([speck], all, { x: 2, y: 1 });
    expect(next.start).toEqual(shift(speck.start, 2, 1));
    next.segments.forEach((s, i) => {
      const o = speck.segments[i];
      if (s.type !== 'C' || o.type !== 'C') throw new Error('Expected cubic segments');
      expect(s.to).toEqual(shift(o.to, 2, 1));
      expect(s.c1).toEqual(shift(o.c1, 2, 1));
      expect(s.c2).toEqual(shift(o.c2, 2, 1));
    });
    // The explicit closing copy still matches the start.
    expect(next.segments.at(-1)!.to).toEqual(next.start);
  });

  it('ignores curve handles and unknown nodes, and returns the paths unchanged when nothing moves', () => {
    const paths = [speck];
    expect(moveNodes(paths, [], { x: 1, y: 1 })).toBe(paths);
    expect(moveNodes(paths, [{ path: 0, index: 0, control: 'c1' }], { x: 1, y: 1 })).toBe(paths);
    expect(moveNodes(paths, [{ path: 4, index: 0 }], { x: 1, y: 1 })).toBe(paths);
  });

  it('moves picks on several objects the same distance on the bed, whatever their transforms', () => {
    const plain: Mat2D = [1, 0, 0, 1, 50, 50];
    // Scaled ×2 and turned 90°: a bed move of (4, 0) is (0, -2) in its own space.
    const turned: Mat2D = [0, 2, -2, 0, 20, 20];
    const moved = moveGroup(
      [
        { id: 'a', paths: [square], transform: plain, nodes: [{ path: 0, index: 0 }] },
        { id: 'b', paths: [square], transform: turned, nodes: [{ path: 0, index: 1 }] },
        { id: 'c', paths: [square], transform: [0, 0, 0, 0, 0, 0], nodes: [{ path: 0, index: 0 }] },
      ],
      { x: 4, y: 0 },
    );
    expect(moved.get('a')![0].segments[0].to).toEqual({ x: 14, y: 0 });
    const b = moved.get('b')![0].segments[1].to;
    expect(b.x).toBeCloseTo(10);
    expect(b.y).toBeCloseTo(8);
    // A flattened object cannot be edited by its nodes; it is skipped.
    expect(moved.has('c')).toBe(false);
  });
});

import fc from 'fast-check';
import { flattenPath, signedArea } from 'libopenlaser/geometry';
import { anchorsAt, joinNodes } from '../../../src/app/canvas/node-edit';
describe('joining nodes', () => {
  type Segment = PathData['segments'][number];
  const pt = (x: number, y: number) => ({ x, y });
  const line = (x: number, y: number): Segment => ({ type: 'L', to: pt(x, y) });
  const key = (points: { x: number; y: number }[]) => {
    const forward = points.map((p) => `${p.x},${p.y}`).join(' ');
    const back = [...points]
      .reverse()
      .map((p) => `${p.x},${p.y}`)
      .join(' ');
    return forward < back ? forward : back;
  };
  /** Every piece of line the paths draw, either way round, closing lines included. */
  const drawn = (paths: PathData[]) =>
    new Set(
      paths.flatMap((p) => {
        const last = p.segments.at(-1)?.to ?? p.start;
        const closing = p.closed && (last.x !== p.start.x || last.y !== p.start.y);
        let from = p.start;
        return [...p.segments, ...(closing ? [{ type: 'L' as const, to: p.start }] : [])].flatMap((s) => {
          const points = s.type === 'L' ? [from, s.to] : [from, s.c1, s.c2, s.to];
          const still = s.type === 'L' && from.x === s.to.x && from.y === s.to.y;
          from = s.to;
          return still ? [] : [key(points)];
        });
      }),
    );
  const area = (p: PathData) => Math.abs(signedArea(flattenPath(p).points));
  const node = (path: number, index: number) => ({ path, index });

  // A closed outline round a leg that hangs down from the top edge and stops short of the floor,
  // like a figure's leg in a traced emblem. The leg's left foot is (4, 3); below it on the floor is
  // a node at (4, 0).
  const legged: PathData = {
    start: pt(0, 0),
    closed: true,
    segments: [
      line(4, 0),
      line(10, 0),
      line(10, 10),
      line(6, 10),
      line(6, 3),
      line(4, 3),
      line(4, 10),
      line(0, 10),
    ],
  };
  const foot = node(0, 5);
  const floor = node(0, 0);

  it('joins a closed outline to itself by splitting it into two closed outlines that share the line', () => {
    const paths = joinNodes([legged], foot, floor);
    expect(paths).toEqual([
      {
        start: pt(4, 0),
        closed: true,
        segments: [line(10, 0), line(10, 10), line(6, 10), line(6, 3), line(4, 3)],
      },
      { start: pt(4, 3), closed: true, segments: [line(4, 10), line(0, 10), line(0, 0), line(4, 0)] },
    ]);
    // Nothing drawn is lost, the only thing added is the line from the foot to the floor, and the
    // two halves fill exactly what the outline filled.
    expect(drawn(paths)).toEqual(new Set([...drawn([legged]), key([pt(4, 3), pt(4, 0)])]));
    expect(area(paths[0]) + area(paths[1])).toBeCloseTo(area(legged), 9);
    expect(legged.segments).toHaveLength(8);
  });

  it('picks every copy of the joined nodes', () => {
    const paths = joinNodes([legged], floor, foot);
    expect(anchorsAt(paths, [pt(4, 0), pt(4, 3)])).toEqual([
      node(0, -1),
      node(0, 4),
      node(1, -1),
      node(1, 3),
    ]);
  });

  it('closes an open path when its two ends are joined, merging them when they meet', () => {
    const open: PathData = { start: pt(0, 0), closed: false, segments: [line(10, 0), line(10, 10)] };
    expect(joinNodes([open], node(0, 1), node(0, -1))).toEqual([{ ...open, closed: true }]);
    const around: PathData = { ...open, segments: [...open.segments, line(0, 0)] };
    const [closed] = joinNodes([around], node(0, -1), node(0, 2));
    expect(closed).toEqual({ ...around, closed: true });
    expect(pathNodes([closed]).filter((n) => !n.control)).toHaveLength(3);
  });

  it('closes the loop of an open path whose end comes back to its middle, leaving the rest open', () => {
    // A "6": down the stem from (0, 10), round the bowl, ending at (1, 5) beside the stem.
    const six: PathData = {
      start: pt(0, 10),
      closed: false,
      segments: [line(0, 5), line(0, 0), line(5, 0), line(5, 5), line(1, 5)],
    };
    expect(joinNodes([six], node(0, 4), node(0, 0))).toEqual([
      { start: pt(0, 10), closed: false, segments: [line(0, 5)] },
      { start: pt(0, 5), closed: true, segments: [line(0, 0), line(5, 0), line(5, 5), line(1, 5)] },
    ]);
    // Two middle nodes: the stretch between them closes, with open paths either side.
    expect(joinNodes([six], node(0, 0), node(0, 3))).toEqual([
      { start: pt(0, 10), closed: false, segments: [line(0, 5)] },
      { start: pt(0, 5), closed: true, segments: [line(0, 0), line(5, 0), line(5, 5)] },
      { start: pt(5, 5), closed: false, segments: [line(1, 5)] },
    ]);
  });

  it('leaves neighbours on a straight segment as they are, and closes a curve between them', () => {
    const paths = [legged];
    expect(joinNodes(paths, node(0, 0), node(0, 1))).toBe(paths);
    // The start and the last node are neighbours across the closing line.
    expect(joinNodes(paths, node(0, -1), node(0, 7))).toBe(paths);
    const open = [{ start: pt(0, 0), closed: false, segments: [line(5, 0), line(5, 5)] }];
    expect(joinNodes(open, node(0, -1), node(0, 0))).toBe(open);
    // The cubic test path has two anchors with a curve each way: joining them makes two D shapes.
    const [d1, d2] = joinNodes([path], node(0, -1), node(0, 0));
    expect(d1).toEqual({ start: path.start, closed: true, segments: [path.segments[0]] });
    expect(d2).toEqual({ start: path.segments[0].to, closed: true, segments: [path.segments[1]] });
  });

  it('merges two open ends into one path, walking each the right way round', () => {
    const curve: PathData = {
      start: pt(0, 0),
      closed: false,
      segments: [{ type: 'C', c1: pt(2, 4), c2: pt(8, 4), to: pt(10, 0) }],
    };
    const stroke: PathData = { start: pt(20, 0), closed: false, segments: [line(30, 0)] };
    const rest: PathData = { start: pt(50, 50), closed: true, segments: [line(60, 50), line(60, 60)] };
    // The curve's start and the stroke's end: the stroke leads, so neither is walked backwards.
    expect(joinNodes([curve, rest, stroke], node(0, -1), node(2, 0))).toEqual([
      { start: pt(20, 0), closed: false, segments: [line(30, 0), line(0, 0), ...curve.segments] },
      rest,
    ]);
    // Both starts: one must turn round. The earlier path does, its curve handles swapping over.
    expect(joinNodes([curve, rest, stroke], node(2, -1), node(0, -1))).toEqual([
      {
        start: pt(10, 0),
        closed: false,
        segments: [{ type: 'C', c1: pt(8, 4), c2: pt(2, 4), to: pt(0, 0) }, line(20, 0), line(30, 0)],
      },
      rest,
    ]);
    // Ends that meet join without a line between them.
    const meeting: PathData = { start: pt(10, 0), closed: false, segments: [line(10, 10)] };
    expect(joinNodes([curve, meeting], node(1, -1), node(0, 0))).toEqual([
      { ...curve, segments: [...curve.segments, line(10, 10)] },
    ]);
  });

  it('reaches an open end out to a node of another path, leaving that path alone', () => {
    const leg: PathData = { start: pt(0, 0), closed: false, segments: [line(5, 0)] };
    const ring: PathData = {
      start: pt(10, -5),
      closed: true,
      segments: [line(10, 5), line(20, 5), line(20, -5)],
    };
    const reached = { ...leg, segments: [line(5, 0), line(10, 5)] };
    for (const [a, b] of [
      [node(0, 0), node(1, 0)],
      [node(1, 0), node(0, 0)],
    ]) {
      const [extended, same] = joinNodes([leg, ring], a, b);
      expect(extended).toEqual(reached);
      expect(same).toBe(ring);
    }
    // An end a hair away from the node lands exactly on it.
    const near: PathData = { start: pt(0, 0), closed: false, segments: [line(10, 5 + 1e-9)] };
    expect(joinNodes([near, ring], node(0, 0), node(1, 0))[0].segments).toEqual([line(10, 5)]);
  });

  it('adds a line of its own between nodes of two closed paths, unless they already meet', () => {
    const inner: PathData = { start: pt(2, 2), closed: true, segments: [line(3, 2), line(3, 3)] };
    const outer: PathData = { start: pt(0, 0), closed: true, segments: [line(10, 0), line(10, 10)] };
    expect(joinNodes([outer, inner], node(1, 0), node(0, 0))).toEqual([
      outer,
      inner,
      { start: pt(3, 2), closed: false, segments: [line(10, 0)] },
    ]);
    const touching: PathData = { start: pt(10, 0), closed: true, segments: [line(12, 0), line(12, 2)] };
    const paths = [outer, touching];
    expect(joinNodes(paths, node(0, 0), node(1, -1))).toBe(paths);
  });

  it('refuses curve handles, unknown nodes and a node joined to itself', () => {
    const paths = [legged, path];
    expect(joinNodes(paths, node(0, 0), node(0, 0))).toBe(paths);
    expect(joinNodes(paths, { path: 1, index: 0, control: 'c1' }, node(0, 0))).toBe(paths);
    expect(joinNodes(paths, node(0, 8), node(0, 0))).toBe(paths);
    expect(joinNodes(paths, node(3, 0), node(0, 0))).toBe(paths);
  });

  it('never loses a segment, adds only the joining line, and never opens a closed path', () => {
    const point = fc.record({ x: fc.integer({ min: 0, max: 3 }), y: fc.integer({ min: 0, max: 3 }) });
    const segment = fc.oneof(
      point.map((to): Segment => ({ type: 'L', to })),
      fc.tuple(point, point, point).map(([c1, c2, to]): Segment => ({ type: 'C', c1, c2, to })),
    );
    const shape = fc.record({
      start: point,
      segments: fc.array(segment, { minLength: 1, maxLength: 6 }),
      closed: fc.boolean(),
    });
    fc.assert(
      fc.property(fc.array(shape, { minLength: 1, maxLength: 3 }), fc.nat(), fc.nat(), (paths, m, n) => {
        const anchors = pathNodes(paths).filter((a) => !a.control);
        const [a, b] = [anchors[m % anchors.length], anchors[n % anchors.length]];
        const before = structuredClone(paths);
        const after = joinNodes(paths, a, b);
        expect(paths).toEqual(before);
        if (after === paths) return;
        const chord = key([a.point, b.point]);
        const was = drawn(paths);
        const now = drawn(after);
        for (const k of was) expect(now.has(k), `kept ${k}`).toBe(true);
        for (const k of now)
          expect(was.has(k) || k === chord, `added only the joining line, not ${k}`).toBe(true);
        const closedNow = drawn(after.filter((p) => p.closed));
        for (const k of drawn(paths.filter((p) => p.closed)))
          expect(closedNow.has(k), `${k} closed`).toBe(true);
        for (const p of after) expect(p.segments.length).toBeGreaterThan(0);
      }),
      { numRuns: 2000 },
    );
  });
});
