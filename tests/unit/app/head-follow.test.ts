import { describe, expect, it } from 'vitest';
import type { MoveList } from 'libopenlaser/cam';
import { moveAtHead, movesBefore } from '$app/lib/head-follow';

/** Moves from [x0, y0, x1, y1, line] rows. */
function moveList(rows: Array<[number, number, number, number, number]>): MoveList {
  return {
    count: rows.length,
    coords: Float32Array.from(rows.flatMap(([x0, y0, x1, y1]) => [x0, y0, x1, y1])),
    power: new Float32Array(rows.length),
    rapid: new Uint8Array(rows.length),
    line: Uint32Array.from(rows.map((r) => r[4])),
    lineCount: (rows.at(-1)?.[4] ?? 0) + 1,
    bounds: null,
    burnBounds: null,
  };
}

/** A 20 mm square burned `passes` times, one line per side, after a travel on line 3. */
function square(passes: number) {
  const rows: Array<[number, number, number, number, number]> = [[0, 0, 10, 10, 3]];
  let line = 4;
  for (let p = 0; p < passes; p++) {
    rows.push(
      [10, 10, 30, 10, line++],
      [30, 10, 30, 30, line++],
      [30, 30, 10, 30, line++],
      [10, 30, 10, 10, line++],
    );
  }
  return moveList(rows);
}

describe('movesBefore', () => {
  it('counts the moves of lines before a line, skipping lines that do not move', () => {
    const moves = square(2);
    expect(movesBefore(moves, 0)).toBe(0);
    // Lines 0–2 (header) move nothing; line 3 is the travel.
    expect(movesBefore(moves, 3)).toBe(0);
    expect(movesBefore(moves, 4)).toBe(1);
    expect(movesBefore(moves, 8)).toBe(5);
    expect(movesBefore(moves, 100)).toBe(moves.count);
  });
});

describe('moveAtHead', () => {
  it('finds the move the head is on', () => {
    const moves = square(1);
    expect(moveAtHead(moves, 0, moves.count, { x: 20, y: 10 })).toBe(1);
    expect(moveAtHead(moves, 0, moves.count, { x: 30, y: 22.5 })).toBe(2);
    // Within the tolerance of a coarse step.
    expect(moveAtHead(moves, 0, moves.count, { x: 30.03, y: 22.5 })).toBe(2);
    expect(moveAtHead(moves, 0, moves.count, { x: 31, y: 22.5 })).toBe(-1);
  });

  it('takes the earliest pass from where the search starts, so a retraced pass is never counted early', () => {
    const moves = square(3);
    // The same side in passes 1, 2 and 3 is moves 1, 5 and 9.
    expect(moveAtHead(moves, 0, moves.count, { x: 20, y: 10 })).toBe(1);
    expect(moveAtHead(moves, 2, moves.count, { x: 20, y: 10 })).toBe(5);
    expect(moveAtHead(moves, 6, moves.count, { x: 20, y: 10 })).toBe(9);
  });

  it('looks only at moves GRBL has taken', () => {
    const moves = square(3);
    expect(moveAtHead(moves, 2, 5, { x: 20, y: 10 })).toBe(-1);
  });

  it('runs the first move from where the head stood, not from the origin', () => {
    const moves = square(1);
    // The head travels from (40, 0) to the square's corner: on neither the parsed travel from
    // (0, 0) nor the square, and must not be taken for a side it crosses.
    const start = { x: 40, y: 0 };
    expect(moveAtHead(moves, 0, moves.count, { x: 25, y: 5 }, start)).toBe(0);
    expect(moveAtHead(moves, 0, moves.count, start, start)).toBe(0);
    // Without the start the parsed travel from the origin is used.
    expect(moveAtHead(moves, 0, moves.count, { x: 5, y: 5 })).toBe(0);
  });
});
