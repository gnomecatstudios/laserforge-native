/**
 * Depth mode: the depth map settings, the live preview of the image being shown, and adding the
 * map to the design. Settings last for the session, as Trace's do, so the next image comes out
 * the way the last one did.
 *
 * The preview runs on the preview worker. While settings are scrubbed only one request is in
 * flight; the newest waiting one goes next and the ones in between are skipped. Results for the
 * same image are shown as they arrive, so the picture keeps up while a slider moves.
 */
import { depthPreset } from 'libopenlaser/cam';
import type { DepthPresetId, DepthSettings } from 'libopenlaser/cam';
import { makeId } from 'libopenlaser/project';
import type { ImageObject } from 'libopenlaser/project';
import { toast } from '$lib/ui/toasts.svelte';
import { errorMessage, reportError } from '$lib/ui/errors';
import type { DepthRequest, DepthResult } from '$lib/workers/protocol';
import { depthInWorker } from '../lib/cam-client';
import { placeDepthMap, type DepthPlaced } from '../lib/depth-place';
import { editor } from '../state/editor.svelte';

/** Beside the original: the depth map itself, or the relief it carves, lit. */
export type DepthCompare = 'depth' | 'relief';

/** One image at one placed size and one set of settings. */
export type DepthJob = Omit<DepthRequest, 'type' | 'id' | 'purpose'>;

/** What a job's preview depends on (the blob is the asset's, named by its id). */
export function depthJobKey(job: DepthJob): string {
  return JSON.stringify([job.assetId, job.settings, job.widthMm.toFixed(3), job.heightMm.toFixed(3)]);
}

/** Wait after the last change before asking for a preview. */
const SETTLE_MS = 120;

class DepthState {
  preset = $state<DepthPresetId | null>('photo');
  settings = $state<DepthSettings>({ ...depthPreset('photo').settings });
  /** Keep the original, hidden, under the map; otherwise the map replaces it. */
  keepOriginal = $state(true);
  compare = $state<DepthCompare>('depth');
  /**
   * What the user measured, mm, 0 when unknown: how deep black (full power) burns with the depth
   * layer's settings, and how thick the material is. With them the depth limit reads in mm and
   * warns before the relief would go through.
   */
  fullDepthMm = $state(0);
  thicknessMm = $state(0);

  /** The deepest point, mm, when full depth is known. */
  get deepestMm(): number | null {
    return this.fullDepthMm > 0 ? (this.fullDepthMm * (this.settings.maxDepth ?? 100)) / 100 : null;
  }

  /** The relief would reach the back of the material (or within a tenth of it). */
  get throughRisk(): boolean {
    const deepest = this.deepestMm;
    return deepest !== null && this.thicknessMm > 0 && deepest >= this.thicknessMm * 0.9;
  }

  /** Sets the depth limit in mm (needs full depth), as a share of full depth. */
  setMaxDepthMm(mm: number): void {
    if (this.fullDepthMm <= 0) return;
    this.set('maxDepth', Math.max(1, Math.min(100, (mm / this.fullDepthMm) * 100)));
  }

  /** The newest preview, for the image `previewAsset`. */
  preview = $state.raw<DepthResult | null>(null);
  previewAsset = $state<string | null>(null);
  /** The preview is older than the settings. */
  busy = $state(false);

  private previewKey: string | null = null;
  /** The job the settings ask for now, and its key. */
  private latest: { job: DepthJob; key: string } | null = null;
  /** A job that failed, so it is not retried until something changes. */
  private failedKey: string | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inflight = false;
  private inflightKey: string | null = null;
  private queued: { job: DepthJob; key: string } | null = null;

  usePreset(id: DepthPresetId): void {
    this.preset = id;
    // The depth limit is about the material, not the look: a style never lifts it.
    this.settings = { ...depthPreset(id).settings, maxDepth: this.settings.maxDepth ?? 100 };
  }

