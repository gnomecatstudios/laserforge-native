/**
 * Exact Euclidean distance transform (Felzenszwalb and Huttenlocher), with the nearest site of
 * every pixel: two passes of 1-D lower envelopes of parabolas, O(n).
 */

const INF = 1e20;

export interface DistanceField {
  /** Squared distance to the nearest site, in pixels²; 1e20 where there is no site at all. */
  dist2: Float64Array;
  /** Index of that site, or -1. */
  nearest: Int32Array;
}

/** Distances from every pixel to the nearest pixel where `sites` is set. */
export function distanceTransform(sites: Uint8Array, width: number, height: number): DistanceField {
  const n = width * height;
  // Pass 1, down each column: distance to the nearest site in the column, and its row.
  const g = new Float64Array(n);
  const rowOf = new Int32Array(n);
  for (let x = 0; x < width; x++) {
    let last = -1;
    for (let y = 0; y < height; y++) {
      const i = y * width + x;
      if (sites[i]) last = y;
      g[i] = last < 0 ? INF : y - last;
      rowOf[i] = last;
    }
    last = -1;
    for (let y = height - 1; y >= 0; y--) {
      const i = y * width + x;
      if (sites[i]) last = y;
      if (last >= 0 && last - y < g[i]) {
        g[i] = last - y;
        rowOf[i] = last;
      }
    }
  }
  // Pass 2, along each row: the lower envelope of parabolas (x - q)² + g(q)².
  const dist2 = new Float64Array(n);
  const nearest = new Int32Array(n).fill(-1);
  const v = new Int32Array(width);
  const z = new Float64Array(width + 1);
  const f = new Float64Array(width);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let k = -1;
    for (let q = 0; q < width; q++) {
      const gq = g[row + q];
      if (gq >= INF) continue;
      f[q] = gq * gq;
      if (k < 0) {
        k = 0;
        v[0] = q;
        z[0] = -INF;
        z[1] = INF;
        continue;
      }
      let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) {
        k--;
        s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = INF;
    }
    if (k < 0) {
      for (let x = 0; x < width; x++) dist2[row + x] = INF;
      continue;
    }
    let j = 0;
    for (let x = 0; x < width; x++) {
      while (z[j + 1] < x) j++;
      const q = v[j];
      dist2[row + x] = (x - q) * (x - q) + f[q];
      nearest[row + x] = rowOf[row + q] * width + q;
    }
  }
  return { dist2, nearest };
}
