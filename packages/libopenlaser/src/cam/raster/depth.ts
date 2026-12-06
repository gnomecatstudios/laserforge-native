/**
 * Depth maps for relief ("3D") engraving.
 *
 * A depth map is a grayscale picture of a surface: white is the untouched top of the material,
 * black the deepest point, and every gray a depth in between. Engraved in Grayscale mode the
 * laser's power follows the gray, so darker pixels burn deeper and the material takes the relief's
 * shape. More passes, or a slower speed, make it deeper.
 *
 * Heights come from one of two places:
 * - `photo`: the image's own tones. Which tones stand highest is a choice (light ones by default,
 *   so shadows sink). `detail` blends a heavily blurred copy (the broad form) with every detail.
 * - `shape`: the subject's outline. Each pixel rises with its distance in from the subject's edge,
 *   along a profile (round, chamfer or cove) over `bevel` mm, so flat art becomes a dome, a bevel
 *   or a V-carve. The subject is what is opaque in an image with transparency, otherwise the tones
 *   on its side of `threshold`. `texture` lays the photo's fine detail over the shape.
 *
 * Then: raised or carved (carved swaps high and low), smoothing, a curve, and optional flat steps
 * (terraces). Transparent pixels are white paper, as everywhere else in the CAM.
 *
 * Lengths are millimetres on the placed image, so a map looks the same at any resolution: the
 * preview is a smaller copy of what is added to the design.
 */
import type { RasterSource } from '../types';
import { toGrayscale, type GrayImage } from './grayscale';
import { resampleGray } from './resample';

export type DepthMethod = 'photo' | 'shape';
export type DepthProfile = 'round' | 'chamfer' | 'cove';
export type DepthSubject = 'light' | 'dark';

export interface DepthSettings {
  /** Where heights come from: the image's tones, or the subject's outline. */
  method: DepthMethod;
  /**
   * Photo: the tones that stand highest. Shape: the tones the subject is drawn in, for images
   * without transparency (dark art on a light background, or light on dark).
   */
  subject: DepthSubject;
  /** Swap high and low: the subject sinks into the surface instead of standing out of it. */
  carve: boolean;
  /** Photo: fine detail kept, 0..100. 0 keeps only the broad form, 100 every detail. */
  detail: number;
  /** Shape: how the height rises from the edge. */
  profile: DepthProfile;
  /** Shape: mm in from the edge to full height. A wide slope turns a whole shape into a dome. */
  bevel: number;
  /** Shape: gray level 0..255 between subject and background, for images without transparency. */
  threshold: number;
  /** Shape: the photo's fine detail laid over the shape, 0..100. */
  texture: number;
  /** Blur in mm, which smooths steps and grain out of the slopes. */
  smoothing: number;
  /** Height curve, out = in^(1/gamma): above 1 lifts the middle heights, below 1 sinks them. */
  gamma: number;
  /** Flat steps (terraces), surface and floor included. 0 or 1 keeps the relief smooth. */
  steps: number;
  /**
   * How deep the deepest point goes, 1..100 percent of full depth (black, the layer's full power).
   * The whole relief is squeezed into that range, so a thin board is not burned through.
   * Missing on settings saved before it was added: 100.
   */
  maxDepth?: number;
}

export type DepthPresetId = 'photo' | 'soft' | 'dome' | 'chisel' | 'terraced';

export interface DepthPreset {
  id: DepthPresetId;
  label: string;
  /** What the preset makes, for a tooltip. */
  hint: string;
  settings: DepthSettings;
}

const PHOTO_RELIEF: DepthSettings = Object.freeze({
  method: 'photo',
  subject: 'light',
  carve: false,
  detail: 70,
  profile: 'round',
  bevel: 4,
  threshold: 128,
  texture: 0,
  smoothing: 0.2,
  gamma: 1,
  steps: 0,
  maxDepth: 100,
});

export const DEFAULT_DEPTH_SETTINGS: Readonly<DepthSettings> = PHOTO_RELIEF;

