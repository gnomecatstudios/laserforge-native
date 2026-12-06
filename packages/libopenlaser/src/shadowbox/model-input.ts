/**
 * Getting a photo into a monocular depth model and its answer back out.
 *
 * Depth Anything V2 takes RGB in NCHW, ImageNet-normalized, with sides that are multiples of 14
 * (it sees the picture in 14 px patches), and answers with relative inverse depth: larger is
 * nearer, in no particular unit. The answer is stretched to 0..1 between its 1st and 99th
 * percentiles, so a few odd pixels do not squash everything else, then sharpened against the
 * photo's own edges with a guided filter: the model works on a ~518 px copy, and without that its
 * zone boundaries would be soft and wander off the subject's outline.
 */
import type { DepthField, RasterSource } from './types';

/** The model's patch size: both input sides must be multiples of it. */
export const MODEL_MULTIPLE = 14;
/** The size the model was trained at, for its long side. */
export const MODEL_LONG_SIDE = 518;

const MEAN = [0.485, 0.456, 0.406] as const;
const STD = [0.229, 0.224, 0.225] as const;

/** Input size for a `width` × `height` photo: the long side `longSide`, both multiples of 14. */
export function modelInputSize(
  width: number,
  height: number,
  longSide = MODEL_LONG_SIDE,
): { width: number; height: number } {
  const scale = longSide / Math.max(width, height, 1);
  const snap = (v: number) =>
    Math.max(MODEL_MULTIPLE, Math.round((v * scale) / MODEL_MULTIPLE) * MODEL_MULTIPLE);
  return { width: snap(width), height: snap(height) };
}

/** Source contributions for each target index along one axis: box filter down, linear up. */
function axisWeights(from: number, to: number): Array<{ index: number[]; weight: number[] }> {
  const scale = from / to;
  const out: Array<{ index: number[]; weight: number[] }> = [];
  for (let t = 0; t < to; t++) {
    const index: number[] = [];
    const weight: number[] = [];
    if (scale > 1) {
      // Area average over the source span this target pixel covers.
      const a = t * scale;
      const b = a + scale;
      for (let s = Math.floor(a); s < Math.min(from, Math.ceil(b)); s++) {
        const w = Math.min(b, s + 1) - Math.max(a, s);
        if (w > 0) {
          index.push(s);
          weight.push(w / scale);
        }
      }
    } else {
      const c = Math.min(from - 1, Math.max(0, (t + 0.5) * scale - 0.5));
      const s = Math.floor(c);
      const f = c - s;
      index.push(s);
      weight.push(1 - f);
      if (f > 0 && s + 1 < from) {
        index.push(s + 1);
        weight.push(f);
      }
    }
    out.push({ index, weight });
  }
  return out;
}

/** Resizes `channels` planes of floats, interleaved, from w×h to W×H. */
export function resizePlanes(
  src: Float32Array,
  w: number,
  h: number,
  W: number,
  H: number,
  channels = 1,
): Float32Array {
  if (w === W && h === H) return src.slice();
  const xs = axisWeights(w, W);
  const ys = axisWeights(h, H);
  const mid = new Float32Array(W * h * channels);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < W; x++) {
      const { index, weight } = xs[x];
      for (let c = 0; c < channels; c++) {
        let v = 0;
        for (let k = 0; k < index.length; k++) v += src[(y * w + index[k]) * channels + c] * weight[k];
        mid[(y * W + x) * channels + c] = v;
      }
    }
  }
  const out = new Float32Array(W * H * channels);
  for (let y = 0; y < H; y++) {
    const { index, weight } = ys[y];
    for (let x = 0; x < W; x++) {
      for (let c = 0; c < channels; c++) {
        let v = 0;
        for (let k = 0; k < index.length; k++) v += mid[(index[k] * W + x) * channels + c] * weight[k];
        out[(y * W + x) * channels + c] = v;
      }
    }
  }
  return out;
}

/**
 * The photo with its transparent parts filled with the average color of the rest. A transparent
 * margin left black reads to the model as something close up.
 */
export function flattenTransparency(source: RasterSource): Float32Array {
  const n = source.width * source.height;
  const d = source.data;
  let r = 0;
  let g = 0;
  let b = 0;
  let total = 0;
  for (let i = 0; i < n; i++) {
    const a = d[i * 4 + 3] / 255;
    r += d[i * 4] * a;
    g += d[i * 4 + 1] * a;
    b += d[i * 4 + 2] * a;
    total += a;
  }
  const fill = total > 0 ? [r / total, g / total, b / total] : [128, 128, 128];
  const rgb = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const a = d[i * 4 + 3] / 255;
    for (let c = 0; c < 3; c++) rgb[i * 3 + c] = (d[i * 4 + c] * a + fill[c] * (1 - a)) / 255;
  }
  return rgb;
}

/** The model's input tensor (1×3×H×W, normalized) for `source`, and its size. */
export function modelTensor(
  source: RasterSource,
  longSide = MODEL_LONG_SIDE,
): { data: Float32Array; width: number; height: number } {
  const size = modelInputSize(source.width, source.height, longSide);
  const rgb = resizePlanes(
    flattenTransparency(source),
    source.width,
    source.height,
    size.width,
    size.height,
    3,
  );
  const plane = size.width * size.height;
  const data = new Float32Array(plane * 3);
  for (let i = 0; i < plane; i++) {
    for (let c = 0; c < 3; c++) data[c * plane + i] = (rgb[i * 3 + c] - MEAN[c]) / STD[c];
  }
  return { data, width: size.width, height: size.height };
}

/** Most values sorted to find a quantile; larger inputs are sampled evenly. */
const QUANTILE_SAMPLES = 1 << 16;

