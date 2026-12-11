/**
 * Toolpath preview (SPEC §9.2): burns shaded by power, travel dashed. Moves are batched into
 * bed-space Path2D chunks once per MoveList, so a million-segment job redraws with a few dozen
 * native stroke calls. The scrubber position draws whole chunks plus a short tail. Stepping
 * through all layers at once draws the same share of every layer's moves.
 */
import type { LayerStart, MoveList } from 'libopenlaser/cam';
import { bedToScreenMatrix, type BedFrame, type View } from './viewport';

/** Power shades from soft to full Signal. */
export const POWER_BUCKETS = 6;
const CHUNK_MOVES = 16_384;

interface Chunk {
  /** Exclusive end index into the move list. */
  end: number;
  burns: Path2D[];
  travel: Path2D;
}

export interface PreviewGeometry {
  moves: MoveList;
  chunks: Chunk[];
}

const cache = new WeakMap<MoveList, PreviewGeometry>();

export function bucketOf(power: number): number {
  return Math.min(POWER_BUCKETS - 1, Math.max(0, Math.ceil(power * POWER_BUCKETS) - 1));
}

export function previewGeometry(moves: MoveList): PreviewGeometry {
  let geometry = cache.get(moves);
  if (geometry) return geometry;
  const chunks: Chunk[] = [];
  const { coords, power, rapid, count } = moves;
  for (let start = 0; start < count; start += CHUNK_MOVES) {
    const end = Math.min(count, start + CHUNK_MOVES);
    const burns = Array.from({ length: POWER_BUCKETS }, () => new Path2D());
    const travel = new Path2D();
    for (let i = start; i < end; i++) {
      const o = i * 4;
      const target = rapid[i] || power[i] <= 0 ? travel : burns[bucketOf(power[i])];
      target.moveTo(coords[o], coords[o + 1]);
      target.lineTo(coords[o + 2], coords[o + 3]);
    }
    chunks.push({ end, burns, travel });
  }
  geometry = { moves, chunks };
  cache.set(moves, geometry);
  return geometry;
}

/** Moves `from` up to (not including) `to`. */
export type MoveRange = readonly [from: number, to: number];

/** One layer's moves, in run order, for stepping through all layers at once. */
export interface LayerSpan {
  layerId: string;
  /** Where the layer runs in the move list; more than one when the job comes back to it. */
  ranges: MoveRange[];
  /** Moves across all of its ranges. */
  count: number;
}

const spanCache = new WeakMap<MoveList, { starts: readonly LayerStart[]; spans: LayerSpan[] }>();

/**
 * Each layer's moves, in the order the layers first run. A layer's stretch runs from its first
 * line to the next layer's; the job's opening lines go with the first layer and its closing
 * lines with the last. Empty when the job has no layers (a G-code file).
 */
export function layerSpans(moves: MoveList, starts: readonly LayerStart[]): LayerSpan[] {
  const cached = spanCache.get(moves);
  if (cached?.starts === starts) return cached.spans;
  const byLayer = new Map<string, LayerSpan>();
  starts.forEach((start, i) => {
    const from = i === 0 ? 0 : moveIndexForLine(moves, start.line);
    const next = starts[i + 1];
    const to = next ? moveIndexForLine(moves, next.line) : moves.count;
    if (to <= from) return;
    let span = byLayer.get(start.layerId);
    if (!span) byLayer.set(start.layerId, (span = { layerId: start.layerId, ranges: [], count: 0 }));
    span.ranges.push([from, to]);
    span.count += to - from;
  });
  const spans = [...byLayer.values()];
  spanCache.set(moves, { starts, spans });
  return spans;
}

/** Steps through all layers at once: one per move of the longest layer. */
export function layerSteps(spans: readonly LayerSpan[]): number {
  return spans.reduce((most, span) => Math.max(most, span.count), 0);
}

/**
 * What shows at `step` of `steps` when stepping through all layers at once: every layer drawn
 * to the same share of its own moves, so they start and finish together. `ranges` are sorted;
 * `heads` holds, per layer under way, the move count `headAt` takes for where its head is.
 */
export function layerProgress(
  spans: readonly LayerSpan[],
  step: number,
  steps: number,
): { ranges: MoveRange[]; heads: number[] } {
  const share = steps > 0 ? Math.min(1, Math.max(0, step / steps)) : 1;
  const ranges: MoveRange[] = [];
  const heads: number[] = [];
  for (const span of spans) {
    let left = Math.round(span.count * share);
    if (left <= 0) continue;
    let end = 0;
    for (const [from, to] of span.ranges) {
      if (left <= 0) break;
      end = Math.min(to, from + left);
      ranges.push([from, end]);
      left -= end - from;
    }
    heads.push(end);
  }
  ranges.sort((a, b) => a[0] - b[0]);
  return { ranges, heads };
}

