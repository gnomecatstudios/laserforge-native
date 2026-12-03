import { describe, expect, it } from 'vitest';
import { compileJob } from 'libopenlaser/cam';
import { multiply, rotation, translation } from 'libopenlaser/geometry';
import { parseGcode } from 'libopenlaser/import';
import { buildFrameGcode } from 'libopenlaser/machine';
import type { JobSettings, Project } from 'libopenlaser/project';
import { planFrame, selectionCoords, type FrameJob } from '../../../src/app/lib/frame-plan';
import {
  circlePath,
  compileInput,
  imageObject,
  layer,
  profile,
  project,
  rectPath,
  vectorObject,
} from '../../../packages/libopenlaser/test/unit/cam/fixtures';

const machine = profile();

/** The job as the CAM worker hands it to Frame. */
function compiled(p: Project): FrameJob {
  const plan = compileJob(compileInput(p, { profile: machine, machinePosition: { x: 0, y: 0 } }));
  const moves = parseGcode(plan.gcode.join('\n'), { maxS: machine.maxS, yAxis: plan.yAxis });
  return { bounds: plan.bounds, moves, offset: plan.offset, yAxis: plan.yAxis };
}

/** The points a frame visits, in order. */
function visits(lines: string[]): { x: number; y: number }[] {
  return lines
    .filter((l) => /^G[01] /.test(l))
    .map((l) => ({ x: Number(/X(-?[\d.]+)/.exec(l)![1]), y: Number(/[YA](-?[\d.]+)/.exec(l)![1]) }));
}

function lines(plan: ReturnType<typeof planFrame>): string[] {
  if ('error' in plan) throw new Error(plan.error);
  return plan.lines;
}

const twoParts = (settings: Partial<JobSettings> = {}) =>
  project(
    [layer({ id: 'cut' })],
    [
      vectorObject('left', 'cut', [rectPath(10, 10, 20, 20)]),
      vectorObject('right', 'cut', [circlePath(150, 60, 25)]),
    ],
    settings,
  );

