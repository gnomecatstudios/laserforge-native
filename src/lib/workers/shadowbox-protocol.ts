/**
 * Messages to the shadow box worker: decoding the working copy of a photo, estimating its depth
 * with the local model, checking sheets for floating and fragile parts, and making the
 * full-resolution trace inputs and pictures of each sheet.
 */
import type { RasterSource } from 'libopenlaser/cam';
import type { Vec2 } from 'libopenlaser/geometry';
import type { Bridge, PixelRect } from 'libopenlaser/shadowbox';

/** A rectangle of the full-resolution photo, in its pixels (fractional). */
export interface PhotoCrop {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Decodes a photo and returns a smoothly downscaled working copy of at most `maxPixels`. */
export interface DecodeRequest {
  type: 'decode';
  id: number;
  assetId: string;
  blob: Blob;
  maxPixels: number;
  /** Exactly this size instead (a saved split's working size). */
  size?: { width: number; height: number };
}

export interface DecodeResult {
  source: RasterSource;
  /** Full size of the photo. */
  sourceWidth: number;
  sourceHeight: number;
}

/** Depth of the working copy, from the model. `model` is sent the first time, then kept. */
export interface EstimateRequest {
  type: 'estimate';
  id: number;
  /** Which model the bytes are, so a different one is loaded when it changes. */
  modelKey: string;
  model: ArrayBuffer | null;
  source: RasterSource;
  /** The model input's long side, a multiple of 14. */
  longSide: number;
}

export interface EstimateResult {
  width: number;
  height: number;
  depth: Float32Array;
  opaque: Uint8Array;
  /** Milliseconds the model ran for. */
  ms: number;
}

/** Floating islands, suggested bridges and fragile spots of one sheet (working resolution). */
export interface AnalyzeRequest {
  type: 'analyze';
  id: number;
  /** Window-cropped material, 1 where the sheet stays (bridges already drawn in). */
  material: Uint8Array;
  width: number;
  height: number;
  /** Islands smaller than this are dropped by the trace anyway. */
  minPixels: number;
  minFeaturePx: number;
  bridgeWidthPx: number;
  /** Also work out bridges for every island. */
  bridges: boolean;
}

export interface AnalyzeResult {
  islands: Array<{ center: Vec2; pixels: number }>;
  thin: Array<{ center: Vec2; pixels: number }>;
  /** Suggested bridges, in working pixels. */
  bridges: Array<{ a: Vec2; b: Vec2 }>;
  /** Islands left floating after the bridge limit. */
  left: number;
}

/** A sheet's material at trace size, snapped to the full photo's edges: the tracer's input. */
export interface SheetRequest {
  type: 'sheet';
  id: number;
  assetId: string;
  blob: Blob;
  /** The window's part of the full photo. */
  crop: PhotoCrop;
  material: Uint8Array;
  width: number;
  height: number;
  bridges: Bridge[];
  bridgeWidthPx: number;
  size: { width: number; height: number };
}

export interface SheetResult {
  input: RasterSource;
}

/** One piece's picture: the window of the full photo with everything else transparent, as PNG. */
export interface PictureRequest {
  type: 'picture';
  id: number;
  assetId: string;
  blob: Blob;
  crop: PhotoCrop;
  /** 1 where the piece is, window-cropped at working resolution. */
  mask: Uint8Array;
  width: number;
  height: number;
  /** Longest side of the PNG; the photo's own resolution when larger. */
  maxSide: number;
}

export interface PictureResult {
  png: Blob;
  width: number;
  height: number;
}

export type ShadowboxRequest =
  DecodeRequest | EstimateRequest | AnalyzeRequest | SheetRequest | PictureRequest;

export type ShadowboxResponse =
  | {
      id: number;
      ok: true;
      result: DecodeResult | EstimateResult | AnalyzeResult | SheetResult | PictureResult;
    }
  | { id: number; ok: false; error: string };

export type { PixelRect };