export const DEPTH_PRESETS: readonly DepthPreset[] = Object.freeze([
  {
    id: 'photo',
    label: 'Photo relief',
    hint: 'Light tones stand high and shadows sink, keeping the photo’s detail',
    settings: PHOTO_RELIEF,
  },
  {
    id: 'soft',
    label: 'Soft relief',
    hint: 'The broad form of a photo, smoothed: good for portraits and pets',
    settings: { ...PHOTO_RELIEF, detail: 25, smoothing: 0.6, gamma: 1.3 },
  },
  {
    id: 'dome',
    label: 'Dome',
    hint: 'Dark art on a light background rises in rounded domes from a sunken background',
    settings: {
      ...PHOTO_RELIEF,
      method: 'shape',
      subject: 'dark',
      profile: 'round',
      bevel: 4,
      smoothing: 0.15,
    },
  },
  {
    id: 'chisel',
    label: 'Chisel',
    hint: 'Dark art is carved in with V-shaped walls, like hand-cut lettering',
    settings: {
      ...PHOTO_RELIEF,
      method: 'shape',
      subject: 'dark',
      carve: true,
      profile: 'chamfer',
      bevel: 1.5,
      smoothing: 0.1,
    },
  },
  {
    id: 'terraced',
    label: 'Terraced',
    hint: 'A photo relief in flat steps, like a contour map',
    settings: { ...PHOTO_RELIEF, detail: 50, smoothing: 0.4, steps: 6 },
  },
] satisfies DepthPreset[]);

export function depthPreset(id: DepthPresetId): DepthPreset {
  const preset = DEPTH_PRESETS.find((p) => p.id === id);
  if (!preset) throw new Error(`Unknown depth preset: ${id}`);
  return preset;
}

/** Size of the placed image and limits on the working grid. */
export interface DepthSize {
  /** Placed size in mm. */
  widthMm: number;
  heightMm: number;
  /** Most pixels worked on; the image is shrunk to fit. */
  maxPixels?: number;
  /** Most pixels per mm: finer than any line density is wasted work. */
  maxPxPerMm?: number;
}

/** Enough for a quick, faithful preview. */
export const DEPTH_PREVIEW_PIXELS = 1_200_000;
/** What is added to the design: a 200 × 150 mm image at 254 dpi fits. */
export const DEPTH_OUTPUT_PIXELS = 6_000_000;
/** 20 px/mm is 508 dpi, past what diode and CO2 machines resolve. */
const MAX_PX_PER_MM = 20;
/** Used when the placed size is unknown: 254 dpi. */
const FALLBACK_PX_PER_MM = 10;

export interface DepthMap {
  width: number;
  height: number;
  /** Height per pixel, 0 (deepest) to 255 (untouched surface), row 0 at the top. */
  levels: Uint8ClampedArray;
  /**
   * Coverage 0..255 per pixel, or null when the source is opaque. A photo's map keeps the source's
   * transparency, so a cut-out burns only inside its shape, however far blur and smoothing spread.
   * A shape's map keeps it only where the surface is left untouched: a background sunk to the
   * floor burns, so it is opaque.
   */
  alpha: Uint8ClampedArray | null;
  /** Pixels per mm on the placed image. */
  pxPerMm: number;
  /** Heights 0..1 before they are rounded to levels: shading them shows no 8-bit banding. */
  heights?: Float32Array;
}

