/**
 * The opaque part of each picture, for the Outline tool: a cut-out, a photo clipped by Intersect
 * or a depth map made from one is outlined by its shape, not its rectangular frame. Each picture's
 * alpha is read once per picture and size and its outline kept (assets never change in place).
 */
import { SvelteMap } from 'svelte/reactivity';
import { opaqueArea } from 'libopenlaser/trace';
import type { ImageObject, PathData, Project, SceneObject } from 'libopenlaser/project';

/** Long side, px, the alpha is read at: well under a millimetre on most pictures, quick to trace. */
export const AREA_MAX_SIDE = 1600;

const keyOf = (image: ImageObject) => `${image.assetId} ${image.width} ${image.height}`;

/** One alpha value per pixel of the picture, at most `AREA_MAX_SIDE` on its long side. */
async function readAlpha(blob: Blob): Promise<{ alpha: Uint8Array; width: number; height: number }> {
  const bitmap = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  try {
    const scale = Math.min(1, AREA_MAX_SIDE / Math.max(bitmap.width, bitmap.height, 1));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const surface =
      typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(width, height)
        : Object.assign(document.createElement('canvas'), { width, height });
    const ctx = surface.getContext('2d', { willReadFrequently: true }) as
      OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
    if (!ctx) throw new Error('This browser cannot draw images.');
    ctx.drawImage(bitmap, 0, 0, width, height);
    const data = ctx.getImageData(0, 0, width, height).data;
    const alpha = new Uint8Array(width * height);
    for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
    return { alpha, width, height };
  } finally {
    bitmap.close();
  }
}

class ImageAreas {
  /** Known outlines; null means the frame is the shape (fully opaque, or unreadable). */
  private known = new SvelteMap<string, PathData[] | null>();
  private pending = new Map<string, Promise<void>>();

  /**
   * The image's opaque area for `contourPaths`, in its object space; null for its frame, and
   * undefined (its frame, for now) until `load` has read it.
   */
  area = (image: ImageObject): PathData[] | null | undefined => this.known.get(keyOf(image));

  /** Every picture among `objects` has been read, so `area` answers for each. */
  ready(objects: readonly SceneObject[]): boolean {
    return objects.every((o) => o.kind !== 'image' || this.known.has(keyOf(o)));
  }

  /** Reads the opaque area of each picture among `objects` not read yet. */
  load(project: Project, objects: readonly SceneObject[]): Promise<void> {
    const images = objects.filter((o): o is ImageObject => o.kind === 'image');
    return Promise.all(images.map((image) => this.read(project, image))).then(() => undefined);
  }

  private read(project: Project, image: ImageObject): Promise<void> {
    const key = keyOf(image);
    if (this.known.has(key)) return Promise.resolve();
    const running = this.pending.get(key);
    if (running) return running;
    const asset = project.assets[image.assetId];
    const job = (async () => {
      let area: PathData[] | null = null;
      try {
        if (asset) {
          const { alpha, width, height } = await readAlpha(asset.data);
          area = opaqueArea(alpha, width, height, image.width, image.height);
        }
      } catch {
        // A picture that can't be read is outlined by its frame, as before.
        area = null;
      }
      this.known.set(key, area);
      this.pending.delete(key);
    })();
    this.pending.set(key, job);
    return job;
  }
}

export const imageAreas = new ImageAreas();
