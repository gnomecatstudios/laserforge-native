/**
 * The open shadow box split: one photo, its depth, the zones and focal points it is split into,
 * and the hand edits. Editing happens on a working copy of about a megapixel; the full photo is
 * only read when layers are made or a picture is exported.
 *
 * Pixel ownership comes from three maps at the working size (see `composeOwners`): the depth with
 * the cutoffs, the zone map (areas moved to a zone by hand) and the focal map (focal points).
 * Undo steps keep the metadata and, for map edits, the rectangle of the maps that changed.
 */
import {
  composeOwners,
  DEFAULT_BOX_SETTINGS,
  DEFAULT_CUT_SETTINGS,
  DEFAULT_WAND,
  defaultCutoffs,
  depthHistogram,
  evenCutoffs,
  fillHoles,
  focalRemoveTable,
  forEachInCapsule,
  MAX_FOCALS,
  MAX_ZONES,
  NO_OWNER,
  normalizeBox,
  ownerCounts,
  packDepth,
  polygonMask,
  remap,
  suggestSplits,
  unionRect,
  unpackDepth,
  wandSelect,
  zoneInsertTable,
  zoneMergeTable,
  type BoxSettings,
  type Bridge,
  type CutSettings,
  type DepthField,
  type FocalPoint,
  type PixelRect,
  type RasterSource,
  type ShadowBoxRecord,
  type ShadowZone,
  type WandOptions,
  type ZoneSuggestion,
} from 'libopenlaser/shadowbox';
import type { Vec2 } from 'libopenlaser/geometry';
import { toOklab } from 'libopenlaser/trace';
import { errorMessage, reportError } from '$lib/ui/errors';
import { cacheDepth, cachedDepth, contentHash, depthKey } from './depth-cache';
import {
  downloadModel,
  forgetModel,
  modelBytes,
  modelLongSide,
  storedModel,
  useModelFile,
  workingPixels,
} from './depth-model';
import { decodeWorkingCopy, estimateDepth } from './worker-client';
import { pngToRaster, rasterToPng } from './png';

export type Status = 'idle' | 'loading' | 'model' | 'downloading' | 'estimating' | 'ready' | 'error';
export type Tool = 'wand' | 'lasso' | 'brush' | 'erase' | 'pan';
export type Stage = 'zones' | 'layer' | 'flat' | 'stacked';
export type Combine = 'replace' | 'add' | 'subtract';

export const ZONE_COLORS = [
  '#4C7DFF',
  '#35B979',
  '#FF8A3D',
  '#A970FF',
  '#26B8C4',
  '#D9B526',
  '#FF5FA2',
  '#B07A4F',
];
export const FOCAL_COLORS = [
  '#FF4D4D',
  '#FF3DD8',
  '#00C2FF',
  '#9BE22D',
  '#FFC400',
  '#7D5CFF',
  '#FF7A00',
  '#00D69E',
];
const ZONE_NAMES = ['Background', 'Midground', 'Foreground'];
const MAX_STEPS = 40;
/** Model id for a split whose zones were painted by hand. */
export const MANUAL = 'manual';

/** A sheet of the box: a zone or a focal point, in stack order. */
export interface Piece {
  key: string;
  kind: 'zone' | 'focal';
  /** Index among the zones or the focal points. */
  index: number;
  /** Owner number in the owner map. */
  owner: number;
  name: string;
  color: string;
}

interface Meta {
  cutoffs: number[];
  zones: ShadowZone[];
  focals: FocalPoint[];
  stack: string[];
  hidden: string[];
  dismissed: number[];
  bridges: Bridge[];
  pending: Uint8Array | null;
  target: string | null;
}

interface Step {
  meta: Meta;
  rect: PixelRect | null;
  zone: Uint8Array | null;
  focal: Uint8Array | null;
}

let ids = 0;
const newId = (prefix: string) => `${prefix}${Date.now().toString(36)}${(ids++).toString(36)}`;

export const zoneKey = (zone: { id: string }) => `z:${zone.id}`;
export const focalKey = (focal: { id: string }) => `f:${focal.id}`;

function crop(map: Uint8Array, width: number, r: PixelRect): Uint8Array {
  const w = r.x1 - r.x0;
  const out = new Uint8Array(w * (r.y1 - r.y0));
  for (let y = r.y0; y < r.y1; y++) out.set(map.subarray(y * width + r.x0, y * width + r.x1), (y - r.y0) * w);
  return out;
}

function paste(map: Uint8Array, width: number, r: PixelRect, part: Uint8Array): void {
  const w = r.x1 - r.x0;
  for (let y = r.y0; y < r.y1; y++)
    map.set(part.subarray((y - r.y0) * w, (y - r.y0 + 1) * w), y * width + r.x0);
}

