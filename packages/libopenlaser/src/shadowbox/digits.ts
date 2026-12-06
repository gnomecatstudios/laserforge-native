/**
 * A tiny single-stroke font for sheet numbers: the digits, B (back panel) and S (spacer). One line
 * per stroke, so the laser scores each figure once, and no font has to load, which keeps numbering
 * working offline.
 *
 * Glyphs are drawn on a 4 × 6 grid, Y up.
 */
import type { PathData, Vec2 } from '../geometry/types';

type Stroke = Array<[number, number]>;

const GLYPHS: Record<string, Stroke[]> = {
  '0': [
    [
      [0, 1],
      [0, 5],
      [1, 6],
      [3, 6],
      [4, 5],
      [4, 1],
      [3, 0],
      [1, 0],
      [0, 1],
    ],
  ],
  '1': [
    [
      [1, 5],
      [2, 6],
      [2, 0],
    ],
    [
      [1, 0],
      [3, 0],
    ],
  ],
  '2': [
    [
      [0, 5],
      [1, 6],
      [3, 6],
      [4, 5],
      [4, 4],
      [0, 0],
      [4, 0],
    ],
  ],
  '3': [
    [
      [0, 5],
      [1, 6],
      [3, 6],
      [4, 5],
      [4, 4],
      [3, 3],
      [4, 2],
      [4, 1],
      [3, 0],
      [1, 0],
      [0, 1],
    ],
    [
      [1, 3],
      [3, 3],
    ],
  ],
  '4': [
    [
      [3, 0],
      [3, 6],
      [0, 2],
      [4, 2],
    ],
  ],
  '5': [
    [
      [4, 6],
      [0, 6],
      [0, 3],
      [3, 3],
      [4, 2],
      [4, 1],
      [3, 0],
      [1, 0],
      [0, 1],
    ],
  ],
  '6': [
    [
      [4, 5],
      [3, 6],
      [1, 6],
      [0, 5],
      [0, 1],
      [1, 0],
      [3, 0],
      [4, 1],
      [4, 2],
      [3, 3],
      [0, 3],
    ],
  ],
  '7': [
    [
      [0, 6],
      [4, 6],
      [1, 0],
    ],
  ],
  '8': [
    [
      [1, 3],
      [0, 4],
      [0, 5],
      [1, 6],
      [3, 6],
      [4, 5],
      [4, 4],
      [3, 3],
      [1, 3],
      [0, 2],
      [0, 1],
      [1, 0],
      [3, 0],
      [4, 1],
      [4, 2],
      [3, 3],
    ],
  ],
  '9': [
    [
      [0, 1],
      [1, 0],
      [3, 0],
      [4, 1],
      [4, 5],
      [3, 6],
      [1, 6],
      [0, 5],
      [0, 4],
      [1, 3],
      [4, 3],
    ],
  ],
  B: [
    [
      [0, 3],
      [3, 3],
      [4, 4],
      [4, 5],
      [3, 6],
      [0, 6],
      [0, 0],
      [3, 0],
      [4, 1],
      [4, 2],
      [3, 3],
    ],
  ],
  S: [
    [
      [4, 5],
      [3, 6],
      [1, 6],
      [0, 5],
      [0, 4],
      [1, 3],
      [3, 3],
      [4, 2],
      [4, 1],
      [3, 0],
      [1, 0],
      [0, 1],
    ],
  ],
};

/** Grid units from one glyph's start to the next. */
const ADVANCE = 5.5;

/** Characters the stroke font can draw. */
export function canDraw(text: string): boolean {
  return [...text].every((c) => c in GLYPHS || c === ' ');
}

/** Width of `text` set `height` mm tall. */
export function strokeTextWidth(text: string, height: number): number {
  const unit = height / 6;
  return Math.max(0, text.length * ADVANCE - (ADVANCE - 4)) * unit;
}

/** `text` as open stroke paths, `height` mm tall, centered on `center`. Unknown characters are skipped. */
export function strokeText(text: string, center: Vec2, height: number): PathData[] {
  const unit = height / 6;
  const left = center.x - strokeTextWidth(text, height) / 2;
  const bottom = center.y - height / 2;
  const paths: PathData[] = [];
  [...text].forEach((char, i) => {
    for (const stroke of GLYPHS[char] ?? []) {
      const pts = stroke.map(([x, y]) => ({ x: left + (i * ADVANCE + x) * unit, y: bottom + y * unit }));
      paths.push({
        closed: false,
        start: pts[0],
        segments: pts.slice(1).map((to) => ({ type: 'L' as const, to })),
      });
    }
  });
  return paths;
}
