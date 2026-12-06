import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  composeOwners,
  defaultCutoffs,
  depthHistogram,
  focalRemoveTable,
  multiOtsu,
  NO_OWNER,
  remap,
  sheetMaterial,
  suggestSplits,
  tidyCutoffs,
  zoneInsertTable,
  zoneMergeTable,
  zoneOf,
  zoneShares,
} from 'libopenlaser/shadowbox';
import type { DepthField } from 'libopenlaser/shadowbox';

/** A histogram with bumps of `weight` pixels centered on each depth in `peaks`. */
function bumps(peaks: Array<[center: number, weight: number]>, bins = 256): Float64Array {
  const h = new Float64Array(bins);
  for (const [c, w] of peaks) {
    for (let i = 0; i < bins; i++) h[i] += w * Math.exp(-(((i + 0.5) / bins - c) ** 2) / (2 * 0.02 ** 2));
  }
  return h;
}

function field(depth: number[], width = depth.length, opaque?: number[]): DepthField {
  return {
    width,
    height: depth.length / width,
    depth: Float32Array.from(depth),
    opaque: Uint8Array.from(opaque ?? depth.map(() => 1)),
  };
}

describe('zone cutoffs', () => {
  it('multi-Otsu puts the cutoffs between three depth planes', () => {
    const cuts = multiOtsu(
      bumps([
        [0.1, 1000],
        [0.5, 800],
        [0.9, 600],
      ]),
      3,
    );
    expect(cuts).toHaveLength(2);
    expect(cuts[0]).toBeGreaterThan(0.2);
    expect(cuts[0]).toBeLessThan(0.4);
    expect(cuts[1]).toBeGreaterThan(0.6);
    expect(cuts[1]).toBeLessThan(0.8);
  });

  it('gives evenly spaced cutoffs for an empty histogram', () => {
    expect(defaultCutoffs(new Float64Array(256))).toEqual([1 / 3, 2 / 3]);
  });

  it('keeps cutoffs ascending, apart and inside the range', () => {
    fc.assert(
      fc.property(fc.array(fc.double({ min: -1, max: 2, noNaN: true }), { maxLength: 7 }), (raw) => {
        const cuts = tidyCutoffs(raw);
        for (let i = 0; i < cuts.length; i++) {
          expect(cuts[i]).toBeGreaterThan(0);
          expect(cuts[i]).toBeLessThan(1);
          if (i) expect(cuts[i]).toBeGreaterThan(cuts[i - 1]);
        }
      }),
    );
  });

  it('assigns depths to zones far to near', () => {
    expect(zoneOf(0, [0.3, 0.6])).toBe(0);
    expect(zoneOf(0.3, [0.3, 0.6])).toBe(1);
    expect(zoneOf(0.99, [0.3, 0.6])).toBe(2);
    const shares = zoneShares(
      bumps([
        [0.1, 100],
        [0.9, 300],
      ]),
      [0.5],
    );
    expect(shares[0]).toBeCloseTo(0.25, 2);
    expect(shares[1]).toBeCloseTo(0.75, 2);
  });
});

describe('extra zone suggestions', () => {
  it('proposes splitting a zone that holds two distinct depth planes', () => {
    // Four planes, three zones: the middle zone holds two of them.
    const hist = bumps([
      [0.1, 1000],
      [0.4, 600],
      [0.6, 600],
      [0.9, 600],
    ]);
    const suggestions = suggestSplits(hist, [0.25, 0.75]);
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0].zone).toBe(1);
    expect(suggestions[0].cutoff).toBeGreaterThan(0.45);
    expect(suggestions[0].cutoff).toBeLessThan(0.55);
  });

  it('proposes nothing for zones with one plane each', () => {
    expect(
      suggestSplits(
        bumps([
          [0.1, 1000],
          [0.5, 800],
          [0.9, 600],
        ]),
        [0.3, 0.7],
      ),
    ).toEqual([]);
  });

  it('does not propose a split that was dismissed', () => {
    const hist = bumps([
      [0.1, 1000],
      [0.4, 600],
      [0.6, 600],
      [0.9, 600],
    ]);
    const [first] = suggestSplits(hist, [0.25, 0.75]);
    expect(suggestSplits(hist, [0.25, 0.75], [first.cutoff])).toEqual([]);
  });

  it('ignores planes too small to be worth a sheet', () => {
    const hist = bumps([
      [0.1, 1000],
      [0.4, 10],
      [0.6, 600],
      [0.9, 600],
    ]);
    expect(suggestSplits(hist, [0.25, 0.75])).toEqual([]);
  });

  it('counts only opaque pixels in the histogram', () => {
    const h = depthHistogram(field([0.1, 0.9, 0.9], 3, [1, 1, 0]));
    expect(h.reduce((a, b) => a + b, 0)).toBe(2);
  });
});

