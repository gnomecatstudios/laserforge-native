/**
 * The box: every sheet is the same outer size, with a frame of the same width all around, so the
 * sheets line up when stacked. The photo fills the window inside the frame. Optional corner holes
 * take alignment pins or dowels; the sheet number is engraved in the bottom of the frame.
 *
 * Lengths are mm in a sheet's own space: Y up, origin at the outer bottom-left corner.
 */
import type { PathData, Vec2 } from '../geometry/types';
import type { BoxSettings, CutSettings } from './types';

export const DEFAULT_BOX_SETTINGS: Readonly<BoxSettings> = Object.freeze({
  width: 200,
  height: 150,
  lockAspect: true,
  frameWidth: 12,
  thickness: 3,
  holes: true,
  holeDiameter: 3,
  backPanel: true,
  spacers: false,
  numbers: true,
  numberHeight: 4,
  fillBehind: false,
  bridgeWidth: 3,
  minFeature: 1.5,
});

export const DEFAULT_CUT_SETTINGS: Readonly<CutSettings> = Object.freeze({
  threshold: 128,
  smoothing: 40,
  minShape: 2,
  autoBridge: true,
});

/** Smallest window side, mm. */
export const MIN_WINDOW = 10;

export interface MmRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The opening inside the frame, where the photo goes. */
export function windowRect(s: Pick<BoxSettings, 'width' | 'height' | 'frameWidth'>): MmRect {
  const f = s.frameWidth;
  return { x: f, y: f, width: Math.max(0, s.width - 2 * f), height: Math.max(0, s.height - 2 * f) };
}

/** Outer height that gives the window the photo's proportions (`aspect` = width / height). */
export function heightForAspect(width: number, frameWidth: number, aspect: number): number {
  const inner = Math.max(MIN_WINDOW, width - 2 * frameWidth);
  return inner / Math.max(1e-6, aspect) + 2 * frameWidth;
}

/** Settings made consistent: sizes clamped, and the height following the photo when locked. */
export function normalizeBox(s: BoxSettings, photoAspect: number): BoxSettings {
  const frameWidth = Math.max(0, s.frameWidth);
  const width = Math.max(2 * frameWidth + MIN_WINDOW, s.width);
  const height = s.lockAspect
    ? heightForAspect(width, frameWidth, photoAspect)
    : Math.max(2 * frameWidth + MIN_WINDOW, s.height);
  return {
    ...s,
    width,
    height,
    frameWidth,
    thickness: Math.max(0.1, s.thickness),
    holeDiameter: Math.max(0.5, s.holeDiameter),
    numberHeight: Math.max(1, s.numberHeight),
    bridgeWidth: Math.max(0.2, s.bridgeWidth),
    minFeature: Math.max(0, s.minFeature),
  };
}

/**
 * The part of the photo (in its pixels) shown in the window: all of it when the proportions match,
 * otherwise the centered part that fills the window.
 */
export function photoCrop(
  photoWidth: number,
  photoHeight: number,
  windowAspect: number,
): { x: number; y: number; width: number; height: number } {
  const aspect = photoWidth / photoHeight;
  if (Math.abs(aspect - windowAspect) < 1e-3 * aspect)
    return { x: 0, y: 0, width: photoWidth, height: photoHeight };
  if (aspect > windowAspect) {
    const width = photoHeight * windowAspect;
    return { x: (photoWidth - width) / 2, y: 0, width, height: photoHeight };
  }
  const height = photoWidth / windowAspect;
  return { x: 0, y: (photoHeight - height) / 2, width: photoWidth, height };
}

/** Centers of the corner holes, in the middle of the frame. */
export function holeCenters(s: Pick<BoxSettings, 'width' | 'height' | 'frameWidth'>): Vec2[] {
  const h = s.frameWidth / 2;
  return [
    { x: h, y: h },
    { x: s.width - h, y: h },
    { x: s.width - h, y: s.height - h },
    { x: h, y: s.height - h },
  ];
}

/** Where a sheet's number goes: centered in the bottom of the frame. */
export function numberPlacement(s: BoxSettings): { center: Vec2; height: number } {
  const height = Math.min(s.numberHeight, s.frameWidth * 0.6);
  return { center: { x: s.width / 2, y: s.frameWidth / 2 }, height };
}

/** Things about the settings that will not work, in words. */
export function boxIssues(s: BoxSettings): string[] {
  const issues: string[] = [];
  const window = windowRect(s);
  if (window.width < MIN_WINDOW || window.height < MIN_WINDOW)
    issues.push('The frame leaves almost no window. Make the box bigger or the frame narrower.');
  if (s.holes && s.holeDiameter + 2 > s.frameWidth)
    issues.push(`Alignment holes need a frame at least ${s.holeDiameter + 2} mm wide.`);
  if (s.numbers && s.frameWidth < 3) issues.push('The frame is too narrow to engrave the layer numbers in.');
  return issues;
}

/** Depth of the stacked box: sheets, plus a spacer between each pair when spacers are on. */
export function stackDepth(s: BoxSettings, sheets: number): number {
  const spacers = s.spacers ? Math.max(0, sheets - 1) : 0;
  return (sheets + spacers) * s.thickness;
}

/** A closed rectangle, counter-clockwise. */
export function rectPath(x: number, y: number, width: number, height: number): PathData {
  return {
    closed: true,
    start: { x, y },
    segments: [
      { type: 'L', to: { x: x + width, y } },
      { type: 'L', to: { x: x + width, y: y + height } },
      { type: 'L', to: { x, y: y + height } },
      { type: 'L', to: { x, y } },
    ],
  };
}

/** A closed circle from four cubic Béziers. */
export function circlePath(cx: number, cy: number, r: number): PathData {
  const k = 0.5522847498 * r;
  return {
    closed: true,
    start: { x: cx + r, y: cy },
    segments: [
      { type: 'C', c1: { x: cx + r, y: cy + k }, c2: { x: cx + k, y: cy + r }, to: { x: cx, y: cy + r } },
      { type: 'C', c1: { x: cx - k, y: cy + r }, c2: { x: cx - r, y: cy + k }, to: { x: cx - r, y: cy } },
      { type: 'C', c1: { x: cx - r, y: cy - k }, c2: { x: cx - k, y: cy - r }, to: { x: cx, y: cy - r } },
      { type: 'C', c1: { x: cx + k, y: cy - r }, c2: { x: cx + r, y: cy - k }, to: { x: cx + r, y: cy } },
    ],
  };
}

/** The cuts every sheet shares: the outer edge and, when on, the corner holes. */
export function frameCuts(s: BoxSettings): PathData[] {
  const cuts = [rectPath(0, 0, s.width, s.height)];
  if (s.holes) for (const c of holeCenters(s)) cuts.push(circlePath(c.x, c.y, s.holeDiameter / 2));
  return cuts;
}

/** A spacer sheet: the frame alone, its whole window cut out. */
export function spacerCuts(s: BoxSettings): PathData[] {
  const w = windowRect(s);
  return [...frameCuts(s), rectPath(w.x, w.y, w.width, w.height)];
}
