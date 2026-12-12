/**
 * Finding the move the head is on while a job streams. GRBL acknowledges a line once it is in the
 * planner, so the acknowledged count runs ahead of the head by up to a planner's worth of moves.
 * Once every line is acknowledged the count stops while the planner still drains, so the head's
 * reported position is matched against the moves GRBL holds to keep following it.
 */
import type { MoveList } from 'libopenlaser/cam';
import type { Vec2 } from 'libopenlaser/geometry';

/**
 * How far off a move the reported head may be and still be on it, mm. Covers a step of a coarse
 * machine either side of the line, and the 0.001 mm the report and the G-code round to.
 */
export const HEAD_TOLERANCE = 0.05;

/** How many moves come from lines before `line` (moves are in line order). */
export function movesBefore(moves: MoveList, line: number): number {
  let lo = 0;
  let hi = moves.count;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (moves.line[mid] < line) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * First move from `from` up to (not including) `end` that runs through `head`, or -1. The earliest
 * match is taken, so a pass that retraces the one before can only be counted late, never early.
 * `start` is where the head stood when the job began: GRBL runs the first move from there, not from
 * the origin the G-code parser assumes, so a head on that first travel is not taken for a later move
 * it happens to cross.
 */
export function moveAtHead(
  moves: MoveList,
  from: number,
  end: number,
  head: Vec2,
  start: Vec2 | null = null,
  tolerance = HEAD_TOLERANCE,
): number {
  const c = moves.coords;
  const last = Math.min(end, moves.count);
  for (let i = Math.max(0, from); i < last; i++) {
    const k = i * 4;
    const x0 = i === 0 && start ? start.x : c[k];
    const y0 = i === 0 && start ? start.y : c[k + 1];
    if (distanceToSegment(head.x, head.y, x0, y0, c[k + 2], c[k + 3]) <= tolerance) return i;
  }
  return -1;
}

function distanceToSegment(px: number, py: number, x0: number, y0: number, x1: number, y1: number): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const length2 = dx * dx + dy * dy;
  const t = length2 > 0 ? Math.min(1, Math.max(0, ((px - x0) * dx + (py - y0) * dy) / length2)) : 0;
  return Math.hypot(px - (x0 + t * dx), py - (y0 + t * dy));
}