/** Index of the first move produced by G-code line `line` or later. */
export function moveIndexForLine(moves: MoveList, line: number): number {
  let lo = 0;
  let hi = moves.count;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (moves.line[mid] < line) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export interface PreviewColors {
  burnLow: string;
  burnHigh: string;
  travel: string;
}

/** Mixes two #rrggbb colors. */
export function mix(a: string, b: string, t: number): string {
  const pa = parseHex(a);
  const pb = parseHex(b);
  if (!pa || !pb) return t < 0.5 ? a : b;
  const c = pa.map((v, i) => Math.round(v + (pb[i] - v) * t));
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
}

function parseHex(hex: string): number[] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Draws moves [0, upTo) of the job. */
export function drawPreview(
  ctx: CanvasRenderingContext2D,
  geometry: PreviewGeometry,
  upTo: number,
  view: View,
  bed: BedFrame,
  colors: PreviewColors,
): void {
  drawPreviewRanges(ctx, geometry, [[0, upTo]], view, bed, colors);
}

/**
 * Draws the moves inside `ranges`. Chunks a range covers whole come from the cache; the moves of
 * partly covered chunks are batched once and drawn last.
 */
export function drawPreviewRanges(
  ctx: CanvasRenderingContext2D,
  geometry: PreviewGeometry,
  ranges: readonly MoveRange[],
  view: View,
  bed: BedFrame,
  colors: PreviewColors,
): void {
  const m = bedToScreenMatrix(view, bed);
  const base = ctx.getTransform();
  ctx.save();
  ctx.setTransform(base.multiply(new DOMMatrix(m)));
  // Line widths are in bed units under this transform.
  const px = 1 / view.zoom;
  const shades = Array.from({ length: POWER_BUCKETS }, (_, i) =>
    mix(colors.burnLow, colors.burnHigh, i / (POWER_BUCKETS - 1)),
  );
  const spans = mergeRanges(ranges);
  const partBurns = shades.map(() => new Path2D());
  const partTravel = new Path2D();

  let start = 0;
  for (const chunk of geometry.chunks) {
    if (start >= (spans.at(-1)?.[1] ?? 0)) break;
    if (spans.some(([from, to]) => from <= start && chunk.end <= to)) {
      strokeMoves(ctx, chunk.burns, chunk.travel, shades, colors.travel, px);
    } else {
      for (const [from, to] of spans) {
        addMoves(geometry.moves, Math.max(from, start), Math.min(to, chunk.end), partBurns, partTravel);
      }
    }
    start = chunk.end;
  }
  strokeMoves(ctx, partBurns, partTravel, shades, colors.travel, px);
  ctx.restore();
}

/** Sorted, with overlapping and touching ranges joined, so a chunk two ranges share reads as covered. */
function mergeRanges(ranges: readonly MoveRange[]): [number, number][] {
  const merged: [number, number][] = [];
  for (const [from, to] of [...ranges].sort((a, b) => a[0] - b[0])) {
    if (to <= from) continue;
    const last = merged.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else merged.push([from, to]);
  }
  return merged;
}

function addMoves(moves: MoveList, from: number, to: number, burns: Path2D[], travel: Path2D): void {
  for (let i = from; i < to; i++) {
    const o = i * 4;
    const target = moves.rapid[i] || moves.power[i] <= 0 ? travel : burns[bucketOf(moves.power[i])];
    target.moveTo(moves.coords[o], moves.coords[o + 1]);
    target.lineTo(moves.coords[o + 2], moves.coords[o + 3]);
  }
}

function strokeMoves(
  ctx: CanvasRenderingContext2D,
  burns: readonly Path2D[],
  travelPath: Path2D,
  shades: string[],
  travel: string,
  px: number,
): void {
  ctx.globalAlpha = 0.55;
  ctx.setLineDash([3 * px, 3 * px]);
  ctx.strokeStyle = travel;
  ctx.lineWidth = px;
  ctx.stroke(travelPath);
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);
  ctx.lineWidth = 1.4 * px;
  burns.forEach((path, i) => {
    ctx.strokeStyle = shades[i];
    ctx.stroke(path);
  });
}

/** End point of move `index - 1`: where the head is after `index` moves. */
export function headAt(moves: MoveList, index: number): { x: number; y: number } | null {
  if (index <= 0 || moves.count === 0) return null;
  const o = (Math.min(index, moves.count) - 1) * 4;
  return { x: moves.coords[o + 2], y: moves.coords[o + 3] };
}
