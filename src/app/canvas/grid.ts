/**
 * Snap to grid. The canvas grid has a line every `step` mm from the bed's origin, on both axes;
 * with Snap to grid on, drawn points, a dragged selection's anchor and a dragged edge land on it.
 * Bed coordinates, mm. A step of 0 means no snapping.
 */
import type { Vec2 } from 'libopenlaser/geometry';
import type { HandleId } from './handles';

const MM_PER_INCH = 25.4;

/** Drops float noise (3 × 0.1 = 0.30000000000000004), keeping a millionth of a millimetre. */
const tidy = (mm: number) => Math.round(mm * 1e6) / 1e6;

/** The step a pointer action snaps to: the grid spacing while Snap to grid is on and Alt is not held. */
export function gridStep(
  settings: { snapToGrid: boolean; gridSpacingMm: number },
  event?: { altKey: boolean },
): number {
  return settings.snapToGrid && !event?.altKey && settings.gridSpacingMm > 0 ? settings.gridSpacingMm : 0;
}

/** The nearest grid line to `value`. */
export function snapValue(value: number, step: number): number {
  return step > 0 ? tidy(Math.round(value / step) * step) : value;
}

/** The nearest grid intersection to `p`. */
export function snapPoint(p: Vec2, step: number): Vec2 {
  return step > 0 ? { x: snapValue(p.x, step), y: snapValue(p.y, step) } : p;
}

/**
 * Where a dragged edge lands: the grid line nearest `raw` on the same side of `pivot` (the edge
 * that stays put). Snapping never flips the selection or collapses it onto the pivot, so near the
 * pivot the edge waits on the first grid line past it.
 */
export function snapEdge(raw: number, pivot: number, step: number): number {
  if (!(step > 0)) return raw;
  const side = Math.sign(raw - pivot);
  if (side === 0) return raw;
  const nearest = snapValue(raw, step);
  if (Math.sign(nearest - pivot) === side && Math.abs(nearest - pivot) > step * 1e-6) return nearest;
  // A pivot within float noise of a grid line counts as on it, so the edge moves a whole step away.
  const k = pivot / step;
  return tidy((side > 0 ? Math.floor(k + 1e-6) + 1 : Math.ceil(k - 1e-6) - 1) * step);
}

/**
 * A scale handle's position, dragged to `current`, with the edges it moves on the grid. `pivot` is
 * the opposite handle; a side handle moves one edge, a corner two.
 */
export function snapHandle(id: Exclude<HandleId, 'rotate'>, pivot: Vec2, current: Vec2, step: number): Vec2 {
  const movesX = id !== 'n' && id !== 's';
  const movesY = id !== 'e' && id !== 'w';
  return {
    x: movesX ? snapEdge(current.x, pivot.x, step) : current.x,
    y: movesY ? snapEdge(current.y, pivot.y, step) : current.y,
  };
}

/**
 * Spacing of the grid's bolder lines. Every fifth line, as the bed's 10 mm grid has always had a
 * bolder line every 50 mm; a grid in whole fractions of an inch (1/16, 1/8, 1/4, 1/2 in) marks
 * every inch instead.
 */
export function majorGridStep(step: number): number {
  const perInch = MM_PER_INCH / step;
  const wholeFraction = perInch >= 2 && Math.abs(perInch - Math.round(perInch)) < 1e-6;
  return wholeFraction ? MM_PER_INCH : step * 5;
}
