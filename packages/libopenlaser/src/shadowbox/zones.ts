/**
 * Depth zones: cutting the 0..1 depth range into bands, far to near.
 *
 * The first split comes from multi-level Otsu on the depth histogram, which puts the cutoffs where
 * they best separate the photo's depth levels. Further zones are only ever suggested: a suggestion
 * is a clear dip in the histogram inside one zone (two distinct depth planes, like hills behind
 * trees) with a fair share of the photo on each side. Nothing becomes a zone until it is approved.
 */
import type { DepthField } from './types';

export const HISTOGRAM_BINS = 256;
/** Most depth zones a split may have: each is a sheet in the box. */
export const MAX_ZONES = 8;
/** Narrowest a zone may be, as a share of the depth range. */
export const MIN_ZONE_SPAN = 1 / HISTOGRAM_BINS;

/** Pixel counts per depth bin over the opaque pixels. */
export function depthHistogram(
  field: Pick<DepthField, 'depth' | 'opaque'>,
  bins = HISTOGRAM_BINS,
): Float64Array {
  const counts = new Float64Array(bins);
  const { depth, opaque } = field;
  for (let i = 0; i < depth.length; i++) {
    if (!opaque[i]) continue;
    counts[Math.min(bins - 1, Math.max(0, Math.floor(depth[i] * bins)))]++;
  }
  return counts;
}

/** Evenly spaced cutoffs for `classes` zones. */
export function evenCutoffs(classes: number): number[] {
  return Array.from({ length: Math.max(0, classes - 1) }, (_, i) => (i + 1) / classes);
}

/**
 * Multi-level Otsu: the `classes - 1` cutoffs (0..1, ascending) that maximize the between-class
 * variance of `hist`. Exact, by dynamic programming over bin boundaries.
 */
export function multiOtsu(hist: ArrayLike<number>, classes: number): number[] {
  const bins = hist.length;
  const k = Math.max(1, Math.min(classes, bins));
  if (k === 1) return [];
  const P = new Float64Array(bins + 1);
  const S = new Float64Array(bins + 1);
  for (let i = 0; i < bins; i++) {
    P[i + 1] = P[i] + hist[i];
    S[i + 1] = S[i] + hist[i] * (i + 0.5);
  }
  if (P[bins] <= 0) return evenCutoffs(k);
  const cost = (a: number, b: number) => {
    const w = P[b] - P[a];
    return w > 0 ? ((S[b] - S[a]) * (S[b] - S[a])) / w : 0;
  };
  // best[c][b]: best score putting bins [0, b) in c classes; from[c][b]: where the last class starts.
  const best: Float64Array[] = [];
  const from: Int32Array[] = [];
  for (let c = 0; c <= k; c++) {
    best.push(new Float64Array(bins + 1).fill(-Infinity));
    from.push(new Int32Array(bins + 1));
  }
  best[0][0] = 0;
  for (let c = 1; c <= k; c++) {
    for (let b = c; b <= bins - (k - c); b++) {
      let top = -Infinity;
      let arg = c - 1;
      for (let a = c - 1; a < b; a++) {
        const prev = best[c - 1][a];
        if (prev === -Infinity) continue;
        const v = prev + cost(a, b);
        if (v > top) {
          top = v;
          arg = a;
        }
      }
      best[c][b] = top;
      from[c][b] = arg;
    }
  }
  const cuts: number[] = [];
  let b = bins;
  for (let c = k; c > 1; c--) {
    b = from[c][b];
    cuts.unshift(b / bins);
  }
  return tidyCutoffs(cuts);
}

/** Cutoffs sorted, inside (0, 1) and at least MIN_ZONE_SPAN apart. */
export function tidyCutoffs(cutoffs: readonly number[]): number[] {
  const sorted = [...cutoffs].sort((a, b) => a - b);
  const out: number[] = [];
  for (const raw of sorted) {
    const lowest = (out.length ? out[out.length - 1] : 0) + MIN_ZONE_SPAN;
    out.push(Math.max(lowest, Math.min(raw, 1 - MIN_ZONE_SPAN * (sorted.length - out.length))));
  }
  return out;
}

/** The first split: three zones (background, midground, foreground), or fewer for a flat photo. */
export function defaultCutoffs(hist: ArrayLike<number>, zones = 3): number[] {
  return multiOtsu(hist, zones);
}

/** Which zone a depth falls in: the number of cutoffs at or below it. */
export function zoneOf(depth: number, cutoffs: readonly number[]): number {
  let zone = 0;
  while (zone < cutoffs.length && depth >= cutoffs[zone]) zone++;
  return zone;
}