  set<K extends keyof DepthSettings>(key: K, value: DepthSettings[K]): void {
    this.settings = { ...this.settings, [key]: value };
    if (key !== 'maxDepth') this.preset = null;
  }

  /** Asks for a preview of `job` a moment after the last change. */
  schedule(job: DepthJob): void {
    const key = depthJobKey(job);
    const again = this.latest?.key === key;
    this.latest = { job, key };
    if (this.previewAsset !== job.assetId) {
      // Another image's map would be misleading while this one's is made.
      this.preview = null;
      this.previewAsset = null;
    }
    if (key === this.previewKey) {
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
      this.busy = false;
      return;
    }
    // Already on its way.
    if (again && (this.timer || this.inflightKey === key || this.queued?.key === key)) return;
    if (this.timer) clearTimeout(this.timer);
    this.busy = true;
    this.timer = setTimeout(() => this.send(job, key), SETTLE_MS);
  }

  /** Leaving Depth mode: nothing more is asked for. The last preview stays for coming back. */
  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.queued = null;
    this.latest = null;
    this.busy = false;
  }

  private send(job: DepthJob, key: string): void {
    this.timer = null;
    if (this.inflight) {
      this.queued = { job, key };
      return;
    }
    this.inflight = true;
    this.inflightKey = key;
    depthInWorker({ ...job, purpose: 'preview' })
      .then((result) => {
        if (job.assetId !== this.latest?.job.assetId) return;
        this.preview = result;
        this.previewAsset = job.assetId;
        this.previewKey = key;
      })
      .catch((error: unknown) => {
        this.failedKey = key;
        reportError(error, 'Depth preview');
      })
      .finally(() => {
        this.inflight = false;
        this.inflightKey = null;
        const next = this.queued;
        this.queued = null;
        if (next) return this.send(next.job, next.key);
        // An older result landed after the settings went back to what was showing: catch up.
        const latest = this.latest;
        if (!this.timer && latest && latest.key !== this.previewKey && latest.key !== this.failedKey) {
          return this.send(latest.job, latest.key);
        }
        this.busy = this.timer !== null;
      });
  }

  /**
   * Makes the full-size map of `image` and adds it to the design over the original, then shows it
   * in Design, selected. False when nothing was added.
   */
  async apply(image: ImageObject, widthMm: number, heightMm: number): Promise<boolean> {
    const asset = editor.project?.assets[image.assetId];
    if (!asset) return false;
    try {
      const result = await depthInWorker({
        assetId: asset.id,
        blob: asset.data,
        settings: $state.snapshot(this.settings),
        widthMm,
        heightMm,
        purpose: 'output',
      });
      if (!result.png) throw new Error('The depth map could not be saved as an image.');
      const png = result.png;
      // The image may have been deleted or replaced while the worker ran.
      const now = editor.project?.objects.find((o) => o.id === image.id);
      if (!now || now.kind !== 'image' || now.assetId !== asset.id) return false;
      const out: { placed?: DepthPlaced } = {};
      editor.commit((p) => {
        out.placed = placeDepthMap(
          p,
          image.id,
          { width: result.width, height: result.height, png },
          { keepOriginal: this.keepOriginal },
          makeId,
          (source) => (source?.mode === 'image' ? editor.layerLike(source) : editor.newImageLayer()),
        );
        return out.placed.project;
      });
      editor.sealHistory();
      const placed = out.placed;
      if (!placed) return false;
      // The map is on the bed now: show it there, selected, with its layer's settings.
      editor.view = 'design';
      editor.select([placed.objectId]);
      editor.activeLayerId = placed.layerId;
      const name = editor.project?.objects.find((o) => o.id === placed.objectId)?.name ?? 'The depth map';
      toast.success(
        `Added “${name}” on its own layer, engraved in Grayscale.${this.keepOriginal ? ' The original is hidden underneath.' : ''}`,
      );
      return true;
    } catch (error) {
      reportError(error, 'Depth map');
      toast.error(`Could not make the depth map: ${errorMessage(error)}`);
      return false;
    }
  }
}

export const depth = new DepthState();
