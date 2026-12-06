/**
 * From the working masks to what is cut. Splitting and editing happen on a small working copy of
 * the photo (about a megapixel); a sheet's outline is traced at full detail: its mask is enlarged
 * smoothly to the trace size and snapped to the edges of the full-resolution photo with a guided
 * filter, so cut lines follow the subject's real outline rather than the working copy's pixels.
 */
import type { Vec2 } from '../geometry/types';
import { drawBridge } from './islands';
import { guidedFilter, luminance, resizePlanes } from './model-input';
import type { Bridge, PixelRect, RasterSource } from './types';

/** Most pixels along a traced sheet's long side. */
export const MAX_TRACE_SIDE = 2400;
/**
 * Largest trace snapped to the photo's edges: the guided filter needs several float copies of the
 * raster, which a Raspberry Pi should not have to hold for a bigger one.
 */
export const SNAP_MAX_PIXELS = 2_500_000;
/** Trace resolution for cut outlines, pixels per mm: finer than any kerf. */
export const TRACE_PX_PER_MM = 10;

/** `crop` (fractional pixels) rounded out to whole pixels inside a `width` × `height` image. */
export function pixelCrop(
  crop: { x: number; y: number; width: number; height: number },
  width: number,
  height: number,
): PixelRect {
  return {
    x0: Math.max(0, Math.floor(crop.x)),
    y0: Math.max(0, Math.floor(crop.y)),
    x1: Math.min(width, Math.ceil(crop.x + crop.width)),
    y1: Math.min(height, Math.ceil(crop.y + crop.height)),
  };
}

/** The `rect` part of a one-byte-per-pixel map. */
export function cropMap(map: Uint8Array, width: number, rect: PixelRect): Uint8Array {
  const w = rect.x1 - rect.x0;
  const out = new Uint8Array(w * (rect.y1 - rect.y0));
  for (let y = rect.y0; y < rect.y1; y++)
    out.set(map.subarray(y * width + rect.x0, y * width + rect.x1), (y - rect.y0) * w);
  return out;
}

/** The `rect` part of an RGBA raster. */
export function cropRaster(source: RasterSource, rect: PixelRect): RasterSource {
  const w = rect.x1 - rect.x0;
  const h = rect.y1 - rect.y0;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const from = ((rect.y0 + y) * source.width + rect.x0) * 4;
    data.set(source.data.subarray(from, from + w * 4), y * w * 4);
  }
  return { width: w, height: h, data };
}

/** Pixel size to trace a window of `widthMm` × `heightMm` at. */
export function traceSize(
  widthMm: number,
  heightMm: number,
  pxPerMm = TRACE_PX_PER_MM,
): { width: number; height: number } {
  const scale = Math.min(pxPerMm, MAX_TRACE_SIDE / Math.max(widthMm, heightMm, 1e-6));
  return {
    width: Math.max(8, Math.round(widthMm * scale)),
    height: Math.max(8, Math.round(heightMm * scale)),
  };
}

/** Bridges (window coordinates 0..1) drawn into a window-sized material mask. */
export function addBridges(
  material: Uint8Array,
  width: number,
  height: number,
  bridges: readonly Bridge[],
  widthPx: number,
): void {
  const px = (p: Vec2): Vec2 => ({ x: p.x * width, y: p.y * height });
  for (const b of bridges) drawBridge(material, width, height, px(b.a), px(b.b), widthPx);
}

/**
 * The sheet's material at the trace size, 0..1: the working mask (window-cropped, `width` ×
 * `height`) enlarged smoothly and, with `photo` (the same window of the full photo), snapped to
 * the photo's edges.
 */
export function sheetMaterialAt(
  material: Uint8Array,
  width: number,
  height: number,
  size: { width: number; height: number },
  photo?: RasterSource,
): Float32Array {
  const src = new Float32Array(material.length);
  for (let i = 0; i < src.length; i++) src[i] = material[i];
  const soft = resizePlanes(src, width, height, size.width, size.height, 1);
  if (!photo || size.width * size.height > SNAP_MAX_PIXELS) return soft;
  const guide =
    photo.width === size.width && photo.height === size.height
      ? luminance(photo)
      : resizePlanes(luminance(photo), photo.width, photo.height, size.width, size.height, 1);
  // Snap only within the enlargement's soft edge: the radius is about one working pixel.
  const radius = Math.max(1, Math.round(size.width / width));
  const snapped = guidedFilter(guide, soft, size.width, size.height, radius, 1e-3);
  for (let i = 0; i < snapped.length; i++) snapped[i] = Math.min(1, Math.max(0, snapped[i]));
  return snapped;
}

/**
 * What the tracer gets: material white, cut-away black, soft edges gray, opaque. The tracer's
 * black-and-white threshold then decides where an edge is cut.
 */
export function traceInput(material: Float32Array, width: number, height: number): RasterSource {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < material.length; i++) {
    const v = Math.round(material[i] * 255);
    data[i * 4] = v;
    data[i * 4 + 1] = v;
    data[i * 4 + 2] = v;
    data[i * 4 + 3] = 255;
  }
  return { width, height, data };
}

/** `photo` with alpha from `mask` (0..1, the same size): one piece's picture. */
export function maskedPicture(photo: RasterSource, mask: Float32Array): RasterSource {
  const data = new Uint8ClampedArray(photo.data);
  for (let i = 0; i < mask.length; i++)
    data[i * 4 + 3] = Math.round(data[i * 4 + 3] * Math.min(1, Math.max(0, mask[i])));
  return { width: photo.width, height: photo.height, data };
}

/** A 0/1 mask as floats. */
export function maskToFloat(mask: Uint8Array): Float32Array {
  const out = new Float32Array(mask.length);
  for (let i = 0; i < mask.length; i++) out[i] = mask[i] ? 1 : 0;
  return out;
}