describe('planFrame', () => {
  it('frames the whole job as its box, as before', () => {
    const job = compiled(twoParts());
    const plan = planFrame(job, machine, 'box', null);
    expect(plan).toEqual({ lines: buildFrameGcode(job.bounds!, machine, null), wholeJob: true });
  });

  it('traces the outline of a round job instead of its corners', () => {
    const job = compiled(
      project([layer({ id: 'cut' })], [vectorObject('c', 'cut', [circlePath(80, 80, 30)])]),
    );
    const points = visits(lines(planFrame(job, machine, 'outline', null)));
    expect(points.length).toBeGreaterThan(12);
    // Every corner of the frame sits on the circle; the box's corners are 42 mm from its centre.
    for (const p of points) expect(Math.hypot(p.x - 80, p.y - 80)).toBeLessThan(30.2);
    expect(points[0]).toEqual(points[points.length - 1]);
  });

  it('frames only the selected objects, and not as the whole job', () => {
    const p = twoParts();
    const plan = planFrame(compiled(p), machine, 'box', { project: p, ids: new Set(['left']) });
    expect(plan).toMatchObject({ wholeJob: false });
    const points = visits(lines(plan));
    expect(Math.min(...points.map((q) => q.x))).toBeCloseTo(10, 3);
    expect(Math.max(...points.map((q) => q.x))).toBeCloseTo(30, 3);
    expect(Math.max(...points.map((q) => q.y))).toBeCloseTo(30, 3);
  });

  it('frames the selection where the job burns it from a user origin', () => {
    const p = twoParts({ origin: 'user-origin', anchor: 'bl', userOrigin: { x: 100, y: 200 } });
    const job = compiled(p);
    expect(job.offset).toEqual({ x: 90, y: 190 });
    const points = visits(lines(planFrame(job, machine, 'box', { project: p, ids: new Set(['left']) })));
    expect(Math.min(...points.map((q) => q.x))).toBeCloseTo(100, 3);
    expect(Math.min(...points.map((q) => q.y))).toBeCloseTo(200, 3);
    // Inside the job's own bounds.
    for (const q of points) {
      expect(q.x).toBeGreaterThanOrEqual(job.bounds!.minX - 0.01);
      expect(q.y).toBeLessThanOrEqual(job.bounds!.maxY + 0.01);
    }
  });

  it('traces the outline of a selected rotated image through its four corners', () => {
    const p = project(
      [layer({ id: 'cut' }), layer({ id: 'img', mode: 'image' })],
      [
        vectorObject('box', 'cut', [rectPath(0, 0, 300, 300)]),
        imageObject('photo', 'img', 'asset', 40, 20, multiply(translation(100, 100), rotation(45))),
      ],
    );
    const job = compiled({ ...p, layers: [layer({ id: 'cut' })] });
    const points = visits(lines(planFrame(job, machine, 'outline', { project: p, ids: new Set(['photo']) })));
    expect(points).toHaveLength(5);
    expect(points[0]).toEqual(points[4]);
  });

  it('says so when nothing selected burns', () => {
    const p = project(
      [layer({ id: 'cut' }), layer({ id: 'off', output: false })],
      [
        vectorObject('a', 'cut', [rectPath(0, 0, 10, 10)]),
        vectorObject('b', 'off', [rectPath(50, 50, 10, 10)]),
      ],
    );
    const plan = planFrame(compiled(p), machine, 'outline', { project: p, ids: new Set(['b']) });
    expect(plan).toEqual({ error: expect.stringMatching(/Nothing selected burns/) });
  });

  it('refuses a frame that would leave the bed, so the head never runs into the frame', () => {
    const p = project([layer({ id: 'cut' })], [vectorObject('edge', 'cut', [rectPath(380, 10, 40, 20)])]);
    const plan = planFrame(compiled(p), machine, 'box', null);
    expect(plan).toEqual({
      error:
        'The frame goes outside the 400 × 400 mm bed (X 380..420, Y 10..30 mm). Move the design onto the bed, then frame again.',
    });
    expect(planFrame(compiled(p), machine, 'outline', null)).toEqual(plan);
  });

  it('checks a selection frame on its own, against the work area it is given', () => {
    const p = project(
      [layer({ id: 'cut' })],
      [
        vectorObject('inside', 'cut', [rectPath(10, 10, 20, 20)]),
        vectorObject('outside', 'cut', [rectPath(380, 10, 40, 20)]),
      ],
    );
    const job = compiled(p);
    expect(lines(planFrame(job, machine, 'box', { project: p, ids: new Set(['inside']) }))).not.toEqual([]);
    expect(planFrame(job, machine, 'box', { project: p, ids: new Set(['outside']) })).toEqual({
      error: expect.stringMatching(/^The frame goes outside the 400 × 400 mm bed/),
    });
    // A smaller work area, such as a fitted slide's: the same part no longer fits.
    const small = { width: 25, height: 25 };
    expect(planFrame(job, machine, 'box', { project: p, ids: new Set(['inside']) }, small)).toEqual({
      error: expect.stringMatching(
        /^The frame goes outside the 25 × 25 mm bed \(X 10\.\.30, Y 10\.\.30 mm\)/,
      ),
    });
  });

  it('has nothing to frame for an empty job', () => {
    const p = project([layer({ id: 'cut' })], []);
    expect(planFrame(compiled(p), machine, 'box', null)).toEqual({ error: 'Nothing to frame yet.' });
  });
});

describe('selectionCoords', () => {
  it('leaves out hidden objects and moves the rest by the offset', () => {
    const p = project(
      [layer({ id: 'cut' })],
      [
        vectorObject('a', 'cut', [rectPath(0, 0, 10, 10)]),
        { ...vectorObject('hidden', 'cut', [rectPath(90, 90, 10, 10)]), visible: false },
      ],
    );
    const coords = selectionCoords(p, new Set(['a', 'hidden']), { x: 5, y: -5 });
    expect(Math.max(...coords.filter((_, i) => i % 2 === 0))).toBe(15);
    expect(Math.min(...coords.filter((_, i) => i % 2 === 1))).toBe(-5);
  });
});
