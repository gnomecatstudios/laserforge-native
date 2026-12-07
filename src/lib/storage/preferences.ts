import type { ErrorPolicy } from 'libopenlaser/machine';

export type ThemePreference = 'system' | 'dark' | 'light';

/** How lengths and speeds read on screen. Projects, profiles and G-code always stay in millimetres. */
export type UnitSystem = 'metric' | 'imperial';

/** What Frame traces: the rectangle around the design, or its convex outline (a rubber band). */
export type FrameShape = 'box' | 'outline';

/** How Bitmap mode draws the original: what shows through transparent areas, and the selection tint. */
export interface BitmapViewColors {
  /** The two colors of the checkerboard behind transparent pixels, as #rrggbb. Equal for a solid fill. */
  backdrop: [string, string];
  /** Tint over selected pixels in the Separate tab, as #rrggbb. */
  highlight: string;
}

export const DEFAULT_BITMAP_VIEW: BitmapViewColors = {
  backdrop: ['#f5f5f5', '#cccccc'],
  highlight: '#ff00aa',
};

/**
 * The material a relief is engraved into, as measured, mm; 0 when not set. Depth mode keeps the
 * deepest point of a depth map to `maxDepthMm`, using `fullDepthMm` (how deep full power burns
 * with the depth layer's settings) to turn it into a share of full depth.
 */
export interface DepthMaterial {
  /** How thick the material in the machine actually is. */
  thicknessMm: number;
  /** The deepest the relief may go into it. */
  maxDepthMm: number;
  /** How deep black (full power) burns, measured on a scrap. */
  fullDepthMm: number;
}

export const NO_DEPTH_MATERIAL: Readonly<DepthMaterial> = Object.freeze({
  thicknessMm: 0,
  maxDepthMm: 0,
  fullDepthMm: 0,
});

/** Canvas grid spacing, mm: the default matches the grid the bed has always shown. */
export const DEFAULT_GRID_MM = 10;
export const MIN_GRID_MM = 0.1;
export const MAX_GRID_MM = 200;

export interface Preferences {
  theme: ThemePreference;
  /** Metric shows mm and mm/min (or mm/s); imperial shows inches and in/min (or in/s). */
  units: UnitSystem;
  /** Play a short chime when a job starts, finishes, stops or fails. */
  jobSounds: boolean;
  /** Status poll interval while idle, ms. */
  statusPollMs: number;
  errorPolicy: ErrorPolicy;
  /** Hide `?` status traffic and `ok` lines in the console. */
  quietConsole: boolean;
  /** Keep the console scrolled to the newest line. */
  consoleAutoScroll: boolean;
  bitmapView: BitmapViewColors;
  frameShape: FrameShape;
  /** Depth mode's material, remembered so the next relief on the same stock holds to the same depth. */
  depthMaterial: DepthMaterial;
  /** Drawn points, dragged selections and dragged edges land on the canvas grid. Alt places freely. */
  snapToGrid: boolean;
  /** Spacing of the canvas grid's lines from the bed origin, mm. */
  gridSpacingMm: number;
  debug: {
    gcodeComments: boolean;
    disableOptimizer: boolean;
    leadingZero: boolean;
  };
}

export function defaultPreferences(): Preferences {
  return {
    theme: 'system',
    units: 'metric',
    jobSounds: true,
    statusPollMs: 200,
    errorPolicy: 'stop',
    quietConsole: true,
    consoleAutoScroll: true,
    bitmapView: { backdrop: [...DEFAULT_BITMAP_VIEW.backdrop], highlight: DEFAULT_BITMAP_VIEW.highlight },
    frameShape: 'box',
    depthMaterial: { ...NO_DEPTH_MATERIAL },
    snapToGrid: false,
    gridSpacingMm: DEFAULT_GRID_MM,
    debug: { gcodeComments: false, disableOptimizer: false, leadingZero: true },
  };
}

/** Merges stored values over defaults so new preference fields get sane values. */
export function normalizePreferences(stored: unknown): Preferences {
  const defaults = defaultPreferences();
  if (!stored || typeof stored !== 'object') return defaults;
  // homeBeforeFrame was removed: Frame now homes only when the machine has not homed yet.
  const { homeBeforeFrame: _removed, ...s } = stored as Partial<Preferences> & { homeBeforeFrame?: unknown };
  return {
    ...defaults,
    ...s,
    statusPollMs: Math.min(1000, Math.max(50, Number(s.statusPollMs) || defaults.statusPollMs)),
    bitmapView: normalizeBitmapView(s.bitmapView),
    frameShape: s.frameShape === 'outline' ? 'outline' : 'box',
    depthMaterial: normalizeDepthMaterial(s.depthMaterial),
    units: s.units === 'imperial' ? 'imperial' : 'metric',
    jobSounds: typeof s.jobSounds === 'boolean' ? s.jobSounds : defaults.jobSounds,
    snapToGrid: s.snapToGrid === true,
    gridSpacingMm: normalizeGridSpacing(s.gridSpacingMm),
    debug: { ...defaults.debug, ...(s.debug ?? {}) },
  };
}

/** A stored grid spacing held to the allowed range; anything that is not a positive number is the default. */
export function normalizeGridSpacing(stored: unknown): number {
  if (typeof stored !== 'number' || !Number.isFinite(stored) || stored <= 0) return DEFAULT_GRID_MM;
  return Math.min(MAX_GRID_MM, Math.max(MIN_GRID_MM, stored));
}

const HEX = /^#[0-9a-f]{6}$/i;

function hexOr(value: unknown, fallback: string): string {
  return typeof value === 'string' && HEX.test(value) ? value.toLowerCase() : fallback;
}

/** Keeps stored Bitmap view colors that are valid #rrggbb and fills the rest from the defaults. */
export function normalizeBitmapView(stored: unknown): BitmapViewColors {
  const d = DEFAULT_BITMAP_VIEW;
  const s = (stored && typeof stored === 'object' ? stored : {}) as Partial<
    Record<keyof BitmapViewColors, unknown>
  >;
  const backdrop = Array.isArray(s.backdrop) ? s.backdrop : [];
  return {
    backdrop: [hexOr(backdrop[0], d.backdrop[0]), hexOr(backdrop[1], d.backdrop[1])],
    highlight: hexOr(s.highlight, d.highlight),
  };
}

/** Stored depth material lengths that are finite and in range; anything else is not set (0). */
export function normalizeDepthMaterial(stored: unknown): DepthMaterial {
  const s = (stored && typeof stored === 'object' ? stored : {}) as Partial<
    Record<keyof DepthMaterial, unknown>
  >;
  const length = (value: unknown, max: number) =>
    typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(0, value)) : 0;
  return {
    thicknessMm: length(s.thicknessMm, 200),
    maxDepthMm: length(s.maxDepthMm, 200),
    fullDepthMm: length(s.fullDepthMm, 50),
  };
}
