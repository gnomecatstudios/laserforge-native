/** Pixels for the shadow box stage: zone tints, single sheets, the flattened box and thumbnails. */
import {
  NO_OWNER,
  photoCrop,
  pixelCrop,
  sheetMaterial,
  windowRect,
  type PixelRect,
} from 'libopenlaser/shadowbox';
import type { Piece, ShadowSession } from './session.svelte';

export function hexRgb(hex: string): [number, number, number] {
  const v = parseInt(hex.replace('#', '').slice(0, 6), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/** The part of the working copy inside the box's window, in working pixels. */
export function workingCrop(s: ShadowSession): PixelRect {
  const w = windowRect(s.box);
  const c = photoCrop(s.photo.width, s.photo.height, w.width / Math.max(1e-6, w.height));
  const k = s.width / Math.max(1, s.photo.width);
  return pixelCrop({ x: c.x * k, y: c.y * k, width: c.width * k, height: c.height * k }, s.width, s.height);
}

/** The window of the full photo, in its own pixels. */
export function photoWindow(s: ShadowSession): { x: number; y: number; width: number; height: number } {
  const w = windowRect(s.box);
  return photoCrop(s.photo.width, s.photo.height, w.width / Math.max(1e-6, w.height));
}

/** Owners of the pieces stacked in front of `key` (for fill behind). */
export function ownersInFront(pieces: Piece[], key: string): Set<number> {
  const at = pieces.findIndex((p) => p.key === key);
  return new Set(pieces.slice(at + 1).map((p) => p.owner));
}

/** One sheet's material over the whole working copy: 1 kept, 0 cut away. */
export function materialOf(s: ShadowSession, key: string): Uint8Array {
  const pieces = s.pieces;
  const piece = pieces.find((p) => p.key === key);
  if (!piece) return new Uint8Array(s.owners.length);
  return sheetMaterial(s.owners, piece.owner, s.box.fillBehind ? ownersInFront(pieces, key) : undefined);
}

/**
 * The zone tint over the photo, written into `out` (working size, RGBA) for `rect` or all of it.
 * Hidden pieces show untinted; pixels nobody owns (a deleted zone) show dark; the pending selection
 * shows bright.
 */
export function drawTint(s: ShadowSession, out: ImageData, rect: PixelRect | null): void {
  const table = new Uint8Array(256 * 4);
  for (const p of s.pieces) {
    if (s.hidden.includes(p.key)) continue;
    const [r, g, b] = hexRgb(p.color);
    table.set([r, g, b, p.key === s.target ? 140 : 105], p.owner * 4);
  }
  table.set([12, 13, 16, 190], NO_OWNER * 4);
  const owners = s.owners;
  const opaque = s.field?.opaque;
  const pending = s.pending;
  const d = out.data;
  const r = rect ?? { x0: 0, y0: 0, x1: out.width, y1: out.height };
  for (let y = r.y0; y < r.y1; y++) {
    for (let x = r.x0; x < r.x1; x++) {
      const i = y * out.width + x;
      const o = i * 4;
      if (pending?.[i]) {
        d[o] = 255;
        d[o + 1] = 255;
        d[o + 2] = 255;
        d[o + 3] = 150;
        continue;
      }
      if (opaque && !opaque[i]) {
        d[o + 3] = 0;
        continue;
      }
      const t = owners[i] * 4;
      d[o] = table[t];
      d[o + 1] = table[t + 1];
      d[o + 2] = table[t + 2];
      d[o + 3] = table[t + 3];
    }
  }
}

/**
 * The photo where `keep` is set, the cut-away dark: one sheet (`keep` = its material) or the
 * flattened box (`keep` = every visible piece), cropped to `rect`.
 */
export function drawKept(
  s: ShadowSession,
  keep: (i: number) => boolean,
  rect: PixelRect,
  highlight?: Uint8Array,
): ImageData {
  const source = s.source!;
  const w = rect.x1 - rect.x0;
  const h = rect.y1 - rect.y0;
  const out = new ImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y + rect.y0) * source.width + x + rect.x0;
      const o = (y * w + x) * 4;
      if (keep(i)) {
        if (highlight?.[i]) {
          out.data[o] = 255;
          out.data[o + 1] = 64 + (source.data[i * 4 + 1] >> 2);
          out.data[o + 2] = 64 + (source.data[i * 4 + 2] >> 2);
        } else {
          out.data[o] = source.data[i * 4];
          out.data[o + 1] = source.data[i * 4 + 1];
          out.data[o + 2] = source.data[i * 4 + 2];
        }
        out.data[o + 3] = 255;
      } else {
        // A faint check shows the cut-away.
        const check = ((x >> 3) + (y >> 3)) & 1 ? 30 : 24;
        out.data[o] = check;
        out.data[o + 1] = check;
        out.data[o + 2] = check + 4;
        out.data[o + 3] = 255;
      }
    }
  }
  return out;
}

/** A piece's picture, transparent where it is cut away, at most `maxSide` pixels, window only. */
export function pieceImage(
  s: ShadowSession,
  material: Uint8Array,
  rect: PixelRect,
  maxSide: number,
): ImageData {
  const source = s.source!;
  const cw = rect.x1 - rect.x0;
  const ch = rect.y1 - rect.y0;
  const k = Math.min(1, maxSide / Math.max(cw, ch));
  const w = Math.max(1, Math.round(cw * k));
  const h = Math.max(1, Math.round(ch * k));
  const out = new ImageData(w, h);
  for (let y = 0; y < h; y++) {
    const sy = rect.y0 + Math.min(ch - 1, Math.floor((y + 0.5) / k));
    for (let x = 0; x < w; x++) {
      const sx = rect.x0 + Math.min(cw - 1, Math.floor((x + 0.5) / k));
      const i = sy * source.width + sx;
      if (!material[i]) continue;
      const o = (y * w + x) * 4;
      out.data[o] = source.data[i * 4];
      out.data[o + 1] = source.data[i * 4 + 1];
      out.data[o + 2] = source.data[i * 4 + 2];
      out.data[o + 3] = 255;
    }
  }
  return out;
}

/** Small pictures of every piece's own area (not filled behind), keyed by piece. */
export function thumbnails(s: ShadowSession, size: number): Map<string, ImageData> {
  const out = new Map<string, ImageData>();
  if (!s.source) return out;
  const rect = workingCrop(s);
  for (const p of s.pieces) out.set(p.key, pieceImage(s, sheetMaterial(s.owners, p.owner), rect, size));
  return out;
}

export function putOn(canvas: HTMLCanvasElement, image: ImageData): void {
  if (canvas.width !== image.width) canvas.width = image.width;
  if (canvas.height !== image.height) canvas.height = image.height;
  canvas.getContext('2d')?.putImageData(image, 0, 0);
}
