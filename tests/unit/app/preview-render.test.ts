import { describe, expect, it } from 'vitest';
import {
  bucketOf,
  headAt,
  layerProgress,
  layerSpans,
  layerSteps,
  mix,
  moveIndexForLine,
  POWER_BUCKETS,
} from '$app/canvas/preview-render';
import type { MoveList } from 'libopenlaser/cam';

function moves(lines: number[]): MoveList {
  const count = lines.length;
  const coords = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) coords.set([i, 0, i + 1, 0], i * 4);
  return {
    count,
    coords,
    power: new Float32Array(count),
    rapid: new Uint8Array(count),
    line: Uint32Array.from(lines),
    lineCount: Math.max(0, ...lines) + 1,
    bounds: null,
    burnBounds: null,
  };
}

describe('preview helpers', () => {
  it('buckets power into shades', () => {
    expect(bucketOf(0.01)).toBe(0);
    expect(bucketOf(1)).toBe(POWER_BUCKETS - 1);
    expect(bucketOf(0.5)).toBe(Math.ceil(0.5 * POWER_BUCKETS) - 1);
  });

  it('finds the first move at or after a line', () => {
    const m = moves([3, 4, 4, 7, 9]);
    expect(moveIndexForLine(m, 0)).toBe(0);
    expect(moveIndexForLine(m, 4)).toBe(1);
    expect(moveIndexForLine(m, 5)).toBe(3);
    expect(moveIndexForLine(m, 100)).toBe(5);
  });

  it('reports the head position after n moves', () => {
    const m = moves([0, 1, 2]);
    expect(headAt(m, 0)).toBeNull();
    expect(headAt(m, 2)).toEqual({ x: 2, y: 0 });
    expect(headAt(m, 99)).toEqual({ x: 3, y: 0 });
  });

  it('mixes colors', () => {
    expect(mix('#000000', '#ffffff', 0.5)).toBe('rgb(128, 128, 128)');
  });
});

describe('stepping through all layers at once', () => {
  // Lines 0–1 are the header, then layer a (lines 2–5), b (6–7) and a again (8–9); line 10 ends it.
  const m = moves([2, 3, 4, 5, 6, 7, 8, 9, 10]);
  const starts = [
    { layerId: 'a', line: 2 },
    { layerId: 'b', line: 6 },
    { layerId: 'a', line: 8 },
  ];

  it('groups each layer’s moves, in the order the layers first run', () => {
    const spans = layerSpans(m, starts);
    expect(spans).toEqual([
      {
        layerId: 'a',
        ranges: [
          [0, 4],
          [6, 9],
        ],
        count: 7,
      },
      { layerId: 'b', ranges: [[4, 6]], count: 2 },
    ]);
    expect(layerSpans(m, starts)).toBe(spans);
    expect(layerSteps(spans)).toBe(7);
  });

  it('has no layers for a G-code file', () => {
    expect(layerSpans(m, [])).toEqual([]);
    expect(layerSteps([])).toBe(0);
  });

  it('draws every layer to the same share of its moves', () => {
    const spans = layerSpans(m, starts);
    expect(layerProgress(spans, 0, 7)).toEqual({ ranges: [], heads: [] });
    // Halfway: 4 of a's 7 moves (rounded) and 1 of b's 2.
    expect(layerProgress(spans, 3.5, 7)).toEqual({
      ranges: [
        [0, 4],
        [4, 5],
      ],
      heads: [4, 5],
    });
    // A layer that comes back carries on in its next stretch.
    expect(layerProgress(spans, 6, 7)).toEqual({
      ranges: [
        [0, 4],
        [4, 6],
        [6, 8],
      ],
      heads: [8, 6],
    });
    expect(layerProgress(spans, 7, 7)).toEqual({
      ranges: [
        [0, 4],
        [4, 6],
        [6, 9],
      ],
      heads: [9, 6],
    });
  });
});