/** The `p` quantile (0..1) of `values` where `mask` is set (all when absent). */
export function quantile(values: Float32Array, p: number, mask?: Uint8Array): number {
  let count = 0;
  for (let i = 0; i < values.length; i++) if (!mask || mask[i]) count++;
  if (count === 0) return 0;
  const stride = Math.max(1, Math.floor(count / QUANTILE_SAMPLES));
  const sample = new Float32Array(Math.ceil(count / stride));
  let n = 0;
  let seen = 0;
  for (let i = 0; i < values.length; i++) {
    if (mask && !mask[i]) continue;
    if (seen++ % stride === 0 && n < sample.length) sample[n++] = values[i];
  }
  const sorted = sample.subarray(0, n).sort();
  return sorted[Math.min(n - 1, Math.max(0, Math.round(p * (n - 1))))];
}

/** Stretches `raw` to 0..1 between its 1st and 99th percentiles (over `mask`), clamping the rest. */
export function normalizeDepth(raw: Float32Array, mask?: Uint8Array): Float32Array {
  const lo = quantile(raw, 0.01, mask);
  const hi = quantile(raw, 0.99, mask);
  const span = hi - lo;
  const out = new Float32Array(raw.length);
  if (!(span > 1e-9)) return out.fill(0.5);
  for (let i = 0; i < raw.length; i++) out[i] = Math.min(1, Math.max(0, (raw[i] - lo) / span));
  return out;
}

/** Mean over the (2r+1)² box around each pixel, edges clamped. O(n) with running sums. */
export function boxMean(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = 0;
    for (let x = -r; x <= r; x++) sum += src[row + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = sum / (2 * r + 1);
      sum += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let y = -r; y <= r; y++) sum += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = sum / (2 * r + 1);
      sum += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

/**
 * Guided filter (He, Sun and Tang): smooths `src` while keeping the edges of `guide`, so a soft
 * depth map takes on the photo's sharp outlines.
 */
export function guidedFilter(
  guide: Float32Array,
  src: Float32Array,
  w: number,
  h: number,
  radius: number,
  eps: number,
): Float32Array {
  const n = w * h;
  const II = new Float32Array(n);
  const Ip = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    II[i] = guide[i] * guide[i];
    Ip[i] = guide[i] * src[i];
  }
  const mI = boxMean(guide, w, h, radius);
  const mp = boxMean(src, w, h, radius);
  const mII = boxMean(II, w, h, radius);
  const mIp = boxMean(Ip, w, h, radius);
  const a = new Float32Array(n);
  const b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const variance = mII[i] - mI[i] * mI[i];
    const cov = mIp[i] - mI[i] * mp[i];
    a[i] = cov / (variance + eps);
    b[i] = mp[i] - a[i] * mI[i];
  }
  const ma = boxMean(a, w, h, radius);
  const mb = boxMean(b, w, h, radius);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = ma[i] * guide[i] + mb[i];
  return out;
}

/** Rec. 709 luminance, 0..1. */
export function luminance(source: RasterSource): Float32Array {
  const n = source.width * source.height;
  const out = new Float32Array(n);
  const d = source.data;
  for (let i = 0; i < n; i++)
    out[i] = (0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]) / 255;
  return out;
}

/** 1 where `source` is at least half opaque. */
export function opaqueMask(source: RasterSource): Uint8Array {
  const n = source.width * source.height;
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = source.data[i * 4 + 3] >= 128 ? 1 : 0;
  return out;
}

/**
 * The model's raw answer (`rawWidth` × `rawHeight`, larger = nearer) as a depth field over
 * `source`: upsampled, stretched to 0..1 and snapped to the photo's edges.
 */
export function refineDepth(
  raw: Float32Array,
  rawWidth: number,
  rawHeight: number,
  source: RasterSource,
): DepthField {
  const { width, height } = source;
  const opaque = opaqueMask(source);
  const up = resizePlanes(raw, rawWidth, rawHeight, width, height, 1);
  const normalized = normalizeDepth(up, opaque);
  const radius = Math.max(2, Math.round(Math.max(width, height) / 200));
  const filtered = guidedFilter(luminance(source), normalized, width, height, radius, 1e-3);
  const depth = new Float32Array(width * height);
  for (let i = 0; i < depth.length; i++) depth[i] = opaque[i] ? Math.min(1, Math.max(0, filtered[i])) : 0;
  return { width, height, depth, opaque };
}

/**
 * Depth packed into 16 bits per pixel (red high byte, green low; blue marks opaque pixels), as
 * fully opaque RGBA for a lossless PNG: canvases premultiply alpha, which would round the bytes.
 */
export function packDepth(field: DepthField): Uint8ClampedArray {
  const out = new Uint8ClampedArray(field.width * field.height * 4);
  for (let i = 0; i < field.depth.length; i++) {
    const v = Math.round(field.depth[i] * 65535);
    out[i * 4] = v >> 8;
    out[i * 4 + 1] = v & 255;
    out[i * 4 + 2] = field.opaque[i] ? 255 : 0;
    out[i * 4 + 3] = 255;
  }
  return out;
}

/** The inverse of `packDepth`. */
export function unpackDepth(rgba: RasterSource): DepthField {
  const n = rgba.width * rgba.height;
  const depth = new Float32Array(n);
  const opaque = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    depth[i] = ((rgba.data[i * 4] << 8) | rgba.data[i * 4 + 1]) / 65535;
    opaque[i] = rgba.data[i * 4 + 2] >= 128 ? 1 : 0;
  }
  return { width: rgba.width, height: rgba.height, depth, opaque };
}
