import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { gridStep, majorGridStep, snapEdge, snapHandle, snapPoint, snapValue } from '$app/canvas/grid';
import { snapMove } from '$app/canvas/guides';
import type { Rect } from 'libopenlaser/geometry';
import {
  DEFAULT_GRID_MM,
  MAX_GRID_MM,
  MIN_GRID_MM,
  defaultPreferences,
  normalizePreferences,
} from '$lib/storage/preferences';

const rect = (minX: number, minY: number, w: number, h: number): Rect => ({
  minX,
  minY,
  maxX: minX + w,
  maxY: minY + h,
});

describe('grid step', () => {
  const on = { snapToGrid: true, gridSpacingMm: 5 };

  it('is the spacing while snapping is on, and 0 when off or with Alt held', () => {
    expect(gridStep(on)).toBe(5);
    expect(gridStep(on, { altKey: false })).toBe(5);
    expect(gridStep(on, { altKey: true })).toBe(0);
    expect(gridStep({ ...on, snapToGrid: false })).toBe(0);
    expect(gridStep({ ...on, gridSpacingMm: 0 })).toBe(0);
  });
});

describe('snapping points', () => {
  it('rounds to the nearest grid line, measured from the bed origin', () => {
    expect(snapValue(14.9, 10)).toBe(10);
    expect(snapValue(15.1, 10)).toBe(20);
    expect(snapValue(-3, 10)).toBe(-0);
    expect(snapValue(-6, 10)).toBe(-10);
    expect(snapPoint({ x: 12.4, y: 37.6 }, 5)).toEqual({ x: 10, y: 40 });
  });

  it('leaves values alone with a step of 0', () => {
    expect(snapValue(12.34, 0)).toBe(12.34);
    const p = { x: 1.5, y: 2.5 };
    expect(snapPoint(p, 0)).toBe(p);
  });

  it('keeps tidy decimals for fine and inch grids', () => {
    expect(snapValue(0.31, 0.1)).toBe(0.3);
    expect(snapValue(19, 6.35)).toBe(19.05);
  });

  it('always lands within half a step, on a multiple of the step', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -2000, max: 2000, noNaN: true }),
        fc.constantFrom(0.1, 0.5, 1, 2.5, 6.35, 10, 25.4),
        (value, step) => {
          const snapped = snapValue(value, step);
          expect(Math.abs(snapped - value)).toBeLessThanOrEqual(step / 2 + 1e-6);
          const k = snapped / step;
          expect(Math.abs(k - Math.round(k))).toBeLessThan(1e-6);
        },
      ),
    );
  });
});

describe('snapping a dragged edge', () => {
  it('lands on the nearest grid line', () => {
    expect(snapEdge(47, 0, 10)).toBe(50);
    expect(snapEdge(43, 0, 10)).toBe(40);
    expect(snapEdge(-43, 0, 10)).toBe(-40);
  });

  it('never collapses onto the pivot: near it, the edge waits a step away', () => {
    expect(snapEdge(4, 0, 10)).toBe(10);
    expect(snapEdge(0.1, 0, 10)).toBe(10);
    expect(snapEdge(-2, 0, 10)).toBe(-10);
    // A pivot a hair off a grid line counts as on it.
    expect(snapEdge(23, 20 - 1e-12, 10)).toBe(30);
    expect(snapEdge(17, 20 + 1e-12, 10)).toBe(10);
  });

  it('never flips the selection across an off-grid pivot', () => {
    // Pivot at 3: the nearest line to 4 is 0, past the pivot, so the edge goes to 10.
    expect(snapEdge(4, 3, 10)).toBe(10);
    expect(snapEdge(2, 3, 10)).toBe(0);
    expect(snapEdge(1, 3, 10)).toBe(0);
  });

  it('keeps the edge on the dragged side of the pivot, off the pivot, within a step', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -500, max: 500, noNaN: true }),
        fc.double({ min: -500, max: 500, noNaN: true }),
        fc.constantFrom(0.5, 1, 6.35, 10),
        (raw, pivot, step) => {
          fc.pre(Math.abs(raw - pivot) > 1e-9);
          const edge = snapEdge(raw, pivot, step);
          expect(Math.sign(edge - pivot)).toBe(Math.sign(raw - pivot));
          expect(Math.abs(edge - raw)).toBeLessThanOrEqual(step + 1e-6);
        },
      ),
    );
  });

  it('a side handle snaps only the edge it moves', () => {
    const pivot = { x: 0, y: 0 };
    expect(snapHandle('e', pivot, { x: 47, y: 13 }, 10)).toEqual({ x: 50, y: 13 });
    expect(snapHandle('n', pivot, { x: 47, y: 13 }, 10)).toEqual({ x: 47, y: 10 });
    expect(snapHandle('ne', pivot, { x: 47, y: 13 }, 10)).toEqual({ x: 50, y: 10 });
  });
});

