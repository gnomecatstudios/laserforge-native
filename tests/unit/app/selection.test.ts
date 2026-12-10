import { describe, expect, it } from 'vitest';
import { apply } from 'libopenlaser/geometry';
import type { Mat2D } from 'libopenlaser/geometry';
import {
  UNSCALED,
  anchorOf,
  moveAnchorTo,
  rescaleAbout,
  resizeAbout,
  rotateAbout,
  scaleStep,
  uniformScale,
} from '$app/lib/selection';

const r = { minX: 10, minY: 20, maxX: 50, maxY: 40 };

describe('selection math', () => {
  it('finds anchor points with Y up', () => {
    expect(anchorOf(r, 'bl')).toEqual({ x: 10, y: 20 });
    expect(anchorOf(r, 'tr')).toEqual({ x: 50, y: 40 });
    expect(anchorOf(r, 'c')).toEqual({ x: 30, y: 30 });
  });

  it('moves the anchor to a position', () => {
    const m = moveAnchorTo(r, 'tl', { x: 0, y: 100 });
    expect(apply(m, { x: 10, y: 40 })).toEqual({ x: 0, y: 100 });
  });

  it('resizes about the anchor, keeping aspect when asked', () => {
    const m = resizeAbout(r, 'bl', { width: 80 }, true);
    expect(apply(m, { x: 50, y: 40 })).toEqual({ x: 90, y: 60 });
    expect(apply(m, { x: 10, y: 20 })).toEqual({ x: 10, y: 20 });
    const free = resizeAbout(r, 'bl', { width: 80 }, false);
    expect(apply(free, { x: 50, y: 40 })).toEqual({ x: 90, y: 40 });
  });

  it('rotates about the anchor', () => {
    const p = apply(rotateAbout(r, 'c', 90), { x: 50, y: 30 });
    expect(p.x).toBeCloseTo(30);
    expect(p.y).toBeCloseTo(50);
  });
});

describe('scale multipliers', () => {
  it('scales by the change in factor, about the anchor', () => {
    const double = rescaleAbout(r, 'bl', UNSCALED, { x: 2, y: 2 });
    expect(apply(double, { x: 10, y: 20 })).toEqual({ x: 10, y: 20 });
    expect(apply(double, { x: 50, y: 40 })).toEqual({ x: 90, y: 60 });
    // From 2× back to 1× halves it, so the selection returns to its size when picked.
    const back = rescaleAbout(r, 'c', { x: 2, y: 2 }, UNSCALED);
    expect(apply(back, { x: 30, y: 30 })).toEqual({ x: 30, y: 30 });
    expect(apply(back, { x: 50, y: 40 })).toEqual({ x: 40, y: 35 });
  });

  it('sets one axis from the width or height field', () => {
    expect(scaleStep(UNSCALED, 'x', 2)).toEqual({ from: UNSCALED, to: { x: 2, y: 1 } });
    expect(scaleStep({ x: 2, y: 1 }, 'y', 0.5)).toEqual({ from: { x: 2, y: 1 }, to: { x: 2, y: 0.5 } });
    const stretch = rescaleAbout(r, 'tl', UNSCALED, { x: 1.5, y: 1 });
    expect(apply(stretch, { x: 50, y: 20 })).toEqual({ x: 70, y: 20 });
  });

  it('sets both axes from the single field', () => {
    expect(scaleStep({ x: 2, y: 2 }, 'both', 3)).toEqual({ from: { x: 2, y: 2 }, to: { x: 3, y: 3 } });
    expect(uniformScale({ x: 1.5, y: 1.5 })).toBe(1.5);
  });

  it('starts the single field over at 1 once the axes were scaled apart', () => {
    expect(uniformScale({ x: 2, y: 1 })).toBe(1);
    expect(uniformScale({ x: 1, y: 0.5 })).toBe(1);
    // It scales the current size, whatever the axes were before.
    expect(scaleStep({ x: 1, y: 0.5 }, 'both', 2)).toEqual({ from: UNSCALED, to: { x: 2, y: 2 } });
    expect(scaleStep({ x: 3, y: 2 }, 'both', 2)).toEqual({ from: UNSCALED, to: { x: 2, y: 2 } });
  });
});

describe('keepsAspectByDefault', () => {
  const base = {
    id: 'x',
    layerId: 'l',
    name: 'x',
    locked: false,
    visible: true,
    transform: [1, 0, 0, 1, 0, 0] as Mat2D,
  };
  const vector = (extra: object = {}) => ({ ...base, kind: 'vector' as const, paths: [], ...extra });

  it('keeps proportions for text, images and imported art', async () => {
    const { keepsAspectByDefault } = await import('$app/lib/selection');
    expect(keepsAspectByDefault([vector()])).toBe(true);
    expect(keepsAspectByDefault([{ ...base, kind: 'image', assetId: 'a', width: 1, height: 1 }])).toBe(true);
    expect(keepsAspectByDefault([vector({ drawn: true }), vector()])).toBe(true);
  });

  it('lets drawn rectangles, ellipses and library shapes stretch', async () => {
    const { keepsAspectByDefault } = await import('$app/lib/selection');
    expect(keepsAspectByDefault([vector({ drawn: true })])).toBe(false);
    expect(keepsAspectByDefault([vector({ shape: { kind: 'star', params: {}, width: 1, height: 1 } })])).toBe(
      false,
    );
    expect(keepsAspectByDefault([])).toBe(false);
  });
});