export class ShadowSession {
  status = $state<Status>('idle');
  error = $state<string | null>(null);
  /** Download share, 0..1. */
  progress = $state(0);
  /** How the depth was found, in words, for the panel. */
  note = $state('');

  /** The photo's asset, and the image object it came from (null once replaced by layers). */
  assetId = $state<string | null>(null);
  imageId = $state<string | null>(null);
  name = $state('');
  photo = $state<{ width: number; height: number }>({ width: 0, height: 0 });
  blob: Blob | null = null;
  source = $state.raw<RasterSource | null>(null);
  field = $state.raw<DepthField | null>(null);
  model = $state(MANUAL);
  hist = $state.raw<Float64Array>(new Float64Array(256));

  cutoffs = $state.raw<number[]>([]);
  zones = $state.raw<ShadowZone[]>([]);
  focals = $state.raw<FocalPoint[]>([]);
  stack = $state.raw<string[]>([]);
  hidden = $state.raw<string[]>([]);
  dismissed = $state.raw<number[]>([]);
  bridges = $state.raw<Bridge[]>([]);
  cut = $state.raw<CutSettings>({ ...DEFAULT_CUT_SETTINGS });
  box = $state.raw<BoxSettings>({ ...DEFAULT_BOX_SETTINGS });

  zoneMap = new Uint8Array(0);
  focalMap = new Uint8Array(0);
  owners = new Uint8Array(0);
  /** Bumps whenever the owner map changes; `dirty` is the part not yet redrawn. */
  version = $state(0);
  dirty: PixelRect | 'all' | null = null;
  /** The selection made with the wand or lasso, waiting to become a focal point or join a layer. */
  pending = $state.raw<Uint8Array | null>(null);
  target = $state<string | null>(null);

  tool = $state<Tool>('wand');
  /** Brush diameter in working pixels. */
  brush = $state(24);
  wand = $state.raw<WandOptions>({ ...DEFAULT_WAND });
  stage = $state<Stage>('zones');

  private undoSteps = $state.raw<Step[]>([]);
  private redoSteps = $state.raw<Step[]>([]);
  private coalesceKey: string | null = null;
  private lab: Float32Array | null = null;
  private stroke: { zone: Uint8Array; focal: Uint8Array; meta: Meta; rect: PixelRect | null } | null = null;
  private ticket = 0;

  get width(): number {
    return this.field?.width ?? 0;
  }

  get height(): number {
    return this.field?.height ?? 0;
  }

  get ready(): boolean {
    return this.status === 'ready' && !!this.field;
  }

  get canUndo(): boolean {
    return this.undoSteps.length > 0;
  }

  get canRedo(): boolean {
    return this.redoSteps.length > 0;
  }

  /** The sheets, back to front. */
  get pieces(): Piece[] {
    const zones = this.zones;
    const focals = this.focals;
    const out: Piece[] = [];
    for (const key of this.stack) {
      const id = key.slice(2);
      if (key.startsWith('z:')) {
        const index = zones.findIndex((z) => z.id === id);
        if (index >= 0 && !zones[index].deleted)
          out.push({
            key,
            kind: 'zone',
            index,
            owner: index,
            name: zones[index].name,
            color: zones[index].color,
          });
      } else {
        const index = focals.findIndex((f) => f.id === id);
        if (index >= 0)
          out.push({
            key,
            kind: 'focal',
            index,
            owner: zones.length + index,
            name: focals[index].name,
            color: focals[index].color,
          });
      }
    }
    return out;
  }

  piece(key: string | null): Piece | null {
    return key ? (this.pieces.find((p) => p.key === key) ?? null) : null;
  }

  /** Pixels per owner number, for the current version. */
  counts(): Uint32Array {
    void this.version;
    return ownerCounts(this.owners);
  }

  /** Extra layers the depth suggests, waiting for approval. */
  get suggestions(): ZoneSuggestion[] {
    if (!this.field || this.model === MANUAL || this.zones.length >= MAX_ZONES) return [];
    return suggestSplits(this.hist, this.cutoffs, this.dismissed);
  }

  // ------------------------------------------------------------------ opening

