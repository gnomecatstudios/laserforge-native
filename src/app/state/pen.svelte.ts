import { IDENTITY, type Vec2 } from 'libopenlaser/geometry';
import { isReference, makeId } from 'libopenlaser/project';
import type { Id } from 'libopenlaser/project';
import { penPath, withHandle, type PenNode } from '../canvas/pen-path';
import { editor } from './editor.svelte';

/** The pen tool (B): paths placed node by node, and tracing a reference image by hand. */
class Pen {
  nodes = $state.raw<PenNode[]>([]);
  /**
   * The reference image being traced by hand, while that is on. The pen then stays out after
   * each shape, so outline after outline can be traced, until Esc or another tool.
   */
  tracing = $state<Id | null>(null);
  /** A handle is being dragged out; the rubber band to the cursor hides meanwhile. */
  shaping = $state(false);

  /** Name of the image being traced, while it is still a reference in the project. */
  get tracingName(): string | null {
    const object = editor.project?.objects.find((o) => o.id === this.tracing);
    return object && isReference(object) ? object.name : null;
  }

  add(point: Vec2) {
    this.nodes = [...this.nodes, { point }];
  }

  /** Pulls a handle out of the last node (dragging after placing it), or clears it with null. */
  shapeLast(handle: Vec2 | null) {
    const last = this.nodes.at(-1);
    if (last) this.nodes = [...this.nodes.slice(0, -1), withHandle(last, handle)];
  }

  /** Pulls a handle out of the first node: dragging on it to close the shape with a curve. */
  shapeFirst(handle: Vec2 | null) {
    const first = this.nodes[0];
    if (first) this.nodes = [withHandle(first, handle), ...this.nodes.slice(1)];
  }

  /** Takes back the last node. False when there was none. */
  removeLast(): boolean {
    if (!this.nodes.length) return false;
    this.nodes = this.nodes.slice(0, -1);
    return true;
  }

  /** Drops the unfinished path. False when there was none. */
  cancel(): boolean {
    if (!this.nodes.length) return false;
    this.nodes = [];
    this.shaping = false;
    return true;
  }

  finish(closed = false) {
    const path = penPath(this.nodes, closed);
    if (!path) return;
    const tracing = this.tracingName !== null;
    const noun = closed ? 'shape' : 'path';
    editor.addOnLayer('line', (layerId) => [
      {
        id: makeId(),
        kind: 'vector',
        name: tracing ? `Traced ${noun}` : `Drawn ${noun}`,
        layerId,
        visible: true,
        locked: false,
        transform: IDENTITY,
        paths: [path],
      },
    ]);
    this.nodes = [];
    // Tracing: stay on the pen for the next outline, with nothing selected to get in the way.
    if (tracing) editor.clearSelection();
    else editor.tool = 'node';
  }

  /** Trace a reference image by hand: the pen comes out and stays out between shapes. */
  startTracing(id: Id) {
    this.nodes = [];
    this.tracing = id;
    editor.clearSelection();
    editor.tool = 'pen';
  }

  stopTracing() {
    this.tracing = null;
  }
}
export const pen = new Pen();
