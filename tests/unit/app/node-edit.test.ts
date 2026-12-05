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