  /** Starts a split of a photo: decodes the working copy, then finds the depth (or asks how). */
  async open(photo: { assetId: string; imageId: string | null; name: string; blob: Blob }): Promise<void> {
    // Resetting starts a new ticket: anything still running for the last photo is dropped.
    this.reset();
    const mine = this.ticket;
    this.assetId = photo.assetId;
    this.imageId = photo.imageId;
    this.name = photo.name;
    this.blob = photo.blob;
    this.status = 'loading';
    try {
      const decoded = await decodeWorkingCopy({
        assetId: photo.assetId,
        blob: photo.blob,
        maxPixels: workingPixels(),
      });
      if (mine !== this.ticket) return;
      this.source = decoded.source;
      this.photo = { width: decoded.sourceWidth, height: decoded.sourceHeight };
      this.box = normalizeBox(this.box, decoded.sourceWidth / decoded.sourceHeight);
      const stored = await storedModel();
      if (mine !== this.ticket) return;
      const cached = stored ? await this.fromCache(stored.key) : false;
      if (mine !== this.ticket) return;
      if (cached) this.status = 'ready';
      else if (stored) await this.estimate(stored.key);
      else this.status = 'model';
    } catch (error) {
      if (mine === this.ticket) this.fail(error);
    }
  }

  /** Reopens a split saved with the project. */
  async restore(
    record: ShadowBoxRecord,
    assets: Record<string, { data: Blob; name: string }>,
    imageId: string | null,
  ): Promise<void> {
    // Resetting starts a new ticket: anything still running for the last photo is dropped.
    this.reset();
    const mine = this.ticket;
    const photo = assets[record.photoAssetId];
    const depth = assets[record.depthAssetId];
    const maps = assets[record.mapsAssetId];
    if (!photo || !depth || !maps) {
      this.fail(new Error('This project’s shadow box split is missing its photo or depth.'));
      return;
    }
    this.assetId = record.photoAssetId;
    this.imageId = imageId;
    this.name = photo.name;
    this.blob = photo.data;
    this.status = 'loading';
    try {
      const [depthRaster, mapsRaster] = await Promise.all([pngToRaster(depth.data), pngToRaster(maps.data)]);
      const field = unpackDepth(depthRaster);
      const decoded = await decodeWorkingCopy({
        assetId: record.photoAssetId,
        blob: photo.data,
        maxPixels: field.width * field.height,
        size: { width: field.width, height: field.height },
      });
      if (mine !== this.ticket) return;
      this.source = decoded.source;
      this.photo = { width: decoded.sourceWidth, height: decoded.sourceHeight };
      const n = field.width * field.height;
      this.zoneMap = new Uint8Array(n);
      this.focalMap = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        this.zoneMap[i] = mapsRaster.data[i * 4];
        this.focalMap[i] = mapsRaster.data[i * 4 + 1];
      }
      this.model = record.model;
      this.cutoffs = [...record.cutoffs];
      this.zones = record.zones.map((z) => ({ ...z }));
      this.focals = record.focals.map((f) => ({ ...f }));
      this.stack = [...record.stack];
      this.hidden = [...record.hidden];
      this.dismissed = [...record.dismissed];
      this.bridges = record.bridges.map((b) => ({ ...b }));
      this.cut = { ...DEFAULT_CUT_SETTINGS, ...record.cut };
      this.box = { ...DEFAULT_BOX_SETTINGS, ...record.box };
      this.setField(field, false);
      this.target = this.pieces.at(-1)?.key ?? null;
      this.note = record.model === MANUAL ? 'Zones painted by hand.' : 'Depth saved with the project.';
      this.status = 'ready';
    } catch (error) {
      if (mine === this.ticket) this.fail(error);
    }
  }

  /** Forgets the split (closing the project, or another photo). */
  reset(): void {
    this.ticket++;
    this.status = 'idle';
    this.error = null;
    this.progress = 0;
    this.note = '';
    this.assetId = null;
    this.imageId = null;
    this.blob = null;
    this.source = null;
    this.field = null;
    this.model = MANUAL;
    this.cutoffs = [];
    this.zones = [];
    this.focals = [];
    this.stack = [];
    this.hidden = [];
    this.dismissed = [];
    this.bridges = [];
    this.cut = { ...DEFAULT_CUT_SETTINGS };
    this.box = { ...DEFAULT_BOX_SETTINGS };
    this.zoneMap = new Uint8Array(0);
    this.focalMap = new Uint8Array(0);
    this.owners = new Uint8Array(0);
    this.pending = null;
    this.target = null;
    this.lab = null;
    this.stroke = null;
    this.undoSteps = [];
    this.redoSteps = [];
    this.coalesceKey = null;
    this.stage = 'zones';
  }

  private fail(error: unknown): void {
    reportError(error, 'Shadow box');
    this.error = errorMessage(error);
    this.status = 'error';
  }

  private async cacheKey(model: string): Promise<string | null> {
    if (!this.blob || !this.source) return null;
    const hash = await contentHash(this.blob);
    return depthKey(hash, model, modelLongSide(), this.source.width, this.source.height);
  }

  private async fromCache(model: string): Promise<boolean> {
    const key = await this.cacheKey(model);
    const hit = key ? await cachedDepth(key) : null;
    if (!hit || !this.source || hit.width !== this.source.width || hit.height !== this.source.height)
      return false;
    this.model = model;
    this.note = 'Depth from earlier, kept on this computer.';
    this.setField({ width: hit.width, height: hit.height, depth: hit.depth, opaque: hit.opaque }, true);
    return true;
  }

  /** Runs the model on the working copy (a few seconds). */
  private async estimate(model: string): Promise<void> {
    const source = this.source;
    if (!source) return;
    const mine = this.ticket;
    this.status = 'estimating';
    this.error = null;
    try {
      const result = await estimateDepth({ modelKey: model, source, longSide: modelLongSide() }, modelBytes);
      if (mine !== this.ticket) return;
      const field: DepthField = {
        width: result.width,
        height: result.height,
        depth: result.depth,
        opaque: result.opaque,
      };
      const keep = this.field !== null;
      this.model = model;
      this.note = `Depth estimated on this computer in ${(result.ms / 1000).toFixed(1)} s.`;
      this.setField(field, !keep);
      this.status = 'ready';
      const key = await this.cacheKey(model);
      if (key)
        void cacheDepth({
          key,
          width: field.width,
          height: field.height,
          depth: field.depth,
          opaque: field.opaque,
        });
    } catch (error) {
      if (mine !== this.ticket) return;
      const stored = await storedModel();
      if (stored && !stored.verified) {
        // A model file that is not known to work, and did not: drop it, so the choice comes back.
        await forgetModel();
        this.error = `That model file did not work: ${errorMessage(error)}`;
        this.status = this.field ? 'ready' : 'model';
      } else this.fail(error);
    }
  }

  /** Downloads the depth model (once), then estimates. */
  async download(): Promise<void> {
    const mine = this.ticket;
    this.status = 'downloading';
    this.error = null;
    this.progress = 0;
    try {
      const stored = await downloadModel((share) => {
        if (mine === this.ticket) this.progress = share;
      });
      if (mine !== this.ticket) return;
      if (!(await this.fromCache(stored.key))) await this.estimate(stored.key);
      else this.status = 'ready';
    } catch (error) {
      if (mine !== this.ticket) return;
      this.error = `${errorMessage(error)} You can also load the model file from disk.`;
      this.status = this.field ? 'ready' : 'model';
    }
  }

  /** Uses a model file from disk, then estimates. */
  async loadModel(file: File): Promise<void> {
    const mine = this.ticket;
    this.error = null;
    try {
      const stored = await useModelFile(file);
      if (mine !== this.ticket) return;
      if (!stored.verified) this.note = 'Using a model file Laser Forge has not been tested with.';
      if (!(await this.fromCache(stored.key))) await this.estimate(stored.key);
      else this.status = 'ready';
    } catch (error) {
      if (mine === this.ticket) {
        this.error = errorMessage(error);
        this.status = this.field ? 'ready' : 'model';
      }
    }
  }

  /** No model: every pixel starts in the Background, and the zones are painted by hand. */
  paintByHand(): void {
    const source = this.source;
    if (!source) return;
    const n = source.width * source.height;
    const opaque = new Uint8Array(n);
    for (let i = 0; i < n; i++) opaque[i] = source.data[i * 4 + 3] >= 128 ? 1 : 0;
    this.model = MANUAL;
    this.note = 'Paint the Midground and Foreground with the brush.';
    this.setField({ width: source.width, height: source.height, depth: new Float32Array(n), opaque }, true);
    this.tool = 'brush';
    this.status = 'ready';
  }

  /** Estimates depth for a split painted by hand so far; the painting is kept. */
  async addDepth(): Promise<void> {
    const stored = await storedModel();
    if (stored) {
      if (!(await this.fromCache(stored.key))) await this.estimate(stored.key);
    } else await this.download();
  }

  /** New depth: with `fresh`, the zones start over from the depth's own split. */
  private setField(field: DepthField, fresh: boolean): void {
    const n = field.width * field.height;
    this.field = field;
    this.hist = depthHistogram(field);
    this.lab = null;
    if (fresh || this.zoneMap.length !== n) {
      this.zoneMap = new Uint8Array(n);
      this.focalMap = new Uint8Array(n);
      this.zones = ZONE_NAMES.map((name, i) => ({ id: newId('z'), name, color: ZONE_COLORS[i] }));
      this.focals = [];
      this.cutoffs = this.model === MANUAL ? evenCutoffs(3) : defaultCutoffs(this.hist, 3);
      this.stack = this.zones.map(zoneKey);
      this.hidden = [];
      this.dismissed = [];
      this.bridges = [];
      this.pending = null;
      this.undoSteps = [];
      this.redoSteps = [];
      this.target = zoneKey(this.zones.at(-1)!);
    } else if (this.model !== MANUAL) {
      // Painted by hand, then given depth: keep the painting, split the rest by depth.
      this.cutoffs = defaultCutoffs(this.hist, this.zones.length);
    }
    this.owners = new Uint8Array(n);
    this.recompose();
  }

  // ------------------------------------------------------------------ owners

  private deletedZones(): Set<number> {
    const out = new Set<number>();
    this.zones.forEach((z, i) => z.deleted && out.add(i));
    return out;
  }

  /** Recomputes the owners, all or only in `rect`. */
  private recompose(rect?: PixelRect | null): void {
    const field = this.field;
    if (!field) return;
    composeOwners(
      {
        field,
        cutoffs: this.cutoffs,
        zoneMap: this.zoneMap,
        focalMap: this.focalMap,
        deletedZones: this.deletedZones(),
      },
      this.owners,
      rect ?? undefined,
    );
    this.touch(rect ?? 'all');
  }

  /** Marks part of the image (or all) as changed, for the stage to redraw. */
  touch(rect: PixelRect | 'all' | null): void {
    if (!rect) return;
    this.dirty = rect === 'all' || this.dirty === 'all' ? 'all' : unionRect(this.dirty, rect);
    this.version++;
  }

  /** Which owner number a piece key has now. */
  ownerOf(key: string): number {
    return this.piece(key)?.owner ?? NO_OWNER;
  }

  // ------------------------------------------------------------------ undo

  private meta(): Meta {
    return {
      cutoffs: this.cutoffs,
      zones: this.zones,
      focals: this.focals,
      stack: this.stack,
      hidden: this.hidden,
      dismissed: this.dismissed,
      bridges: this.bridges,
      pending: this.pending,
      target: this.target,
    };
  }

  private applyMeta(m: Meta): void {
    this.cutoffs = m.cutoffs;
    this.zones = m.zones;
    this.focals = m.focals;
    this.stack = m.stack;
    this.hidden = m.hidden;
    this.dismissed = m.dismissed;
    this.bridges = m.bridges;
    this.pending = m.pending;
    this.target = m.target;
  }

  /**
   * Records an undo step before a change. `maps` keeps the maps too (all of them, or a rectangle).
   * Steps with the same `coalesce` key in a row (a slider drag) make one step.
   */
  private record(maps: PixelRect | 'all' | null = null, coalesce: string | null = null): void {
    if (coalesce && coalesce === this.coalesceKey && !maps) return;
    this.coalesceKey = coalesce;
    const rect = maps === 'all' ? { x0: 0, y0: 0, x1: this.width, y1: this.height } : maps;
    const step: Step = {
      meta: this.meta(),
      rect,
      zone: rect ? crop(this.zoneMap, this.width, rect) : null,
      focal: rect ? crop(this.focalMap, this.width, rect) : null,
    };
    this.pushStep(step);
  }

  private pushStep(step: Step): void {
    this.undoSteps = [...this.undoSteps.slice(-(MAX_STEPS - 1)), step];
    this.redoSteps = [];
  }

  /** Ends a run of coalescing changes. */
  seal(): void {
    this.coalesceKey = null;
  }

  /** Swaps the current state with a step's, returning the step that swaps back. */
  private swap(step: Step): Step {
    const back: Step = {
      meta: this.meta(),
      rect: step.rect,
      zone: step.rect ? crop(this.zoneMap, this.width, step.rect) : null,
      focal: step.rect ? crop(this.focalMap, this.width, step.rect) : null,
    };
    this.applyMeta(step.meta);
    if (step.rect && step.zone && step.focal) {
      paste(this.zoneMap, this.width, step.rect, step.zone);
      paste(this.focalMap, this.width, step.rect, step.focal);
    }
    this.recompose();
    return back;
  }

  undo(): boolean {
    const step = this.undoSteps.at(-1);
    if (!step || this.stroke) return false;
    this.coalesceKey = null;
    this.undoSteps = this.undoSteps.slice(0, -1);
    this.redoSteps = [...this.redoSteps, this.swap(step)];
    return true;
  }

  redo(): boolean {
    const step = this.redoSteps.at(-1);
    if (!step || this.stroke) return false;
    this.coalesceKey = null;
    this.redoSteps = this.redoSteps.slice(0, -1);
    this.undoSteps = [...this.undoSteps, this.swap(step)];
    return true;
  }

  // ------------------------------------------------------------------ zones

  /** Moves cutoff `i` (between zone i and i + 1), keeping the order. */
  setCutoff(i: number, value: number): void {
    const lo = (this.cutoffs[i - 1] ?? 0) + 1 / 256;
    const hi = (this.cutoffs[i + 1] ?? 1) - 1 / 256;
    const v = Math.min(hi, Math.max(lo, value));
    if (v === this.cutoffs[i]) return;
    this.record(null, `cutoff-${i}`);
    this.cutoffs = this.cutoffs.map((c, j) => (j === i ? v : c));
    this.recompose();
  }

  /** Back to the depth's own split into the current number of zones. */
  autoCutoffs(): void {
    this.record();
    this.cutoffs = defaultCutoffs(this.hist, this.zones.length);
    this.recompose();
  }

  /** Approves a suggested extra layer: zone `s.zone` splits at `s.cutoff`, the nearer part new. */
  addZone(s: ZoneSuggestion): void {
    if (this.zones.length >= MAX_ZONES) return;
    this.record('all');
    const at = s.zone + 1;
    remap(this.zoneMap, zoneInsertTable(at));
    const used = new Set(this.zones.map((z) => z.color));
    const zone: ShadowZone = {
      id: newId('z'),
      name: this.freshName(`Layer ${this.zones.length + 1}`),
      color: ZONE_COLORS.find((c) => !used.has(c)) ?? ZONE_COLORS[this.zones.length % ZONE_COLORS.length],
    };
    const zones = [...this.zones];
    zones.splice(at, 0, zone);
    const cutoffs = [...this.cutoffs];
    cutoffs.splice(s.zone, 0, s.cutoff);
    // Focal owners shift with the zone count, but their map does not change.
    const split = zoneKey(this.zones[s.zone]);
    const stack = [...this.stack];
    const where = stack.indexOf(split);
    stack.splice(where < 0 ? stack.length : where + 1, 0, zoneKey(zone));
    this.zones = zones;
    this.cutoffs = cutoffs;
    this.stack = stack;
    this.dismissed = this.dismissed.filter((d) => Math.abs(d - s.cutoff) > 2 / 256);
    this.recompose();
  }

  /** Turns down a suggested extra layer. */
  dismiss(s: ZoneSuggestion): void {
    this.record();
    this.dismissed = [...this.dismissed, s.cutoff];
  }

  private freshName(base: string): string {
    const names = new Set([...this.zones, ...this.focals].map((p) => p.name));
    if (!names.has(base)) return base;
    for (let n = 2; ; n++) if (!names.has(`${base} ${n}`)) return `${base} ${n}`;
  }

  // ------------------------------------------------------------------ the stack

  rename(key: string, name: string): void {
    const value = name.trim();
    const piece = this.piece(key);
    if (!piece || !value || value === piece.name) return;
    this.record();
    if (piece.kind === 'zone')
      this.zones = this.zones.map((z, i) => (i === piece.index ? { ...z, name: value } : z));
    else this.focals = this.focals.map((f, i) => (i === piece.index ? { ...f, name: value } : f));
  }

  toggleHidden(key: string): void {
    this.record();
    this.hidden = this.hidden.includes(key) ? this.hidden.filter((k) => k !== key) : [...this.hidden, key];
    this.touch('all');
  }

  /** Moves a piece to `index` in the stack (0 = back). */
  moveTo(key: string, index: number): void {
    const from = this.stack.indexOf(key);
    const to = Math.max(0, Math.min(this.stack.length - 1, index));
    if (from < 0 || from === to) return;
    this.record();
    const stack = this.stack.filter((k) => k !== key);
    stack.splice(to, 0, key);
    this.stack = stack;
    this.touch('all');
  }

  /** Paints all of `mask` into piece `key` (focal pixels move too, so nothing is doubled). */
  private assign(mask: Uint8Array, key: string): void {
    const piece = this.piece(key);
    if (!piece) return;
    for (let i = 0; i < mask.length; i++) {
      if (!mask[i]) continue;
      if (piece.kind === 'focal') this.focalMap[i] = piece.index + 1;
      else {
        this.focalMap[i] = 0;
        this.zoneMap[i] = piece.index + 1;
      }
    }
  }

  /**
   * Merges a piece into the one behind it in the stack: its pixels join that piece, and it goes.
   * Zones next to each other in depth merge by dropping the cutoff between them.
   */
  mergeDown(key: string): void {
    const pieces = this.pieces;
    const at = pieces.findIndex((p) => p.key === key);
    if (at <= 0) return;
    const from = pieces[at];
    const into = pieces[at - 1];
    this.record('all');
    if (from.kind === 'zone' && into.kind === 'zone' && Math.abs(from.index - into.index) === 1) {
      const removed = from.index;
      const cut = Math.min(from.index, into.index);
      remap(this.zoneMap, zoneMergeTable(removed, into.index));
      this.cutoffs = this.cutoffs.filter((_, i) => i !== cut);
      this.zones = this.zones.filter((_, i) => i !== removed);
      this.stack = this.stack.filter((k) => k !== key);
      this.target = into.key;
      this.recompose();
      return;
    }
    const mask = new Uint8Array(this.owners.length);
    for (let i = 0; i < mask.length; i++) mask[i] = this.owners[i] === from.owner ? 1 : 0;
    this.assign(mask, into.key);
    this.removePiece(from);
    this.target = into.key;
    this.recompose();
  }

  /**
   * Deletes a piece. A focal point's area goes back to its zones; a zone's area is left out of
   * every sheet (its band of depth stays, so the other zones keep theirs).
   */
  remove(key: string): void {
    const piece = this.piece(key);
    if (!piece) return;
    this.record('all');
    this.removePiece(piece);
    if (this.target === key) this.target = this.pieces.at(-1)?.key ?? null;
    this.recompose();
  }

  private removePiece(piece: Piece): void {
    if (piece.kind === 'focal') {
      remap(this.focalMap, focalRemoveTable(piece.index, null));
      this.focals = this.focals.filter((_, i) => i !== piece.index);
    } else {
      // Hand-moved areas of the zone go back to their depth.
      for (let i = 0; i < this.zoneMap.length; i++)
        if (this.zoneMap[i] === piece.index + 1) this.zoneMap[i] = 0;
      this.zones = this.zones.map((z, i) => (i === piece.index ? { ...z, deleted: true } : z));
    }
    this.stack = this.stack.filter((k) => k !== piece.key);
    this.hidden = this.hidden.filter((k) => k !== piece.key);
    this.bridges = this.bridges.filter((b) => b.pieceId !== piece.key);
  }

  /** A new focal point from the pending selection, in front of the piece most of it came from. */
  addFocal(name: string): string | null {
    const mask = this.pending;
    if (!mask || this.focals.length >= MAX_FOCALS) return null;
    this.record('all');
    // Where it came from: the piece owning most of the selection.
    const tally = new Map<number, number>();
    for (let i = 0; i < mask.length; i++)
      if (mask[i]) tally.set(this.owners[i], (tally.get(this.owners[i]) ?? 0) + 1);
    const from = [...tally].filter(([o]) => o !== NO_OWNER).sort((a, b) => b[1] - a[1])[0]?.[0];
    const used = new Set(this.focals.map((f) => f.color));
    const focal: FocalPoint = {
      id: newId('f'),
      name: this.freshName(name.trim() || `Focal point ${this.focals.length + 1}`),
      color: FOCAL_COLORS.find((c) => !used.has(c)) ?? FOCAL_COLORS[this.focals.length % FOCAL_COLORS.length],
    };
    this.focals = [...this.focals, focal];
    const index = this.focals.length - 1;
    for (let i = 0; i < mask.length; i++)
      if (mask[i] && this.owners[i] !== NO_OWNER) this.focalMap[i] = index + 1;
    const key = focalKey(focal);
    const fromKey = this.pieces.find((p) => p.owner === from)?.key;
    const stack = [...this.stack];
    const where = fromKey ? stack.indexOf(fromKey) : -1;
    stack.splice(where < 0 ? stack.length : where + 1, 0, key);
    this.stack = stack;
    this.pending = null;
    this.target = key;
    this.recompose();
    return key;
  }

  /** Moves the pending selection into piece `key`. */
  applyPending(key: string): void {
    const mask = this.pending;
    if (!mask || !this.piece(key)) return;
    this.record('all');
    this.assign(mask, key);
    this.pending = null;
    this.target = key;
    this.recompose();
  }

  clearPending(): void {
    if (!this.pending) return;
    this.record();
    this.pending = null;
  }

  /** Selects all of a piece's area, to refine with the tools or move elsewhere. */
  selectPiece(key: string): void {
    const owner = this.ownerOf(key);
    if (owner === NO_OWNER) return;
    this.record();
    const mask = new Uint8Array(this.owners.length);
    for (let i = 0; i < mask.length; i++) mask[i] = this.owners[i] === owner ? 1 : 0;
    this.pending = mask;
  }

  pendingCount(): number {
    const mask = this.pending;
    if (!mask) return 0;
    let n = 0;
    for (let i = 0; i < mask.length; i++) n += mask[i];
    return n;
  }

  // ------------------------------------------------------------------ tools

  private oklab(): Float32Array {
    if (this.lab) return this.lab;
    const source = this.source!;
    const n = source.width * source.height;
    const lab = new Float32Array(n * 3);
    for (let i = 0; i < n; i++)
      toOklab(source.data[i * 4], source.data[i * 4 + 1], source.data[i * 4 + 2], lab, i * 3);
    this.lab = lab;
    return lab;
  }

  private combine(mask: Uint8Array, how: Combine): void {
    const before = this.pending;
    this.record();
    if (how === 'replace' || !before) {
      this.pending = how === 'subtract' ? null : mask;
      return;
    }
    const next = new Uint8Array(before);
    for (let i = 0; i < next.length; i++) if (mask[i]) next[i] = how === 'add' ? 1 : 0;
    this.pending = next;
  }

  /** Magic wand at `p` (working pixels): what looks like the clicked spot in color and depth. */
  wandAt(p: Vec2, how: Combine): void {
    const field = this.field;
    if (!field || !this.source) return;
    const picked = wandSelect(
      this.oklab(),
      field.depth,
      field.opaque,
      field.width,
      field.height,
      p,
      this.wand,
    );
    this.combine(fillHoles(picked, field.width, field.height), how);
  }

  /** Lasso: the inside of the drawn outline (working pixels). */
  lasso(points: readonly Vec2[], how: Combine): void {
    const field = this.field;
    if (!field || points.length < 3) return;
    const mask = polygonMask(field.width, field.height, points);
    for (let i = 0; i < mask.length; i++) if (!field.opaque[i]) mask[i] = 0;
    this.combine(mask, how);
  }

  /** What the brush paints now, in words: the selection while there is one, else a layer. */
  get brushTarget(): string {
    if (this.pending) return 'the selection';
    return this.piece(this.target)?.name ?? 'nothing';
  }

  /** Starts a brush or eraser stroke. */
  beginStroke(): void {
    if (!this.field) return;
    this.coalesceKey = null;
    this.stroke = { zone: this.zoneMap.slice(), focal: this.focalMap.slice(), meta: this.meta(), rect: null };
    // The selection is edited in place from here: the step keeps the one before.
    if (this.pending) this.pending = this.pending.slice();
  }

  /** Paints a segment of the stroke from `a` to `b` (working pixels). */
  strokeTo(a: Vec2, b: Vec2, erase: boolean): void {
    const field = this.field;
    const stroke = this.stroke;
    if (!field || !stroke) return;
    const radius = Math.max(0.5, this.brush / 2);
    const pending = this.pending;
    if (pending) {
      const rect = forEachInCapsule(field.width, field.height, a, b, radius, (i) => {
        if (field.opaque[i]) pending[i] = erase ? 0 : 1;
      });
      stroke.rect = unionRect(stroke.rect, rect);
      this.touch(rect);
      return;
    }
    const piece = this.piece(this.target);
    if (!piece) return;
    const rect = forEachInCapsule(field.width, field.height, a, b, radius, (i) => {
      if (!field.opaque[i]) return;
      if (piece.kind === 'focal') {
        if (!erase) this.focalMap[i] = piece.index + 1;
        else if (this.focalMap[i] === piece.index + 1) this.focalMap[i] = 0;
      } else if (!erase) {
        this.focalMap[i] = 0;
        this.zoneMap[i] = piece.index + 1;
      } else if (this.zoneMap[i] === piece.index + 1) this.zoneMap[i] = 0;
    });
    if (!rect) return;
    stroke.rect = unionRect(stroke.rect, rect);
    this.recompose(rect);
  }

  endStroke(): void {
    const stroke = this.stroke;
    this.stroke = null;
    if (!stroke?.rect) return;
    this.pushStep({
      meta: stroke.meta,
      rect: stroke.rect,
      zone: crop(stroke.zone, this.width, stroke.rect),
      focal: crop(stroke.focal, this.width, stroke.rect),
    });
    this.coalesceKey = null;
  }

  // ------------------------------------------------------------------ settings

  setCut(patch: Partial<CutSettings>, live = false): void {
    this.record(null, live ? 'cut' : null);
    this.cut = { ...this.cut, ...patch };
  }

  setBox(patch: Partial<BoxSettings>): void {
    this.box = normalizeBox({ ...this.box, ...patch }, this.photo.width / Math.max(1, this.photo.height));
  }

  setBridges(key: string, bridges: Bridge[]): void {
    this.record();
    this.bridges = [...this.bridges.filter((b) => b.pieceId !== key), ...bridges];
  }

  // ------------------------------------------------------------------ saving

  /** The depth and hand edits as PNGs, to keep with the project. */
  async packAssets(): Promise<{ depth: Blob; maps: Blob }> {
    const field = this.field!;
    const maps = new Uint8ClampedArray(field.width * field.height * 4);
    for (let i = 0; i < this.zoneMap.length; i++) {
      maps[i * 4] = this.zoneMap[i];
      maps[i * 4 + 1] = this.focalMap[i];
      maps[i * 4 + 3] = 255;
    }
    const [depth, edits] = await Promise.all([
      rasterToPng({ width: field.width, height: field.height, data: packDepth(field) }),
      rasterToPng({ width: field.width, height: field.height, data: maps }),
    ]);
    return { depth, maps: edits };
  }
}

/** The split being edited, kept while the project is open. */
export const shadowSession = new ShadowSession();