/** The working grid for a source placed at a size: never larger than the source. */
export function depthGrid(
  source: Pick<RasterSource, 'width' | 'height'>,
  size: DepthSize,
): { width: number; height: number; pxPerMm: number } {
  const { width, height } = source;
  const known = size.widthMm > 0 && size.heightMm > 0 && Number.isFinite(size.widthMm * size.heightMm);
  const widthMm = known ? size.widthMm : width / FALLBACK_PX_PER_MM;
  const heightMm = known ? size.heightMm : height / FALLBACK_PX_PER_MM;
  const maxPx = size.maxPxPerMm ?? MAX_PX_PER_MM;
  const maxPixels = size.maxPixels ?? DEPTH_PREVIEW_PIXELS;
  const scale = Math.min(
    1,
    (maxPx * widthMm) / width,
    (maxPx * heightMm) / height,
    Math.sqrt(maxPixels / (width * height)),
  );
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  // Blur and distance work in square pixels: the mean of the two axes covers a stretched image.
  return { width: w, height: h, pxPerMm: Math.sqrt((w / widthMm) * (h / heightMm)) };
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const finite = (v: number, fallback: number): number => (Number.isFinite(v) ? v : fallback);

/** Settings with every number in range, as they may arrive from a worker message or a file. */
export function normalizeDepthSettings(settings: Partial<DepthSettings>): DepthSettings {
  const d = DEFAULT_DEPTH_SETTINGS;
  const s = { ...d, ...settings };
  return {
    method: s.method === 'shape' ? 'shape' : 'photo',
    subject: s.subject === 'dark' ? 'dark' : 'light',
    carve: !!s.carve,
    detail: clamp(finite(s.detail, d.detail), 0, 100),
    profile: s.profile === 'chamfer' || s.profile === 'cove' ? s.profile : 'round',
    bevel: clamp(finite(s.bevel, d.bevel), 0, 500),
    threshold: clamp(finite(s.threshold, d.threshold), 0, 255),
    texture: clamp(finite(s.texture, d.texture), 0, 100),
    smoothing: clamp(finite(s.smoothing, d.smoothing), 0, 50),
    gamma: clamp(finite(s.gamma, d.gamma), 0.1, 10),
    steps: Math.round(clamp(finite(s.steps, d.steps), 0, 256)),
    maxDepth: clamp(finite(s.maxDepth ?? 100, 100), 1, 100),
  };
}

/** Art counts as anti-aliased when this share of its edge pixels are partly covered. */
const ANTIALIASED_SHARE = 0.2;
/** The broad form is blurred over this share of the image's longer side. */
const FORM_SHARE = 0.03;
/** Texture is the detail finer than this many mm. */
const TEXTURE_MM = 0.8;
/** Tones are stretched between these percentiles, so a little glare or shadow cannot flatten the rest. */
const STRETCH_LOW = 0.01;
const STRETCH_HIGH = 0.99;

/**
 * The source in gray on its working grid, ready for `depthMapFrom`. It depends only on the image
 * and its placed size, so it can be kept while the settings change.
 */
export interface DepthInput {
  gray: GrayImage;
  pxPerMm: number;
}

export function depthInput(source: RasterSource, size: DepthSize): DepthInput {
  if (source.width < 1 || source.height < 1) throw new Error('The image has no pixels.');
  const { width, height, pxPerMm } = depthGrid(source, size);
  return { gray: resampleGray(toGrayscale(source), width, height), pxPerMm };
}

/** Builds the depth map of `source` placed at `size`. */
export function depthMap(source: RasterSource, settings: Partial<DepthSettings>, size: DepthSize): DepthMap {
  return depthMapFrom(depthInput(source, size), settings);
}

export function depthMapFrom(input: DepthInput, options: Partial<DepthSettings>): DepthMap {
  const settings = normalizeDepthSettings(options);
  const { gray, pxPerMm } = input;
  const { width, height } = gray;
  const count = width * height;
  const coverage = gray.alpha;

  // Tone 0..1 over white paper, with the subject's tones high.
  const tone = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const over = coverage ? gray.luma[i] + (1 - coverage[i]) * 255 : gray.luma[i];
    const lum = clamp(over / 255, 0, 1);
    tone[i] = settings.subject === 'light' ? lum : 1 - lum;
  }
  stretch(tone, coverage);

  let heights: Float32Array;
  if (settings.method === 'photo') {
    heights = tone;
    const form = gaussianBlur(tone, width, height, FORM_SHARE * Math.max(width, height));
    const keep = settings.detail / 100;
    for (let i = 0; i < count; i++) heights[i] = form[i] + keep * (tone[i] - form[i]);
  } else {
    heights = shapeHeights(gray.luma, coverage, width, height, pxPerMm, settings);
    if (settings.texture > 0) {
      const fine = gaussianBlur(tone, width, height, Math.max(1, TEXTURE_MM * pxPerMm));
      const amount = settings.texture / 100;
      for (let i = 0; i < count; i++) {
        // Only on the subject, so the background stays exactly at the surface or the floor.
        if (heights[i] > 0) heights[i] += amount * (tone[i] - fine[i]);
      }
    }
  }

  if (settings.carve) for (let i = 0; i < count; i++) heights[i] = 1 - heights[i];
  if (settings.smoothing > 0) heights = gaussianBlur(heights, width, height, settings.smoothing * pxPerMm);

  const inverseGamma = 1 / settings.gamma;
  const steps = settings.steps >= 2 ? settings.steps - 1 : 0;
  // The floor: 0 is full depth (black); a limit raises it, keeping the surface where it is.
  const floor = 1 - (settings.maxDepth ?? 100) / 100;
  const levels = new Uint8ClampedArray(count);
  for (let i = 0; i < count; i++) {
    let h = clamp(heights[i], 0, 1);
    if (inverseGamma !== 1) h = Math.pow(h, inverseGamma);
    if (steps) h = Math.round(h * steps) / steps;
    if (floor > 0) h = floor + h * (1 - floor);
    heights[i] = h;
    levels[i] = Math.round(h * 255);
  }

  let alpha: Uint8ClampedArray | null = null;
  if (coverage) {
    alpha = new Uint8ClampedArray(count);
    const photo = settings.method === 'photo';
    for (let i = 0; i < count; i++) {
      alpha[i] = photo || levels[i] === 255 ? Math.round(coverage[i] * 255) : 255;
    }
  }
  return { width, height, levels, alpha, pxPerMm, heights };
}

