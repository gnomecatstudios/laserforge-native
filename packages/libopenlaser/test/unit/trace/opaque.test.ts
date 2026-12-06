import { describe, expect, it } from 'vitest';
import { flattenPaths, pathsBounds } from 'libopenlaser/geometry/path';
import { opaqueArea } from 'libopenlaser/trace/opaque';
import type { PathData } from 'libopenlaser/geometry';

/** An alpha bitmap, opaque where `inside(x, y)` holds for the pixel centre (y down from the top). */
function alpha(width: number, height: number, inside: (x: number, y: number) => boolean): Uint8Array {
  const a = new Uint8Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) a[y * width + x] = inside(x + 0.5, y + 0.5) ? 255 : 0;
  return a;
}

/** Area the paths fill even-odd, mm². */
function area(paths: PathData[]): number {
  return Math.abs(
    flattenPaths(paths, undefined, 0.01).reduce((sum, line) => {
      let a = 0;
      const p = line.points;
      for (let i = 0; i < p.length; i++) {
        const q = p[(i + 1) % p.length];
        a += p[i].x * q.y - q.x * p[i].y;
      }
      return sum + a / 2;
    }, 0),
  );
}

describe('opaqueArea', () => {
  it('outlines a round cut-out by its edge, not its frame', () => {
    // A disc of radius 40 px in a 100 px square picture, placed at 50 × 50 mm.
    const paths = opaqueArea(
      alpha(100, 100, (x, y) => Math.hypot(x - 50, y - 50) <= 40),
      100,
      100,
      50,
      50,
    )!;
    expect(paths).toHaveLength(1);
    expect(paths[0].closed).toBe(true);
    const b = pathsBounds(paths, undefined, 0.01)!;
    expect(b.minX).toBeCloseTo(5, 0);
    expect(b.maxX).toBeCloseTo(45, 0);
    expect(b.minY).toBeCloseTo(5, 0);
    expect(b.maxY).toBeCloseTo(45, 0);
    // π · 20² ≈ 1257 mm², well short of the 2500 mm² frame.
    expect(area(paths)).toBeGreaterThan(1200);
    expect(area(paths)).toBeLessThan(1310);
  });

  it('puts the top row of the bitmap at the top of the object (Y-up)', () => {
    // Opaque only in the top-left quarter of a 40 × 20 mm picture.
    const paths = opaqueArea(
      alpha(80, 40, (x, y) => x < 40 && y < 20),
      80,
      40,
      40,
      20,
    )!;
    const b = pathsBounds(paths, undefined, 0.01)!;
    expect(b.minX).toBeCloseTo(0, 1);
    expect(b.maxX).toBeCloseTo(20, 1);
    expect(b.minY).toBeCloseTo(10, 1);
    expect(b.maxY).toBeCloseTo(20, 1);
  });

  it('keeps holes as paths of their own and leaves out specks', () => {
    const ring = alpha(100, 100, (x, y) => {
      const r = Math.hypot(x - 50, y - 50);
      return (r <= 45 && r >= 20) || (x < 2 && y < 2);
    });
    const paths = opaqueArea(ring, 100, 100, 100, 100)!;
    expect(paths).toHaveLength(2);
    // π (45² − 20²) ≈ 5105 mm².
    expect(area(paths)).toBeGreaterThan(4950);
    expect(area(paths)).toBeLessThan(5250);
  });

  it('gives no area for a fully opaque picture, and nothing for an empty one', () => {
    expect(
      opaqueArea(
        alpha(10, 10, () => true),
        10,
        10,
        5,
        5,
      ),
    ).toBeNull();
    expect(
      opaqueArea(
        alpha(10, 10, () => false),
        10,
        10,
        5,
        5,
      ),
    ).toEqual([]);
    // Half-transparent pixels are inside from half opacity up.
    expect(opaqueArea(new Uint8Array(4).fill(128), 2, 2, 1, 1)).toBeNull();
    expect(opaqueArea(new Uint8Array(4).fill(127), 2, 2, 1, 1)).toEqual([]);
    expect(opaqueArea(new Uint8Array(3), 2, 2, 1, 1)).toBeNull();
  });
});
