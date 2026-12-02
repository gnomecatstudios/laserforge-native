/**
 * Material test grid: a block of squares, each burned at its own mix of two settings (power across,
 * speed down, say), labelled along the top and left, to find the right settings for a material.
 *
 * A layer carries the burn settings, so every square gets a layer of its own; the labels share one.
 * The grid is laid out Y-up in its own space, squares from (0, 0), and comes back as one block of
 * layers and objects for the caller to place on the bed and group.
 */
import { multiply, pathsBounds, rotation, transformRect, translation } from 'libopenlaser/geometry';
import type { Mat2D, Rect } from 'libopenlaser/geometry';
import {
  DEFAULT_FILL_SETTINGS,
  defaultLayer,
  rectanglePath,
  textPlaceholderSize,
} from 'libopenlaser/project';
import type { Id, Layer, SceneObject, TextObject, VectorObject } from 'libopenlaser/project';
import { DEFAULT_TEXT_FONT } from 'libopenlaser/fonts';

/** What an axis of the grid changes from square to square. */
export type TestParameter = 'power' | 'speed' | 'passes' | 'interval';

/** Fill engraves the squares; line burns their outlines, to test cuts and scores. */
export type TestMode = 'fill' | 'line';

/** Most squares along one axis. 10 × 10 is already a hundred layers. */
export const MAX_TEST_STEPS = 10;

export const TEST_GROUP_NAME = 'Material test';
export const TEST_LABEL_LAYER_NAME = 'Test labels';

export interface TestAxis {
  parameter: TestParameter;
  /** Stored units: mm/min, percent, passes, mm. */
  values: number[];
}

/** The settings of one square, in stored units. */
export interface TestSettings {
  speed: number;
  power: number;
  passes: number;
  /** Fill line interval, mm. */
  interval: number;
}

export interface MaterialTestSpec {
  mode: TestMode;
  /** Changes left to right. */
  columns: TestAxis;
  /** Changes top to bottom. */
  rows: TestAxis;
  /** The settings neither axis changes. */
  base: TestSettings;
  /** mm. */
  cell: { width: number; height: number; gap: number };
  /** Label text size (mm) and the fill settings that engrave the labels; null for no labels. */
  labels: { size: number; speed: number; power: number } | null;
  laserSourceId?: Id;
  airAssist: boolean;
}

/** How values read on the labels and in layer names, in the units the user works in. */
export interface TestFormat {
  /** A value on its own, for the axis labels: "40", "3000". */
  value(parameter: TestParameter, value: number): string;
  /** A value with its unit, for layer names: "40%", "3000 mm/min". */
  named(parameter: TestParameter, value: number): string;
  /** An axis title: "Power (%)", "Speed (mm/min)". */
  title(parameter: TestParameter): string;
}

/** A label's outlines from the font, made ahead so labels can be centred on their squares. */
export type LabelOutline = Pick<TextObject, 'paths' | 'blockHeight' | 'outlineVersion' | 'missingGlyphs'>;

export interface MaterialTest {
  /** In burn order: the squares row by row, then the labels. */
  layers: Layer[];
  objects: SceneObject[];
  /** Everything, in the grid's own space. */
  bounds: Rect;
}

/**
 * `steps` values from `from` to `to`, evenly spaced and rounded to `decimals`, in the units they
 * are typed in. Values that round to the same number appear once, so 1 to 3 passes in 5 steps
 * gives 1, 2, 3.
 */
export function stepValues(from: number, to: number, steps: number, decimals = 0): number[] {
  const n = Math.max(1, Math.min(MAX_TEST_STEPS, Math.round(steps)));
  const factor = 10 ** decimals;
  const values: number[] = [];
  for (let i = 0; i < n; i++) {
    const raw = n === 1 ? from : from + ((to - from) * i) / (n - 1);
    const value = Math.round(raw * factor) / factor;
    if (!values.some((v) => Math.abs(v - value) < 1e-9)) values.push(value);
  }
  return values;
}

/** The settings of the square in row `row`, column `column`. */
export function cellSettings(spec: MaterialTestSpec, row: number, column: number): TestSettings {
  return {
    ...spec.base,
    [spec.columns.parameter]: spec.columns.values[column],
    [spec.rows.parameter]: spec.rows.values[row],
  };
}