describe('major grid lines', () => {
  it('fall every fifth line, or every inch on a grid in fractions of an inch', () => {
    expect(majorGridStep(10)).toBe(50);
    expect(majorGridStep(1)).toBe(5);
    expect(majorGridStep(25.4 / 4)).toBe(25.4);
    expect(majorGridStep(25.4 / 16)).toBe(25.4);
    expect(majorGridStep(25.4)).toBeCloseTo(127);
  });
});

describe('moving on the grid', () => {
  const grid = { step: 10, anchor: 'bl' as const };

  it('puts the anchor on the nearest grid intersection', () => {
    const snap = snapMove(rect(13, 26, 23, 7), [], 2, {}, grid);
    expect(snap.dx).toBeCloseTo(-3);
    expect(snap.dy).toBeCloseTo(4);
  });

  it('follows the 9-point anchor', () => {
    // Centre (24.5, 29.5) → (20, 30); top right (36, 33) → (40, 30).
    const centre = snapMove(rect(13, 26, 23, 7), [], 2, {}, { step: 10, anchor: 'c' });
    expect([centre.dx, centre.dy]).toEqual([expect.closeTo(-4.5), expect.closeTo(0.5)]);
    const topRight = snapMove(rect(13, 26, 23, 7), [], 2, {}, { step: 10, anchor: 'tr' });
    expect([topRight.dx, topRight.dy]).toEqual([expect.closeTo(4), expect.closeTo(-3)]);
  });

  it('is not pulled off the grid by nearby objects, but shows what it lines up with', () => {
    // Another object's left edge at 101 is within tolerance of 100.5; the grid wins.
    const snap = snapMove(rect(100.5, 0, 20, 20), [rect(101, 50, 10, 10)], 2, {}, grid);
    expect(snap.dx).toBeCloseTo(-0.5);
    expect(snap.guides).toEqual([]);
    // Landing on 100 lines up exactly with an object there: guides show its left edge meeting
    // the other's left edge, and its centre the other's right edge.
    const aligned = snapMove(rect(101, 0, 20, 20), [rect(100, 50, 10, 10)], 2, {}, grid);
    expect(aligned.dx).toBeCloseTo(-1);
    expect(aligned.guides).toEqual([
      { axis: 'x', at: 100, from: 0, to: 60 },
      { axis: 'x', at: 110, from: 0, to: 60 },
    ]);
  });

  it('leaves an axis Shift has locked where it is', () => {
    const snap = snapMove(rect(13, 26, 5, 5), [], 2, { y: true }, grid);
    expect(snap.dx).toBeCloseTo(-3);
    expect(snap.dy).toBe(0);
  });

  it('with a step of 0 snaps to objects as before', () => {
    const other = rect(100, 100, 50, 20);
    expect(snapMove(rect(101.5, 10, 30, 30), [other], 2, {}, { step: 0, anchor: 'bl' })).toEqual(
      snapMove(rect(101.5, 10, 30, 30), [other], 2),
    );
  });
});

describe('grid preferences', () => {
  it('start with snapping off on the 10 mm grid the bed has always shown', () => {
    expect(defaultPreferences()).toMatchObject({ snapToGrid: false, gridSpacingMm: DEFAULT_GRID_MM });
    expect(DEFAULT_GRID_MM).toBe(10);
    // Preferences saved before snapping existed.
    expect(normalizePreferences({ theme: 'dark' })).toMatchObject({ snapToGrid: false, gridSpacingMm: 10 });
  });

  it('keep stored values, holding the spacing to its range', () => {
    expect(normalizePreferences({ snapToGrid: true, gridSpacingMm: 6.35 })).toMatchObject({
      snapToGrid: true,
      gridSpacingMm: 6.35,
    });
    expect(normalizePreferences({ gridSpacingMm: 0.01 }).gridSpacingMm).toBe(MIN_GRID_MM);
    expect(normalizePreferences({ gridSpacingMm: 5000 }).gridSpacingMm).toBe(MAX_GRID_MM);
  });

  it('fall back to the defaults for anything else', () => {
    for (const gridSpacingMm of [0, -5, NaN, Infinity, '10', null])
      expect(normalizePreferences({ gridSpacingMm }).gridSpacingMm).toBe(DEFAULT_GRID_MM);
    expect(normalizePreferences({ snapToGrid: 'yes' }).snapToGrid).toBe(false);
  });
});