/**
 * Stretches tones to fill 0..1 between their low and high percentiles. Only pixels at least half
 * covered count, so a transparent background does not stretch a cut-out subject.
 */
function stretch(tone: Float32Array, coverage: Float32Array | null): void {
  const BINS = 1024;
  const histogram = new Float64Array(BINS);
  let total = 0;
  for (let i = 0; i < tone.length; i++) {
    if (coverage && coverage[i] < 0.5) continue;
    histogram[Math.min(BINS - 1, Math.floor(tone[i] * BINS))]++;
    total++;
  }
  if (total === 0) return;
  const percentile = (share: number): number => {
    const target = share * total;
    let seen = 0;
    for (let b = 0; b < BINS; b++) {
      seen += histogram[b];
      if (seen > target) return b / (BINS - 1);
    }
    return 1;
  };
  const lo = percentile(STRETCH_LOW);
  const hi = percentile(STRETCH_HIGH);
  // A flat image (a solid logo) has no tones to stretch.
  if (hi - lo < 2 / 255) return;
  const span = hi - lo;
  for (let i = 0; i < tone.length; i++) tone[i] = clamp((tone[i] - lo) / span, 0, 1);
}

/** Heights 0..1 from the subject's outline: 0 on the background, rising along the profile. */
function shapeHeights(
  luma: Float32Array,
  alpha: Float32Array | null,
  width: number,
  height: number,
  pxPerMm: number,
  settings: DepthSettings,
): Float32Array {
  const count = width * height;
  // How much of each pixel the subject covers. Anti-aliased edges carry where the edge runs
  // within a pixel: an opaque image's grays around the threshold, or the alpha of a cut-out.
  const coverage = new Float32Array(count);
  const span = 2 * Math.max(1, Math.min(settings.threshold, 255 - settings.threshold));
  const sign = settings.subject === 'dark' ? 1 : -1;
  for (let i = 0; i < count; i++) {
    coverage[i] = alpha ? alpha[i] : clamp(0.5 + (sign * (settings.threshold - luma[i])) / span, 0, 1);
  }
  const distance = edgeDistance(coverage, width, height);
  const bevelPx = settings.bevel * pxPerMm;
  const out = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    if (coverage[i] < 0.5) continue;
    const t = bevelPx > 0 ? clamp(distance[i] / bevelPx, 0, 1) : 1;
    out[i] = profileHeight(settings.profile, t);
  }
  return out;
}

/** Height 0..1 at `t` (0 at the edge, 1 at full height) along a profile. */
export function profileHeight(profile: DepthProfile, t: number): number {
  const u = clamp(t, 0, 1);
  if (profile === 'chamfer') return u;
  // Round: a quarter circle, steep at the edge and flat on top. Cove: the reverse.
  if (profile === 'round') return Math.sqrt(1 - (1 - u) * (1 - u));
  return 1 - Math.sqrt(1 - u * u);
}

