/*
 * The shape of a picture with transparency: the outline of its opaque part, so tools that work on
 * outlines (the Outline tool) can follow a cut-out, a picture clipped by Intersect, or a depth map
 * made from one, instead of the picture's rectangular frame.
 */
import type { PathData, Vec2 } from '../geometry';
import { loopArea, traceLoops } from './contour';
import { loopToSubpath } from './curves';
import { subpathToPathData } from './to-paths';
import { curveOptions } from './trace';
import type { Vec } from './geom';

/** Alpha from this level up (of 255) is inside: at least half opaque. */
export const OPAQUE_ALPHA = 128;

/** Curves as the default trace draws them: smooth, keeping real corners. */
const CURVES = curveOptions({ smoothness: 40, corners: 55 });

/**
 * The opaque part of a picture as closed paths in its object space: millimetres, Y-up, spanning
 * (0,0)–(`widthMm`, `heightMm`), bitmap row 0 at the top edge. `alpha` holds one value (0–255) per
 * pixel of a `width` × `height` bitmap; pixels at least half opaque are inside. Holes come out as
 * paths of their own, so the paths fill even-odd. Specks smaller than 3 × 3 pixels are left out.
 *
 * Null when every pixel is opaque: the frame is the picture's shape. No paths when none is.
 */
export function opaqueArea(
  alpha: ArrayLike<number>,
  width: number,
  height: number,
  widthMm: number,
  heightMm: number,
): PathData[] | null {
  const count = width * height;
  if (!(width > 0 && height > 0) || alpha.length < count) return null;
  const mask = new Uint8Array(count);
  let inside = 0;
  for (let i = 0; i < count; i++) {
    if (alpha[i] >= OPAQUE_ALPHA) {
      mask[i] = 1;
      inside++;
    }
  }
  if (inside === count) return null;
  if (!inside) return [];
  const speck = Math.max(9, count * 1e-5);
  const sx = widthMm / width;
  const sy = heightMm / height;
  const map = ([x, y]: Vec): Vec2 => ({ x: x * sx, y: heightMm - y * sy });
  return traceLoops(mask, width, height)
    .filter((loop) => Math.abs(loopArea(loop)) >= speck)
    .map((loop) => subpathToPathData(loopToSubpath(loop, CURVES), map))
    .filter((path) => path.segments.length > 0);
}