describe('pixel owners', () => {
  const depth = field([0.1, 0.5, 0.9, 0.9, 0.1, 0.5], 3, [1, 1, 1, 1, 1, 0]);
  const zoneMap = new Uint8Array(6);
  const focalMap = new Uint8Array(6);

  it('owns each pixel by focal point, then hand-moved zone, then depth', () => {
    const zm = zoneMap.slice();
    const fm = focalMap.slice();
    zm[0] = 3; // moved to the foreground by hand
    fm[2] = 1; // the first focal point
    const owners = composeOwners({ field: depth, cutoffs: [0.3, 0.7], zoneMap: zm, focalMap: fm });
    expect([...owners]).toEqual([2, 1, 3, 2, 0, NO_OWNER]);
  });

  it('leaves deleted zones to nobody', () => {
    const owners = composeOwners({
      field: depth,
      cutoffs: [0.3, 0.7],
      zoneMap,
      focalMap,
      deletedZones: new Set([0]),
    });
    expect([...owners]).toEqual([NO_OWNER, 1, 2, 2, NO_OWNER, NO_OWNER]);
  });

  it('never gives a pixel to two sheets, and covers every opaque pixel', () => {
    fc.assert(
      fc.property(
        fc.array(fc.double({ min: 0, max: 1, noNaN: true }), { minLength: 12, maxLength: 12 }),
        fc.array(fc.integer({ min: 0, max: 3 }), { minLength: 12, maxLength: 12 }),
        fc.array(fc.integer({ min: 0, max: 2 }), { minLength: 12, maxLength: 12 }),
        (d, zones, focals) => {
          const f = field(d, 4);
          const owners = composeOwners({
            field: f,
            cutoffs: [0.3, 0.7],
            zoneMap: Uint8Array.from(zones),
            focalMap: Uint8Array.from(focals),
          });
          // Exact sheets: every opaque pixel is material on exactly one of the five pieces.
          const sheets = [0, 1, 2, 3, 4].map((o) => sheetMaterial(owners, o));
          for (let i = 0; i < 12; i++) expect(sheets.reduce((n, s) => n + s[i], 0)).toBe(1);
        },
      ),
    );
  });

  it('fills behind: a sheet continues under the pieces in front of it', () => {
    const owners = Uint8Array.from([0, 1, 2, NO_OWNER]);
    expect([...sheetMaterial(owners, 0)]).toEqual([1, 0, 0, 0]);
    expect([...sheetMaterial(owners, 0, new Set([1, 2]))]).toEqual([1, 1, 1, 0]);
  });
});

describe('map remapping', () => {
  it('merges a zone into its neighbor, shifting the zones above', () => {
    // Zones 0..3 moved by hand (values 1..4); zone 1 merges into zone 2.
    const map = Uint8Array.from([0, 1, 2, 3, 4]);
    expect([...remap(map, zoneMergeTable(1, 2))]).toEqual([0, 1, 2, 2, 3]);
  });

  it('makes room for an inserted zone', () => {
    const map = Uint8Array.from([0, 1, 2, 3]);
    expect([...remap(map, zoneInsertTable(1))]).toEqual([0, 1, 3, 4]);
  });

  it('removes a focal point, returning or handing over its pixels', () => {
    expect([...remap(Uint8Array.from([0, 1, 2, 3]), focalRemoveTable(1, null))]).toEqual([0, 1, 0, 2]);
    expect([...remap(Uint8Array.from([0, 1, 2, 3]), focalRemoveTable(1, 0))]).toEqual([0, 1, 1, 2]);
    expect([...remap(Uint8Array.from([0, 1, 2, 3]), focalRemoveTable(0, 2))]).toEqual([0, 2, 1, 2]);
  });
});
