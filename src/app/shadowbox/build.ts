/**
 * Builds the sheets of the box from the split: for each piece, its material in the window, the
 * bridges that hold floating parts on, its outline traced at full detail, and its picture.
 */
import {
  addBridges,
  cropMap,
  traceSize,
  windowRect,
  type Bridge,
  type PixelRect,
} from 'libopenlaser/shadowbox';
import type { PathData } from 'libopenlaser/geometry';
import { trace, traceLayersToPaths, type TraceOptions } from 'libopenlaser/trace';
import { analyzeSheet, piecePicture, sheetTraceInput } from './worker-client';
import { materialOf, photoWindow, workingCrop } from './render';
import type { Piece, ShadowSession } from './session.svelte';

export interface BuiltSheet {
  piece: Piece;
  /** Interior cut lines, window-local mm, Y up. */
  paths: PathData[];
  picture: { png: Blob; width: number; height: number };
  /** Parts still floating (bridging off, or past the limit). */
  floating: number;
}

/** Working pixels per mm of the window. */
export function workingPxPerMm(s: ShadowSession, crop: PixelRect): number {
  return (crop.x1 - crop.x0) / Math.max(1e-6, windowRect(s.box).width);
}

/** A piece's material in the window, working size, its bridges drawn in. */
export function windowMaterial(
  s: ShadowSession,
  key: string,
  crop: PixelRect,
  extra: Bridge[] = [],
): Uint8Array {
  const width = crop.x1 - crop.x0;
  const height = crop.y1 - crop.y0;
  const material = cropMap(materialOf(s, key), s.width, crop);
  const bridges = [...s.bridges.filter((b) => b.pieceId === key), ...extra];
  addBridges(material, width, height, bridges, bridgeWidthPx(s, crop));
  return material;
}

export function bridgeWidthPx(s: ShadowSession, crop: PixelRect): number {
  return Math.max(1, s.box.bridgeWidth * workingPxPerMm(s, crop));
}

/** Bridges for the floating parts of a piece's sheet, window coordinates 0..1. */
export async function autoBridges(
  s: ShadowSession,
  key: string,
  crop: PixelRect,
): Promise<{ bridges: Bridge[]; left: number }> {
  const width = crop.x1 - crop.x0;
  const height = crop.y1 - crop.y0;
  const k = workingPxPerMm(s, crop);
  const result = await analyzeSheet({
    material: windowMaterial(s, key, crop),
    width,
    height,
    minPixels: Math.max(1, s.cut.minShape * k * k),
    minFeaturePx: s.box.minFeature * k,
    bridgeWidthPx: bridgeWidthPx(s, crop),
    bridges: true,
  });
  return {
    bridges: result.bridges.map((b) => ({
      pieceId: key,
      a: { x: b.a.x / width, y: b.a.y / height },
      b: { x: b.b.x / width, y: b.b.y / height },
    })),
    left: result.left,
  };
}

/** How a sheet's soft edge is traced into cut lines. */
export function traceOptions(s: ShadowSession, pxPerMm: number): TraceOptions {
  return {
    mode: 'bw',
    colors: 2,
    // The tracer follows dark pixels, which are the cut-away: keeping more material lowers it.
    threshold: Math.max(1, Math.min(254, 255 - s.cut.threshold)),
    speckle: Math.max(1, Math.round(s.cut.minShape * pxPerMm * pxPerMm)),
    smoothness: s.cut.smoothing,
    corners: 50,
    stacked: false,
    ignoreBackground: false,
    denoise: 0,
  };
}

/**
 * Builds every piece's sheet, back to front. Pieces with nothing in the window are left out and
 * named in `empty`.
 */
export async function buildSheets(
  s: ShadowSession,
  onProgress: (done: number, total: number, name: string) => void,
  signal?: AbortSignal,
): Promise<{ sheets: BuiltSheet[]; empty: string[] }> {
  const crop = workingCrop(s);
  const width = crop.x1 - crop.x0;
  const height = crop.y1 - crop.y0;
  const window = windowRect(s.box);
  const size = traceSize(window.width, window.height);
  const pxPerMm = size.width / window.width;
  const photoCrop = photoWindow(s);
  const pieces = s.pieces;
  const sheets: BuiltSheet[] = [];
  const empty: string[] = [];
  for (const [n, piece] of pieces.entries()) {
    if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
    onProgress(n, pieces.length, piece.name);
    let material = windowMaterial(s, piece.key, crop);
    if (!material.some((v) => v)) {
      empty.push(piece.name);
      continue;
    }
    let floating = 0;
    if (s.cut.autoBridge) {
      const auto = await autoBridges(s, piece.key, crop);
      floating = auto.left;
      if (auto.bridges.length) material = windowMaterial(s, piece.key, crop, auto.bridges);
    }
    const { input } = await sheetTraceInput({
      assetId: s.assetId!,
      blob: s.blob!,
      crop: photoCrop,
      material,
      width,
      height,
      bridges: [],
      bridgeWidthPx: bridgeWidthPx(s, crop),
      size,
    });
    const result = await trace(input, traceOptions(s, pxPerMm), { signal });
    const paths = traceLayersToPaths(result, window.width, window.height).flatMap((l) => l.paths);
    const picture = await piecePicture({
      assetId: s.assetId!,
      blob: s.blob!,
      crop: photoCrop,
      mask: material,
      width,
      height,
      maxSide: 1600,
    });
    sheets.push({ piece, paths, picture, floating });
  }
  onProgress(pieces.length, pieces.length, '');
  return { sheets, empty };
}
