/**
 * Shadow box layers: one photo split by depth into stacked sheets (background, midground,
 * foreground and any more), plus hand-picked focal points, each cut from its own sheet.
 *
 * Everything here is pure and DOM-free, so it runs in workers and tests alike. Rasters are
 * row-major, row 0 at the top, like ImageData.
 */
import type { RasterSource } from '../cam/types';
import type { Vec2 } from '../geometry/types';

export type { RasterSource };

/** Depth per pixel at the working resolution, 0 = farthest, 1 = nearest. */
export interface DepthField {
  width: number;
  height: number;
  depth: Float32Array;
  /** 1 where the photo has something (opaque), 0 where it is transparent. */
  opaque: Uint8Array;
}

/** A pixel rectangle, x0/y0 inclusive, x1/y1 exclusive. */
export interface PixelRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** A depth band: the pixels whose depth falls between two cutoffs. Ordered far to near. */
export interface ShadowZone {
  id: string;
  name: string;
  /** Tint in the preview, and the layer color. */
  color: string;
  /** Deleted zones keep their band (so the others keep their extent) but make no layer. */
  deleted?: boolean;
}

/** A subject picked by hand. It takes its pixels from whichever zone they were in. */
export interface FocalPoint {
  id: string;
  name: string;
  color: string;
}

/** A straight tab that holds a floating piece to the rest of its sheet. Window coordinates, 0..1. */
export interface Bridge {
  /** The piece of the sheet that would fall out. */
  pieceId: string;
  a: Vec2;
  b: Vec2;
}

export interface BoxSettings {
  /** Finished outer size, mm. */
  width: number;
  height: number;
  /** Height follows the photo's proportions; otherwise the photo is cropped to fill the window. */
  lockAspect: boolean;
  /** Shared outer frame on every sheet, mm. */
  frameWidth: number;
  /** Sheet thickness, mm. */
  thickness: number;
  /** Corner alignment holes through every sheet. */
  holes: boolean;
  /** mm */
  holeDiameter: number;
  /** A solid sheet behind everything. */
  backPanel: boolean;
  /** Frame-only sheets between the layers, to space them apart. */
  spacers: boolean;
  /** Engrave each sheet's number in its frame. */
  numbers: boolean;
  /** mm */
  numberHeight: number;
  /**
   * Each sheet also continues, as plain material, under the sheets in front of it, so no gaps show
   * through when the layers are spaced apart. Off: each sheet holds only its own part.
   */
  fillBehind: boolean;
  /** Width of the tabs that hold floating pieces on, mm. */
  bridgeWidth: number;
  /** Parts narrower than this are flagged as fragile, mm. */
  minFeature: number;
}

/** How a sheet's outline is traced. */
export interface CutSettings {
  /** 0..255: where a soft edge is cut. Higher keeps more material. */
  threshold: number;
  /** 0..100: how loosely the outline follows the pixels. */
  smoothing: number;
  /** Shapes and holes smaller than this are dropped, mm². */
  minShape: number;
  /** Tie pieces that would fall out to the rest of their sheet with bridges, when layers are made. */
  autoBridge: boolean;
}

/** A sheet the split made a layer for: a piece (`z:<zone id>` or `f:<focal id>`), `back` or `spacer`. */
export interface ShadowBoxPiece {
  key: string;
  layerId: string;
  /** Its number, engraved from the shared numbers layer. */
  numberId?: string;
}

/**
 * A shadow box split kept with the project, so it can be opened again and changed, and its layers
 * remade with their own laser settings kept.
 */
export interface ShadowBoxRecord {
  /** The photo that was split. Kept even after its image is replaced by the layers. */
  photoAssetId: string;
  /** Depth at the working size, a PNG packed by `packDepth`. */
  depthAssetId: string;
  /** Hand edits at the working size, a PNG: red = zone map, green = focal map. */
  mapsAssetId: string;
  /** Model the depth came from; `manual` when the zones were painted by hand. */
  model: string;
  cutoffs: number[];
  zones: ShadowZone[];
  focals: FocalPoint[];
  /** Piece keys, back to front. */
  stack: string[];
  hidden: string[];
  /** Suggested extra layers the user turned down, by cutoff. */
  dismissed: number[];
  bridges: Bridge[];
  cut: CutSettings;
  box: BoxSettings;
  /** Layers made from the split, back to front. */
  pieces: ShadowBoxPiece[];
  /** The shared layer the sheet numbers are engraved on. */
  numbersLayerId?: string;
}