/**
 * How hard a square burns, for its color: energy per area grows with power and passes, and falls
 * with speed and (for fills) the gap between lines.
 */
export function burnEnergy(mode: TestMode, s: TestSettings): number {
  const spacing = mode === 'fill' ? Math.max(s.interval, 1e-6) : 1;
  return (s.power * s.passes) / Math.max(s.speed, 1e-6) / spacing;
}

/** Light amber for the gentlest square, through red, to dark brown for the hardest burn. */
const BURN_RAMP = ['#F2B33D', '#C0392B', '#6B2E1A'] as const;

/** The color at `t` (0–1) along the burn ramp. */
export function burnColor(t: number): string {
  const u = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0)) * (BURN_RAMP.length - 1);
  const i = Math.min(BURN_RAMP.length - 2, Math.floor(u));
  const f = u - i;
  const rgb = (hex: string) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
  const a = rgb(BURN_RAMP[i]);
  const b = rgb(BURN_RAMP[i + 1]);
  return `#${a
    .map((v, k) =>
      Math.round(v + (b[k] - v) * f)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')
    .toUpperCase()}`;
}

/** What is wrong with the spec, or null when it can be built. */
export function materialTestIssue(spec: MaterialTestSpec): string | null {
  if (spec.columns.parameter === spec.rows.parameter) return 'Pick a different setting for each axis.';
  if (spec.mode === 'line' && [spec.columns.parameter, spec.rows.parameter].includes('interval'))
    return 'Line interval only applies to fill tests.';
  for (const axis of [spec.columns, spec.rows]) {
    if (!axis.values.length) return 'Each axis needs at least one value.';
    if (axis.values.length > MAX_TEST_STEPS) return `Use at most ${MAX_TEST_STEPS} steps on each axis.`;
  }
  const { width, height, gap } = spec.cell;
  if (!(width > 0 && height > 0 && gap >= 0)) return 'Squares need a size above zero.';
  if (spec.labels && !(spec.labels.size > 0)) return 'Labels need a size above zero.';
  return null;
}

/** Every label the grid will carry, so their outlines can be made before it is built. */
export function materialTestLabels(spec: MaterialTestSpec, format: TestFormat): string[] {
  if (!spec.labels) return [];
  const texts = [
    format.title(spec.columns.parameter),
    format.title(spec.rows.parameter),
    ...spec.columns.values.map((v) => format.value(spec.columns.parameter, v)),
    ...spec.rows.values.map((v) => format.value(spec.rows.parameter, v)),
  ];
  return [...new Set(texts)];
}

/**
 * Builds the grid. `outlines` holds the labels' outlines by text; a label without one is laid out
 * from an estimate of its size and outlined later, like any text whose font is still loading.
 */
