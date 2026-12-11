import { describe, expect, it } from 'vitest';
import { compileJob } from 'libopenlaser/cam';
import { linePolylines } from 'libopenlaser/cam/vector/line';
import { fillRegion } from 'libopenlaser/cam/vector/fill';
import { burnedPaths, hasSkips, skippedPaths } from 'libopenlaser/geometry/path';
import { simplifyPath } from 'libopenlaser/geometry/simplify';
import type { PathData, Segment } from 'libopenlaser/geometry/types';
import { interpretGcode } from './gcode-interpreter';
import { compileInput, layer, project, rectPath, vectorObject } from './fixtures';

const line = (x: number, y: number): Segment => ({ type: 'L', to: { x, y } });
const skipped = (x: number, y: number): Segment => ({ type: 'L', to: { x, y }, skip: true });

/** A 10 mm square whose right-hand side (10,0)→(10,10) the laser skips. */
const gapped: PathData = {
  closed: true,
  start: { x: 0, y: 0 },
  segments: [line(10, 0), skipped(10, 10), line(0, 10), line(0, 0)],
};

describe('skipped segments', () => {
  it('split a path into what burns and what the laser leaves out', () => {
    expect(hasSkips([gapped])).toBe(true);
    expect(hasSkips([rectPath(0, 0, 1, 1)])).toBe(false);
    expect(burnedPaths([gapped])).toEqual([
      { closed: false, start: { x: 10, y: 10 }, segments: [line(0, 10), line(0, 0), line(10, 0)] },
    ]);
    expect(skippedPaths([gapped])).toEqual([
      { closed: false, start: { x: 10, y: 0 }, segments: [skipped(10, 10)] },
    ]);
    const plain = [rectPath(0, 0, 1, 1)];
    expect(burnedPaths(plain)).toBe(plain);
    expect(skippedPaths(plain)).toEqual([]);
  });

  it('count a closed path’s implicit closing line as burning, and leave an open path open', () => {
    const triangle: PathData = { closed: true, start: { x: 0, y: 0 }, segments: [skipped(4, 0), line(2, 3)] };
    expect(burnedPaths([triangle])).toEqual([
      { closed: false, start: { x: 4, y: 0 }, segments: [line(2, 3), line(0, 0)] },
    ]);
    const rail: PathData = {
      closed: false,
      start: { x: 0, y: 0 },
      segments: [line(1, 0), skipped(2, 0), line(3, 0)],
    };
    expect(burnedPaths([rail])).toEqual([
      { closed: false, start: { x: 0, y: 0 }, segments: [line(1, 0)] },
      { closed: false, start: { x: 2, y: 0 }, segments: [line(3, 0)] },
    ]);
    const all: PathData = { closed: false, start: { x: 0, y: 0 }, segments: [skipped(1, 0)] };
    expect(burnedPaths([all])).toEqual([]);
  });

  it('are left out of line layers, and the rest takes no kerf offset as an open path', () => {
    const object = vectorObject('v', 'l', [gapped]);
    expect(linePolylines([object], 0, 0.01)).toEqual([
      {
        closed: false,
        points: [
          { x: 10, y: 10 },
          { x: 0, y: 10 },
          { x: 0, y: 0 },
          { x: 10, y: 0 },
        ],
      },
    ]);
    expect(linePolylines([object], 0.2, 0.01)[0].points[0]).toEqual({ x: 10, y: 10 });
  });

  it('still fill the whole shape on fill layers', () => {
    const region = fillRegion([vectorObject('v', 'f', [gapped])], 0.01);
    expect(region.rings).toHaveLength(1);
    expect(region.openPathObjectIds).toEqual([]);
  });

  it('never burn in the job', () => {
    const plan = compileJob(compileInput(project([layer({ id: 'l' })], [vectorObject('v', 'l', [gapped])])));
    const burns = interpretGcode(plan.gcode).filter((m) => m.s > 0 && (m.x0 !== m.x1 || m.y0 !== m.y1));
    expect(burns.length).toBeGreaterThan(0);
    // No burning move runs up the right-hand side.
    for (const m of burns) expect(m.x0 === 10 && m.x1 === 10).toBe(false);
    // The other three sides burn.
    const along = (x0: number, y0: number, x1: number, y1: number) =>
      burns.some(
        (m) =>
          (m.x0 === x0 && m.y0 === y0 && m.x1 === x1 && m.y1 === y1) ||
          (m.x0 === x1 && m.y0 === y1 && m.x1 === x0 && m.y1 === y0),
      );
    expect(along(0, 0, 10, 0)).toBe(true);
    expect(along(0, 10, 0, 0)).toBe(true);
    expect(along(10, 10, 0, 10)).toBe(true);
  });

  it('simplify apart from the stretches that burn', () => {
    const rough: PathData = {
      closed: true,
      start: { x: 0, y: 0 },
      segments: [line(5, 0.01), line(10, 0), skipped(10, 5), skipped(10.01, 10), line(0, 10)],
    };
    expect(simplifyPath(rough, 0.1)).toEqual({
      closed: true,
      start: { x: 0, y: 0 },
      segments: [line(10, 0), skipped(10.01, 10), line(0, 10)],
    });
  });
});
