import { describe, expect, it } from 'vitest';
import {
  burnsThrough,
  deepestMm,
  depthLimit,
  fallsShort,
  holdsMaxDepth,
  maxDepthFor,
} from '../../../src/app/lib/depth-material';
import {
  defaultPreferences,
  NO_DEPTH_MATERIAL,
  normalizeDepthMaterial,
  normalizePreferences,
  type DepthMaterial,
} from '$lib/storage/preferences';

const material = (patch: Partial<DepthMaterial>): DepthMaterial => ({ ...NO_DEPTH_MATERIAL, ...patch });

describe('depth material', () => {
  it('turns the max depth into the depth limit once full power depth is measured', () => {
    const board = material({ thicknessMm: 6, maxDepthMm: 1.5, fullDepthMm: 3 });
    expect(holdsMaxDepth(board)).toBe(true);
    expect(depthLimit(board, 100)).toBe(50);
    // The limit set by hand gives way to the max depth.
    expect(depthLimit(board, 20)).toBe(50);
    expect(deepestMm(board, depthLimit(board, 100))).toBe(1.5);
  });

  it('uses the limit set by hand until both lengths are known', () => {
    expect(depthLimit(NO_DEPTH_MATERIAL, 40)).toBe(40);
    expect(depthLimit(material({ maxDepthMm: 2 }), 40)).toBe(40);
    expect(depthLimit(material({ fullDepthMm: 4 }), 40)).toBe(40);
    expect(depthLimit(NO_DEPTH_MATERIAL, Number.NaN)).toBe(100);
    expect(depthLimit(NO_DEPTH_MATERIAL, 0)).toBe(1);
  });

  it('caps the limit at full depth when full power burns less deep than the max depth', () => {
    const shallow = material({ maxDepthMm: 3, fullDepthMm: 2 });
    expect(depthLimit(shallow, 100)).toBe(100);
    expect(fallsShort(shallow)).toBe(true);
    expect(deepestMm(shallow, 100)).toBe(2);
    expect(fallsShort(material({ maxDepthMm: 1, fullDepthMm: 2 }))).toBe(false);
    expect(fallsShort(material({ maxDepthMm: 3 }))).toBe(false);
  });

  it('gives the max depth for a limit, and back', () => {
    const board = material({ fullDepthMm: 2.4 });
    expect(maxDepthFor(board, 25)).toBeCloseTo(0.6, 10);
    expect(depthLimit({ ...board, maxDepthMm: maxDepthFor(board, 25) }, 100)).toBeCloseTo(25, 10);
    expect(maxDepthFor(board, 500)).toBeCloseTo(2.4, 10);
  });

  it('knows the deepest point from full power depth, else from the max depth asked for', () => {
    expect(deepestMm(NO_DEPTH_MATERIAL, 50)).toBeNull();
    expect(deepestMm(material({ maxDepthMm: 1.2 }), 100)).toBe(1.2);
    expect(deepestMm(material({ fullDepthMm: 4 }), 25)).toBe(1);
  });

  it('warns when the deepest point comes within a tenth of the back', () => {
    expect(burnsThrough(material({ thicknessMm: 3, maxDepthMm: 2.7 }), 100)).toBe(true);
    expect(burnsThrough(material({ thicknessMm: 3, maxDepthMm: 2.6 }), 100)).toBe(false);
    // Unlimited full power through a thin board.
    expect(burnsThrough(material({ thicknessMm: 3, fullDepthMm: 4 }), 100)).toBe(true);
    expect(burnsThrough(material({ thicknessMm: 3, fullDepthMm: 4, maxDepthMm: 1 }), 25)).toBe(false);
    // Nothing to compare without a thickness or a depth.
    expect(burnsThrough(material({ maxDepthMm: 9 }), 100)).toBe(false);
    expect(burnsThrough(material({ thicknessMm: 3 }), 100)).toBe(false);
  });
});

describe('remembering the depth material', () => {
  it('starts with nothing set', () => {
    expect(defaultPreferences().depthMaterial).toEqual(NO_DEPTH_MATERIAL);
    expect(normalizePreferences({ theme: 'dark' }).depthMaterial).toEqual(NO_DEPTH_MATERIAL);
  });

  it('keeps stored lengths in range and drops anything else', () => {
    const stored = { thicknessMm: 6, maxDepthMm: 1.5, fullDepthMm: 2 };
    expect(normalizePreferences({ depthMaterial: stored }).depthMaterial).toEqual(stored);
    expect(normalizeDepthMaterial({ thicknessMm: -2, maxDepthMm: 'deep', fullDepthMm: 900 })).toEqual({
      thicknessMm: 0,
      maxDepthMm: 0,
      fullDepthMm: 50,
    });
    expect(normalizeDepthMaterial(null)).toEqual(NO_DEPTH_MATERIAL);
    expect(normalizeDepthMaterial({ thicknessMm: Number.POSITIVE_INFINITY })).toEqual(NO_DEPTH_MATERIAL);
  });
});