/**
 * Distance in pixels from the center of each pixel the subject covers (coverage ≥ ½) in to its
 * edge, 0 outside. Beyond the image's edge is outside.
 *
 * The edge is placed to a fraction of a pixel, after Gustavson's anti-aliased distance transform:
 * a partly covered pixel's coverage and the direction of the edge through it (the coverage
 * gradient) give how far its center is from the edge. The pixels either side of the edge seed two
 * exact Euclidean distance transforms that also find each pixel's nearest seed; the distance is the
 * better of the two estimates, through the inner and the outer seed. Measuring to whole pixels
 * instead leaves ridges up to half a pixel high running in from curved and slanted edges, which the
 * shading of a steep slope shows as streaks.
 */
export function edgeDistance(coverage: Float32Array, width: number, height: number): Float32Array {
  const count = width * height;
  const at = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < width && y < height ? coverage[y * width + x] : 0;
  // The pixels either side of the edge: inside (the subject's boundary) and just outside it.
  const side = new Int8Array(count); // 1 inner seed, -1 outer seed, 0 neither
  let seeds = 0;
  let partial = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const c = coverage[y * width + x];
      const covered = c >= 0.5;
      const l = at(x - 1, y) >= 0.5;
      const r = at(x + 1, y) >= 0.5;
      const u = at(x, y - 1) >= 0.5;
      const d = at(x, y + 1) >= 0.5;
      if (covered ? l && r && u && d : !(l || r || u || d)) continue;
      side[y * width + x] = covered ? 1 : -1;
      seeds++;
      if (c > 0 && c < 1) partial++;
    }
  }
  // Anti-aliased art places its edges within pixels. Hard-edged art (a pixel staircase) says only
  // which side each pixel is on, so its edge is taken half a pixel out from the subject's last
  // pixels, and the gradient, which would put a staircase's edge through pixel corners, is unused.
  const antialiased = partial > seeds * ANTIALIASED_SHARE;
  // Each seed's distance from its center to the edge, positive for a center outside the subject.
  const inner = new Float32Array(count).fill(Number.NaN);
  const outer = new Float32Array(count).fill(Number.NaN);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (!side[i]) continue;
      if (!antialiased) {
        if (side[i] > 0) inner[i] = -0.5;
        continue;
      }
      const s2 = Math.SQRT2;
      const gx =
        at(x + 1, y - 1) +
        s2 * at(x + 1, y) +
        at(x + 1, y + 1) -
        at(x - 1, y - 1) -
        s2 * at(x - 1, y) -
        at(x - 1, y + 1);
      const gy =
        at(x - 1, y + 1) +
        s2 * at(x, y + 1) +
        at(x + 1, y + 1) -
        at(x - 1, y - 1) -
        s2 * at(x, y - 1) -
        at(x + 1, y - 1);
      (side[i] > 0 ? inner : outer)[i] = edgeOffset(gx, gy, coverage[i]);
    }
  }
  const out = new Float32Array(count);
  if (seeds === 0) return out;
  // One set of working arrays serves both passes: at 6 million pixels they are 48 MB.
  const scratch = { column: new Float32Array(count), seedRow: new Int32Array(count) };
  out.fill(Infinity);
  for (const set of [inner, outer]) {
    if (set.some((v) => !Number.isNaN(v))) closestThroughSeeds(set, coverage, width, height, out, scratch);
  }
  for (let i = 0; i < count; i++) out[i] = out[i] === Infinity ? 0 : Math.max(0, out[i]);
  return out;
}

/**
 * How far a pixel's center is from a straight edge through it, in pixels, given its coverage and
 * the edge's direction (the coverage gradient; any length). Positive when the center is outside.
 * Exact for a straight edge (Gustavson and Strand, 2011).
 */
export function edgeOffset(gx: number, gy: number, coverage: number): number {
  const a = clamp(coverage, 0, 1);
  if (gx === 0 || gy === 0) return 0.5 - a;
  const length = Math.hypot(gx, gy);
  // Symmetric in sign and swapping axes: work in the first octant.
  let u = Math.abs(gx) / length;
  let v = Math.abs(gy) / length;
  if (u < v) [u, v] = [v, u];
  const a1 = (0.5 * v) / u;
  if (a < a1) return 0.5 * (u + v) - Math.sqrt(2 * u * v * a);
  if (a < 1 - a1) return (0.5 - a) * u;
  return -0.5 * (u + v) + Math.sqrt(2 * u * v * (1 - a));
}

