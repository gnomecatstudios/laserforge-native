/** Canvas viewport state shared with the zoom control, status bar and shortcuts. */
import type { SceneObject } from 'libopenlaser/project';
import type { PathData, Rect, Vec2 } from 'libopenlaser/geometry';
import { clampZoom, fitBed, fitRect, zoomAt, type BedFrame, type View } from '../canvas/viewport';

class CanvasState {
  #view = $state<View>({ zoom: 1.5, offsetX: 40, offsetY: 40 });
  /**
   * The view shows the whole bed (Fit bed, a new or opened project) and refits as the canvas
   * resizes, e.g. when the app window maximizes after it opens. Zooming or panning ends it.
   */
  followsBed = false;
  size = $state({ width: 800, height: 600 });
  /** Pointer position in bed mm, null when outside the canvas. */
  cursor = $state<Vec2 | null>(null);
  /**
   * Where a click with a drawing tool lands while Snap to grid is on: the grid point nearest the
   * pointer. Null when not snapping (snapping off, Alt held, another tool) or off the canvas.
   */
  snapCursor = $state<Vec2 | null>(null);
  /** Set until the first fit, so the bed starts centered. */
  fitted = false;
  /** Measure tool result. */
  measure = $state<{ from: Vec2; to: Vec2 } | null>(null);
  /** Text object being edited in place on the bed. */
  editingTextId = $state<string | null>(null);
  /** Select the whole text when editing starts (a fresh placeholder), else put the caret at the end. */
  selectTextOnEdit = false;
  /** Outline tool preview in bed mm, while its options are open. */
  outlinePreview = $state.raw<PathData[] | null>(null);

  layoutPreview = $state.raw<SceneObject[]>([]);

  editText(id: string, selectAll = false): void {
    this.selectTextOnEdit = selectAll;
    this.editingTextId = id;
  }

  get view(): View {
    return this.#view;
  }

  /** Any other view (a zoom, a pan, Zoom to item) stops the bed following the canvas size. */
  set view(view: View) {
    this.#view = view;
    this.followsBed = false;
  }

  fit(bed: BedFrame): void {
    this.#view = fitBed(this.size, bed, 40);
    this.fitted = true;
    this.followsBed = true;
  }

  /**
   * The canvas changed size. A fitted bed is fitted again; otherwise what was in the middle stays
   * in the middle, at the same zoom, e.g. when the Machine panel docks beside a zoomed-in design.
   */
  resize(size: { width: number; height: number }, bed: BedFrame): void {
    const before = this.size;
    this.size = size;
    if (size.width <= 0) return;
    if (!this.fitted || this.followsBed) this.fit(bed);
    else if (before.width > 0) {
      this.#view = {
        ...this.#view,
        offsetX: this.#view.offsetX + (size.width - before.width) / 2,
        offsetY: this.#view.offsetY + (size.height - before.height) / 2,
      };
    }
  }

  fitTo(bed: BedFrame, r: Rect): void {
    this.view = fitRect(this.size, bed, r, 80);
  }

  zoomBy(factor: number): void {
    this.view = zoomAt(this.view, factor, { x: this.size.width / 2, y: this.size.height / 2 });
  }

  /** Zoom where 100% means one bed mm per CSS mm (96 dpi). */
  get percent(): number {
    return Math.round((this.view.zoom / (96 / 25.4)) * 100);
  }

  setZoom(zoom: number): void {
    this.view = zoomAt(this.view, clampZoom(zoom) / this.view.zoom, {
      x: this.size.width / 2,
      y: this.size.height / 2,
    });
  }
}

export const canvas = new CanvasState();