export function buildMaterialTest(
  spec: MaterialTestSpec,
  format: TestFormat,
  options: { makeId: () => Id; outlines?: ReadonlyMap<string, LabelOutline> },
): MaterialTest {
  const issue = materialTestIssue(spec);
  if (issue) throw new Error(issue);
  const { makeId, outlines = new Map() } = options;
  const { width: w, height: h, gap } = spec.cell;
  const columns = spec.columns.values.length;
  const rows = spec.rows.values.length;
  const gridWidth = columns * w + (columns - 1) * gap;
  const gridHeight = rows * h + (rows - 1) * gap;

  const settings = Array.from({ length: rows }, (_, r) =>
    Array.from({ length: columns }, (_, c) => cellSettings(spec, r, c)),
  );
  const energies = settings.flat().map((s) => Math.log(burnEnergy(spec.mode, s)));
  const low = Math.min(...energies);
  const high = Math.max(...energies);
  const shade = (s: TestSettings) =>
    burnColor(high - low > 1e-9 ? (Math.log(burnEnergy(spec.mode, s)) - low) / (high - low) : 0.5);

  const layers: Layer[] = [];
  const objects: SceneObject[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const s = settings[r][c];
      const name = `${format.named(spec.columns.parameter, spec.columns.values[c])} · ${format.named(
        spec.rows.parameter,
        spec.rows.values[r],
      )}`;
      const layer = defaultLayer({
        id: makeId(),
        mode: spec.mode,
        name,
        color: shade(s),
        speed: s.speed,
        power: s.power,
        passes: s.passes,
        airAssist: spec.airAssist,
        ...(spec.laserSourceId ? { laserSourceId: spec.laserSourceId } : {}),
        ...(spec.mode === 'fill' ? { fill: { ...DEFAULT_FILL_SETTINGS, interval: s.interval } } : {}),
      });
      layers.push(layer);
      const square: VectorObject = {
        id: makeId(),
        kind: 'vector',
        layerId: layer.id,
        name,
        locked: false,
        visible: true,
        transform: translation(c * (w + gap), (rows - 1 - r) * (h + gap)),
        paths: [rectanglePath(w, h)],
      };
      objects.push(square);
    }
  }

  let bounds: Rect = { minX: 0, minY: 0, maxX: gridWidth, maxY: gridHeight };
  if (spec.labels) {
    const labels = spec.labels;
    const layer = defaultLayer({
      id: makeId(),
      mode: 'fill',
      name: TEST_LABEL_LAYER_NAME,
      color: '#E7E9EB',
      speed: labels.speed,
      power: labels.power,
      airAssist: spec.airAssist,
      ...(spec.laserSourceId ? { laserSourceId: spec.laserSourceId } : {}),
    });
    layers.push(layer);
    const pad = labels.size * 0.6;
    const placed: TextObject[] = [];
    /**
     * A label whose ink, turned by `degrees`, has its point (ax, ay) — fractions of its width and
     * height — at `at`.
     */
    const label = (text: string, at: { x: number; y: number }, ax: number, ay: number, degrees = 0) => {
      const object = labelObject(text, labels.size, layer.id, makeId(), outlines.get(text));
      const turn: Mat2D = degrees ? rotation(degrees) : [1, 0, 0, 1, 0, 0];
      const ink = transformRect(turn, inkBounds(object));
      const dx = at.x - (ink.minX + ax * (ink.maxX - ink.minX));
      const dy = at.y - (ink.minY + ay * (ink.maxY - ink.minY));
      const transform = multiply(translation(dx, dy), turn);
      placed.push({ ...object, transform });
      return transformRect(transform, inkBounds(object));
    };

    const columnLabels = spec.columns.values.map((v, c) =>
      label(
        format.value(spec.columns.parameter, v),
        { x: c * (w + gap) + w / 2, y: gridHeight + pad },
        0.5,
        0,
      ),
    );
    const columnTop = Math.max(...columnLabels.map((b) => b.maxY));
    label(format.title(spec.columns.parameter), { x: gridWidth / 2, y: columnTop + pad }, 0.5, 0);
    const rowLabels = spec.rows.values.map((v, r) =>
      label(format.value(spec.rows.parameter, v), { x: -pad, y: (rows - 1 - r) * (h + gap) + h / 2 }, 1, 0.5),
    );
    const rowLeft = Math.min(...rowLabels.map((b) => b.minX));
    // Read bottom to top, like the side of a chart.
    label(format.title(spec.rows.parameter), { x: rowLeft - pad, y: gridHeight / 2 }, 1, 0.5, 90);

    for (const text of placed) {
      bounds = unite(bounds, transformRect(text.transform, inkBounds(text)));
      objects.push(text);
    }
  }
  return { layers, objects, bounds };
}

/** A one-line label in the default font, with its outlines when they were made ahead. */
function labelObject(text: string, size: number, layerId: Id, id: Id, outline?: LabelOutline): TextObject {
  return {
    id,
    kind: 'text',
    layerId,
    name: text,
    locked: false,
    visible: true,
    transform: [1, 0, 0, 1, 0, 0],
    text,
    fontFamily: DEFAULT_TEXT_FONT.family,
    fontSize: size,
    fontWeight: DEFAULT_TEXT_FONT.weight,
    italic: false,
    align: 'left',
    lineHeight: 1.2,
    letterSpacing: 0,
    paths: [],
    ...outline,
  };
}

/** The label's ink in its own space; the whole text block while it has no outlines. */
function inkBounds(text: TextObject): Rect {
  const ink = text.paths.length ? pathsBounds(text.paths) : null;
  if (ink) return ink;
  const size = textPlaceholderSize(text);
  return { minX: 0, minY: 0, maxX: size.width, maxY: text.blockHeight ?? size.height };
}

function unite(a: Rect, b: Rect): Rect {
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  };
}