/**
 * For each covered pixel, the distance to the edge through its nearest seed (a pixel whose `seeds`
 * value, its own distance to the edge, is not NaN), kept in `out` where smaller. The nearest seed
 * is exact: a Euclidean distance transform that tracks where each distance came from, in time
 * linear in the pixel count.
 */
function closestThroughSeeds(
  seeds: Float32Array,
  coverage: Float32Array,
  width: number,
  height: number,
  out: Float32Array,
  scratch: { column: Float32Array; seedRow: Int32Array },
): void {
  const far = (width + height) * (width + height) + 1;
  const n = Math.max(width, height);
  const f = new Float64Array(n);
  const d = new Float64Array(n);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  const arg = new Int32Array(n);
  // Columns: squared distance to the nearest seed in the same column, and that seed's row.
  const { column, seedRow } = scratch;
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) f[y] = Number.isNaN(seeds[y * width + x]) ? far : 0;
    squaredDistance1d(f, height, d, v, z, arg);
    for (let y = 0; y < height; y++) {
      column[y * width + x] = d[y];
      seedRow[y * width + x] = arg[y];
    }
  }
  // Rows: the nearest seed overall, then the edge beyond it.
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) f[x] = column[row + x];
    squaredDistance1d(f, width, d, v, z, arg);
    for (let x = 0; x < width; x++) {
      const i = row + x;
      if (coverage[i] < 0.5) continue;
      const through = Math.sqrt(d[x]) - seeds[seedRow[row + arg[x]] * width + arg[x]];
      if (through < out[i]) out[i] = through;
    }
  }
}

/**
 * One-dimensional squared distance transform of `f[0..n)` into `d`, with the index each value came
 * from in `arg` (Felzenszwalb and Huttenlocher's lower envelope of parabolas, linear time).
 */
function squaredDistance1d(
  f: Float64Array,
  n: number,
  d: Float64Array,
  v: Int32Array,
  z: Float64Array,
  arg: Int32Array,
): void {
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * (q - v[k]));
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * (q - v[k]));
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const dq = q - v[k];
    d[q] = dq * dq + f[v[k]];
    arg[q] = v[k];
  }
}

/**
 * Gaussian blur with standard deviation `sigma` pixels, as three box blurs (within a few percent
 * of a true Gaussian, at a cost that does not grow with the radius). Edges repeat outward. Returns
 * a new array; a sigma under half a pixel returns a copy.
 */
export function gaussianBlur(
  input: Float32Array,
  width: number,
  height: number,
  sigma: number,
): Float32Array {
  const out = Float32Array.from(input);
  if (!(sigma >= 0.5) || width < 1 || height < 1) return out;
  const scratch = new Float32Array(input.length);
  for (const size of boxSizes(sigma, 3)) {
    const r = (size - 1) >> 1;
    if (r < 1) continue;
    boxBlurRows(out, scratch, width, height, r);
    boxBlurColumns(scratch, out, width, height, r);
  }
  return out;
}

/** Odd box widths whose repeated blur matches a Gaussian of `sigma` (Kovesi, 2010). */
function boxSizes(sigma: number, n: number): number[] {
  const ideal = Math.sqrt((12 * sigma * sigma) / n + 1);
  let lower = Math.floor(ideal);
  if (lower % 2 === 0) lower--;
  const upper = lower + 2;
  const m = Math.round((12 * sigma * sigma - n * lower * lower - 4 * n * lower - 3 * n) / (-4 * lower - 4));
  return Array.from({ length: n }, (_, i) => (i < m ? lower : upper));
}

function boxBlurRows(src: Float32Array, dst: Float32Array, width: number, height: number, r: number): void {
  const scale = 1 / (2 * r + 1);
  const last = width - 1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let sum = r * src[row];
    for (let j = 0; j < r; j++) sum += src[row + Math.min(j, last)];
    for (let x = 0; x < width; x++) {
      sum += src[row + Math.min(x + r, last)];
      dst[row + x] = sum * scale;
      sum -= src[row + Math.max(x - r, 0)];
    }
  }
}

