/**
 * The compiled job for the open project, refreshed in a worker while Preview is showing, and on
 * demand before Frame, Start job and Export. A G-code document skips compiling.
 */
import {
  areaWarning,
  type CamWarning,
  type JobStats,
  type LayerStart,
  type MoveList,
  type Rect,
} from 'libopenlaser/cam';
import type { Vec2 } from 'libopenlaser/geometry';
import type { YAxisMapping } from 'libopenlaser/project';
import type { CompileResult } from '$lib/workers/protocol';
import { reportError } from '$lib/ui/errors';
import { compileInWorker, SupersededError } from '../lib/cam-client';
import { layerSpans, layerSteps, type LayerSpan } from '../canvas/preview-render';
import { editor } from './editor.svelte';
import { machine } from './machine.svelte';
import { preferences } from './preferences.svelte';
import { profiles } from './profiles.svelte';
import { adapterFor } from '../machines/registry';
import { currentBed } from './work-area';

export interface JobSource {
  name: string;
  lines: string[];
  moves: MoveList;
  bounds: Rect | null;
  /** Where the design sits relative to the bed while this job runs; zero for absolute jobs. */
  offset: Vec2;
  /** Which layer each stretch of lines belongs to, in run order. Empty for G-code files. */
  layerStarts: LayerStart[];
  stats: JobStats | null;
  warnings: CamWarning[];
  /** Rotary jobs: how Y goes out, so framing matches. Null on the flat bed and for G-code files. */
  yAxis: YAxisMapping | null;
}

const DEBOUNCE_MS = 250;

class Preview {
  result = $state.raw<CompileResult | null>(null);
  compiling = $state(false);
  error = $state<string | null>(null);
  /**
   * Scrubber position, from 0 to `steps`: moves shown in run order, or, stepping through all
   * layers at once, how far every layer has got. Null shows the whole job.
   */
  scrub = $state<number | null>(null);
  playing = $state(false);
  /** Step through all layers at once rather than one after another in run order. */
  allLayers = $state(false);
  private compiledFor: unknown = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inflight: Promise<CompileResult | null> | null = null;

  /** Everything the compile depends on; a new object means the result is stale. */
  private key() {
    return {
      project: editor.project,
      profile: profiles.active,
      position: editor.project?.jobSettings.origin === 'current-position' ? machine.position : null,
      gcode: preferences.value.debug,
    };
  }

  private sameKey(a: unknown, b: unknown): boolean {
    if (!a || !b) return false;
    const x = a as ReturnType<Preview['key']>;
    const y = b as ReturnType<Preview['key']>;
    return (
      x.project === y.project &&
      x.profile === y.profile &&
      x.gcode === y.gcode &&
      x.position?.x === y.position?.x &&
      x.position?.y === y.position?.y
    );
  }

  get stale(): boolean {
    return !this.sameKey(this.compiledFor, this.key());
  }

  /** The job that Start, Frame and Export act on, if ready. */
  get source(): JobSource | null {
    if (editor.gcode) {
      const doc = editor.gcode;
      // A file runs as written, so its travel moves are checked against the bed as well.
      const outside = areaWarning(doc.moves.bounds, currentBed());
      return {
        name: doc.name,
        lines: doc.lines,
        moves: doc.moves,
        bounds: doc.moves.burnBounds,
        offset: { x: 0, y: 0 },
        layerStarts: [],
        stats: null,
        warnings: outside ? [outside] : [],
        yAxis: null,
      };
    }
    const r = this.result;
    if (!r || !editor.project) return null;
    return {
      name: editor.project.name,
      lines: r.gcode,
      moves: r.moves,
      bounds: r.bounds,
      offset: r.offset,
      layerStarts: r.layerStarts,
      stats: r.stats,
      warnings: r.warnings,
      yAxis: r.yAxis,
    };
  }

  /** Each layer's moves in the job, in the order the layers first run; empty for G-code files. */
  get layerSpans(): LayerSpan[] {
    const source = this.source;
    return source ? layerSpans(source.moves, source.layerStarts) : [];
  }

  /** Whether the scrubber steps through all layers at once: asked for, with two layers or more. */
  get steppingLayers(): boolean {
    return this.allLayers && this.layerSpans.length > 1;
  }

  /** Scrubber positions: moves in run order, or the longest layer's moves when stepping all layers. */
  get steps(): number {
    if (this.steppingLayers) return layerSteps(this.layerSpans);
    return this.source?.moves.count ?? 0;
  }

  /** Switches how the scrubber steps, keeping it at the same point along its track. */
  setAllLayers(on: boolean): void {
    if (on === this.allLayers) return;
    const before = this.steps;
    const at = this.scrub;
    this.playing = false;
    this.allLayers = on;
    const after = this.steps;
    if (at !== null) this.scrub = before > 0 ? Math.round((at / before) * after) : null;
  }

  /** Schedules a background compile (called by an effect while Preview is visible). */
  schedule(): void {
    if (!editor.project || !this.stale) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.compile(), DEBOUNCE_MS);
  }

  /** Compiles now if needed and returns the up-to-date job. */
  async ensure(): Promise<JobSource | null> {
    if (editor.gcode) return this.source;
    if (!editor.project) return null;
    // The design can change while it compiles (text outlines arriving, say): compile again.
    for (let attempt = 0; attempt < 3 && this.stale; attempt++) await this.compile();
    return this.stale ? null : this.source;
  }

  private async compile(): Promise<CompileResult | null> {
    if (this.timer) clearTimeout(this.timer);
    const key = this.key();
    const project = key.project;
    if (!project) return null;
    if (this.inflight && this.sameKey(this.compiledForPending, key)) return this.inflight;
    this.compiledForPending = key;
    this.compiling = true;
    this.error = null;
    const debug = preferences.value.debug;
    const run = compileInWorker({
      // Raw state: plain objects that structured-clone straight into the worker, Blobs included.
      project,
      profile: key.profile,
      machinePosition: key.position ?? undefined,
      limits: machine.limits,
      // Machines that start jobs on their own panel burn at bed positions.
      absoluteOrigin: !adapterFor(key.profile.controller).capabilities.jobOrigin,
      gcode: {
        optimize: !debug.disableOptimizer,
        leadingZero: debug.leadingZero,
        comments: debug.gcodeComments,
      },
    })
      .then((result) => {
        this.result = result;
        this.compiledFor = key;
        this.scrub = null;
        return result;
      })
      .catch((error: unknown) => {
        if (error instanceof SupersededError) return null;
        this.error = error instanceof Error ? error.message : String(error);
        reportError(error, 'Compile');
        return null;
      })
      .finally(() => {
        if (this.inflight === run) {
          this.inflight = null;
          this.compiling = false;
        }
      });
    this.inflight = run;
    return run;
  }

  private compiledForPending: unknown = null;

  reset(): void {
    this.result = null;
    this.compiledFor = null;
    this.scrub = null;
    this.playing = false;
    this.error = null;
  }
}

export const preview = new Preview();
