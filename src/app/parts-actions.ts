/**
 * Editing the parts of a Boolean result in place: double-click the result, then move, turn,
 * resize, mirror or nudge its parts, and the result follows. See `libopenlaser/project/live-boolean`.
 */
import { multiply, scalingAbout, translation, type Mat2D } from 'libopenlaser/geometry';
import {
  hasParts,
  makeId,
  partsOnBed,
  releaseParts,
  removeObjects,
  removeParts,
  setPartTransforms,
  setPartsOperation,
  type BooleanOperation,
  type Id,
  type VectorObject,
} from 'libopenlaser/project';
import { toast } from '$lib/ui/toasts.svelte';
import { boundsOf } from './lib/selection';
import { editor } from './state/editor.svelte';

/** The result whose parts are open, or null. */
export function partsOwner(): (VectorObject & { boolean: NonNullable<VectorObject['boolean']> }) | null {
  const owner = editor.partsOf ? editor.project?.objects.find((o) => o.id === editor.partsOf) : null;
  return hasParts(owner) ? owner : null;
}

/** Every part of the open result, placed on the bed. */
export function openParts(): VectorObject[] {
  const owner = partsOwner();
  return owner ? partsOnBed(owner) : [];
}

/** The selected parts, placed on the bed. */
export function selectedParts(): VectorObject[] {
  return openParts().filter((p) => editor.partSelection.has(p.id));
}

/** Sets parts' bed transforms as one (coalescing) step and recalculates the result. */
export function commitPartTransforms(transforms: ReadonlyMap<Id, Mat2D>, coalesce?: string): void {
  const owner = partsOwner();
  if (!owner || !transforms.size) return;
  try {
    editor.commit((p) => setPartTransforms(p, owner.id, transforms), coalesce ? { coalesce } : {});
  } catch (error) {
    toast.warning(error instanceof Error ? error.message : 'Unable to update the Boolean.');
  }
}

/** Applies `matrix` (bed space) to the selected parts. */
export function transformSelectedParts(matrix: Mat2D, coalesce?: string): void {
  commitPartTransforms(new Map(selectedParts().map((p) => [p.id, multiply(matrix, p.transform)])), coalesce);
}

export function nudgeParts(dx: number, dy: number): void {
  transformSelectedParts(translation(dx, dy), 'nudge');
}

export function mirrorParts(axis: 'horizontal' | 'vertical'): void {
  const bounds = boundsOf(selectedParts());
  if (!bounds) return;
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  editor.sealHistory();
  transformSelectedParts(axis === 'horizontal' ? scalingAbout(-1, 1, cx, cy) : scalingAbout(1, -1, cx, cy));
  editor.sealHistory();
}

export function deleteParts(): void {
  const owner = partsOwner();
  if (!owner || !editor.partSelection.size) return;
  const ids = editor.partSelection;
  try {
    editor.commit((p) => removeParts(p, owner.id, ids));
    editor.selectParts([]);
  } catch (error) {
    toast.info(error instanceof Error ? error.message : 'Unable to remove the part.');
  }
}

/** Switches the open result between Union, Subtract, Intersect and Exclude. */
export function setOperation(operation: BooleanOperation): void {
  const owner = partsOwner();
  if (!owner) return;
  editor.commit((p) => setPartsOperation(p, owner.id, operation));
}

/** Breaks the result back into its separate shapes (text returns as outlines). */
export function releaseOpenParts(): void {
  const owner = partsOwner() ?? null;
  const id = owner?.id ?? [...editor.selection][0];
  const project = editor.project;
  if (!project || !id) return;
  const result = releaseParts(project, id, makeId);
  editor.exitParts();
  editor.commit(() => result.project);
  editor.select(result.ids);
}

/**
 * Closes the parts. A result left empty (no overlap) would be invisible and impossible to pick,
 * so it is removed; Undo brings it back.
 */
export function leaveParts(): void {
  const owner = partsOwner();
  editor.exitParts();
  if (owner && !owner.paths.length) {
    editor.commit((p) => removeObjects(p, new Set([owner.id])));
    editor.clearSelection();
    toast.info(`${owner.name} had nothing left, so it was removed. Undo brings it back.`);
  }
}
