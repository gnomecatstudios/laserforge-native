import {
  booleanObjects,
  booleanOperands,
  booleanPaths,
  imageBaseIssue,
  imageBooleanRegion,
  makeId,
  replaceOperands,
  type BooleanOperation,
  type SceneObject,
  type VectorObject,
} from 'libopenlaser/project';
import { toast } from '$lib/ui/toasts.svelte';
import { reportError } from '$lib/ui/errors';
import { textOutlines } from './state/text.svelte';
import { editor } from './state/editor.svelte';
import { maskImageInWorker } from './lib/cam-client';
import { placeImageBoolean, ringsInImage } from './lib/image-boolean';

export function unitePaths(objects: VectorObject[]) {
  return booleanPaths(objects, 'union');
}

const EMPTY_RESULT = 'The Boolean result is empty; the selected operands were removed. Undo restores them.';

/** An image Boolean still working out its pixels; another waits for it. */
let imageBusy = false;

/**
 * Why the selection can't take part in a Boolean operation, or null. With `operation`, also why
 * that one can't (an image that comes first can't grow).
 */
export function booleanSelectionIssue(operation?: BooleanOperation): string | null {
  const project = editor.project;
  if (!project || editor.selection.size < 2) return 'Select at least two closed shapes, text or images.';
  try {
    if (editor.selectedUnits.some((id) => project.groups?.some((g) => g.id === id)))
      return 'Enter a group to use Boolean operations on its individual objects.';
    if ([...editor.selection].some((id) => textOutlines.pending.has(id)))
      return 'Wait for complete font outlines before using Boolean operations.';
    const objects = [...editor.selection].map((id) => project.objects.find((o) => o.id === id)!);
    booleanPaths(objects, 'union');
    if (objects.some((object) => !project.layers.find((l) => l.id === object?.layerId)?.visible))
      return 'Selected objects must belong to visible layers.';
    return operation ? imageBaseIssue(objects[0], operation) : null;
  } catch (error) {
    return error instanceof Error ? error.message : 'Invalid geometry.';
  }
}

export function booleanSelection(operation: BooleanOperation): boolean {
  if (!editor.project) return false;
  try {
    const issue = booleanSelectionIssue(operation);
    if (issue) throw new Error(issue);
    const ids = [...editor.selection];
    const operands = booleanOperands(editor.project, ids);
    if (operands[0].kind === 'image') {
      if (imageBusy) return false;
      void imageBoolean(ids, operands, imageBooleanRegion(operands, operation), operation);
      return true;
    }
    const result = booleanObjects(editor.project, ids, operation, makeId());
    editor.commit(() => result.project);
    editor.select(result.object ? [result.object.id] : []);
    editor.tool = 'select';
    if (!result.object) toast.info(EMPTY_RESULT);
    return true;
  } catch (error) {
    toast.warning(error instanceof Error ? error.message : 'Unable to calculate Boolean geometry.');
    return false;
  }
}

/**
 * An image first: clears its pixels outside the result and crops it, on the preview worker. Gives
 * up if any operand changes while that runs, so the result always matches what was selected.
 */
async function imageBoolean(
  ids: string[],
  operands: SceneObject[],
  { image, rings, whole }: ReturnType<typeof imageBooleanRegion>,
  operation: BooleanOperation,
): Promise<void> {
  const before = editor.project!;
  const unchanged = (now: SceneObject[]) =>
    ids.every((id, i) => now.find((o) => o.id === id) === operands[i]);
  const finish = (next: { project: typeof before; object: SceneObject | null }) => {
    editor.commit(() => next.project);
    editor.select(next.object ? [next.object.id] : []);
    editor.tool = 'select';
    if (!next.object) toast.info(EMPTY_RESULT);
  };
  // Nothing to clear: the image stays as it is and the other operands are used up.
  if (whole) {
    const object = { ...image, id: makeId(), name: image.name };
    finish({ project: replaceOperands(before, ids, object), object });
    return;
  }
  if (!rings.length) {
    finish({ project: replaceOperands(before, ids, null), object: null });
    return;
  }
  const asset = before.assets[image.assetId];
  if (!asset) {
    toast.warning(`${image.name} has no picture data.`);
    return;
  }
  imageBusy = true;
  try {
    const result = await maskImageInWorker({
      assetId: asset.id,
      blob: asset.data,
      rings: ringsInImage(image, rings),
      width: image.width,
      height: image.height,
    });
    const now = editor.project;
    if (!now || !unchanged(now.objects)) {
      toast.warning('The selection changed before the Boolean operation finished. Try again.');
      return;
    }
    finish(placeImageBoolean(now, ids, result, operation, { object: makeId(), asset: makeId() }));
  } catch (error) {
    reportError(error, 'Image Boolean');
    toast.error(`Could not cut ${image.name}: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    imageBusy = false;
  }
}

export function uniteSelection() {
  if (!booleanSelection('union') || editor.selection.size !== 1) return;
  const [id] = editor.selection;
  if (editor.project?.objects.find((o) => o.id === id)?.kind === 'vector') editor.tool = 'node';
}