function boxBlurColumns(
  src: Float32Array,
  dst: Float32Array,
  width: number,
  height: number,
  r: number,
): void {
  const scale = 1 / (2 * r + 1);
  const last = height - 1;
  for (let x = 0; x < width; x++) {
    let sum = r * src[x];
    for (let j = 0; j < r; j++) sum += src[Math.min(j, last) * width + x];
    for (let y = 0; y < height; y++) {
      sum += src[Math.min(y + r, last) * width + x];
      dst[y * width + x] = sum * scale;
      sum -= src[Math.max(y - r, 0) * width + x];
    }
  }
}

/** The map as an RGBA image: gray heights, with its transparency. What is saved as a PNG. */
export function depthMapRgba(map: DepthMap): Uint8ClampedArray {
  const out = new Uint8ClampedArray(map.levels.length * 4);
  for (let i = 0, p = 0; i < map.levels.length; i++, p += 4) {
    const v = map.levels[i];
    out[p] = v;
    out[p + 1] = v;
    out[p + 2] = v;
    out[p + 3] = map.alpha ? map.alpha[i] : 255;
  }
  return out;
}

export interface ReliefOptions {
  /** How deep black is, in mm. Deeper exaggerates the slopes. */
  depthMm?: number;
  /** Where the light comes from: degrees clockwise from the top of the image (315 is top left). */
  azimuth?: number;
  /** How high the light is above the surface, in degrees. */
  elevation?: number;
}

/** Light wood, and the darker char at the bottom of a deep burn. */
const WOOD: readonly [number, number, number] = [226, 200, 162];
const CHAR: readonly [number, number, number] = [96, 64, 42];

/**
 * A lit picture of the engraved relief, as RGBA: light wood that darkens as it burns deeper,
 * shaded by the slopes under a light from the top left. For seeing the shape, not a measurement.
 */
export function shadeRelief(map: DepthMap, options: ReliefOptions = {}): Uint8ClampedArray {
  const { width, height, levels } = map;
  const depthMm = options.depthMm ?? 2;
  const azimuth = ((options.azimuth ?? 315) * Math.PI) / 180;
  const elevation = ((options.elevation ?? 40) * Math.PI) / 180;
  // Image axes: x right, y down, z toward the viewer.
  const lx = Math.sin(azimuth) * Math.cos(elevation);
  const ly = -Math.cos(azimuth) * Math.cos(elevation);
  const lz = Math.sin(elevation);
  // Heights 0..1, unrounded when the map kept them.
  const h = map.heights ?? Float32Array.from(levels, (v) => v / 255);
  // Height in mm per unit, and per-pixel slopes in mm per mm.
  const perUnit = depthMm * map.pxPerMm;
  // The material's color at each level: char deepens toward the floor.
  const color = new Float32Array(256 * 3);
  for (let level = 0; level < 256; level++) {
    const burn = Math.pow(1 - level / 255, 0.8) * 0.75;
    for (let c = 0; c < 3; c++) color[level * 3 + c] = WOOD[c] + (CHAR[c] - WOOD[c]) * burn;
  }
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    const up = Math.max(0, y - 1) * width;
    const down = Math.min(height - 1, y + 1) * width;
    const ky = perUnit / (Math.min(height - 1, y + 1) - Math.max(0, y - 1) || 1);
    for (let x = 0; x < width; x++) {
      const i = row + x;
      const left = x > 0 ? x - 1 : 0;
      const right = x < width - 1 ? x + 1 : x;
      const sx = ((h[row + right] - h[row + left]) * perUnit) / (right - left || 1);
      const sy = (h[down + x] - h[up + x]) * ky;
      const facing = (-sx * lx - sy * ly + lz) / Math.sqrt(sx * sx + sy * sy + 1);
      // Flat ground shows at full brightness; slopes toward the light go brighter still.
      const shade = facing > 0 ? Math.min(1.25, 0.3 + (0.7 * facing) / lz) : 0.3;
      const p = i * 4;
      const k = levels[i] * 3;
      out[p] = color[k] * shade;
      out[p + 1] = color[k + 1] * shade;
      out[p + 2] = color[k + 2] * shade;
      out[p + 3] = 255;
    }
  }
  return out;
}
