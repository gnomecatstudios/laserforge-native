/**
 * Frame options shared by every machine's frame controls: whether Frame traces the whole job or
 * only the selected objects (for this session), and whether it traces a box or the outline (saved
 * as a preference). Machines whose frame is a rectangle on the device ignore the shape.
 */
import type { FrameShape } from '$lib/storage/preferences';
import type { FrameSelection } from '../lib/frame-plan';
import { editor } from './editor.svelte';
import { preferences } from './preferences.svelte';

export type FrameTarget = 'job' | 'selection';

class FrameOptions {
  /** What the person picked. Selection falls back to the job while nothing is selected. */
  picked = $state<FrameTarget>('job');

  get canFrameSelection(): boolean {
    return !!editor.project && editor.selection.size > 0;
  }

  get target(): FrameTarget {
    return this.picked === 'selection' && this.canFrameSelection ? 'selection' : 'job';
  }

  set target(value: FrameTarget) {
    this.picked = value;
  }

  get shape(): FrameShape {
    return preferences.value.frameShape;
  }

  setShape(shape: FrameShape): void {
    void preferences.update({ frameShape: shape });
  }

  /** The selection to frame, or null to frame the whole job. */
  get selection(): FrameSelection | null {
    const project = editor.project;
    return this.target === 'selection' && project ? { project, ids: editor.selection } : null;
  }
}

export const frameOptions = new FrameOptions();