/** A proposed extra zone: split zone `zone` at `cutoff`. It needs approval before it is made. */
export interface ZoneSuggestion {
  zone: number;
  cutoff: number;
  /** Share of the opaque photo on the near side of the split, 0..1. */
  nearShare: number;
  /** Share on the far side, 0..1. */
  farShare: number;
  /** How clear the dip is, 0..1: 1 when the histogram falls to nothing between two peaks. */
  clarity: number;
}

export interface SuggestOptions {
  /** Least share of the photo each side of a split must hold. */
  minShare?: number;
  /** How deep the dip must be: the valley at most this fraction of the lower peak. */
  maxValley?: number;
  /** Suggestions returned, best first. */
  limit?: number;
}

function smooth(hist: ArrayLike<number>, sigma: number): Float64Array {
  const n = hist.length;
  const r = Math.ceil(sigma * 3);
  const kernel = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)));
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let v = 0;
    let w = 0;
    for (let k = -r; k <= r; k++) {
      const j = i + k;
      if (j < 0 || j >= n) continue;
      v += hist[j] * kernel[k + r];
      w += kernel[k + r];
    }
    out[i] = v / w;
  }
  return out;
}

/**
 * Splits worth proposing inside the current zones: for each zone, its deepest histogram valley
 * between two peaks, kept when the valley is clear and each side holds enough of the photo.
 * `dismissed` cutoffs (and anything within 2 bins of them) are not proposed again.
 */
export function suggestSplits(
  hist: ArrayLike<number>,
  cutoffs: readonly number[],
  dismissed: readonly number[] = [],
  options: SuggestOptions = {},
): ZoneSuggestion[] {
  const { minShare = 0.04, maxValley = 0.5, limit = 2 } = options;
  const bins = hist.length;
  if (cutoffs.length + 1 >= MAX_ZONES) return [];
  let total = 0;
  for (let i = 0; i < bins; i++) total += hist[i];
  if (total <= 0) return [];
  const h = smooth(hist, 2);
  const edges = [0, ...cutoffs.map((c) => Math.round(c * bins)), bins];
  const out: ZoneSuggestion[] = [];
  for (let zone = 0; zone + 1 < edges.length; zone++) {
    const lo = edges[zone];
    const hi = edges[zone + 1];
    // Keep valleys away from the zone's own edges: a split there makes a sliver.
    const margin = Math.max(3, Math.round((hi - lo) * 0.08));
    let pick: ZoneSuggestion | null = null;
    for (let m = lo + margin; m < hi - margin; m++) {
      if (!(h[m] <= h[m - 1] && h[m] <= h[m + 1])) continue;
      if (dismissed.some((d) => Math.abs(d * bins - m) <= 2)) continue;
      let left = 0;
      let right = 0;
      for (let i = lo; i <= m; i++) left = Math.max(left, h[i]);
      for (let i = m; i < hi; i++) right = Math.max(right, h[i]);
      const peak = Math.min(left, right);
      if (peak <= 0) continue;
      const valley = h[m] / peak;
      if (valley > maxValley) continue;
      let far = 0;
      let near = 0;
      for (let i = lo; i < m; i++) far += hist[i];
      for (let i = m; i < hi; i++) near += hist[i];
      const farShare = far / total;
      const nearShare = near / total;
      if (farShare < minShare || nearShare < minShare) continue;
      const clarity = 1 - valley;
      if (
        !pick ||
        clarity * Math.min(farShare, nearShare) > pick.clarity * Math.min(pick.farShare, pick.nearShare)
      )
        pick = { zone, cutoff: m / bins, nearShare, farShare, clarity };
    }
    if (pick) out.push(pick);
  }
  return out
    .sort(
      (a, b) => b.clarity * Math.min(b.farShare, b.nearShare) - a.clarity * Math.min(a.farShare, a.nearShare),
    )
    .slice(0, limit);
}

/** Share of the opaque photo in each zone, 0..1. */
export function zoneShares(hist: ArrayLike<number>, cutoffs: readonly number[]): number[] {
  const bins = hist.length;
  const shares = new Array<number>(cutoffs.length + 1).fill(0);
  let total = 0;
  for (let i = 0; i < bins; i++) {
    shares[zoneOf((i + 0.5) / bins, cutoffs)] += hist[i];
    total += hist[i];
  }
  return shares.map((s) => (total > 0 ? s / total : 0));
}
