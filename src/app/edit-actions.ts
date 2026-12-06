/** Clipboard and selection edits: copy, cut, paste, duplicate, delete, nudge. */
import { multiply, scalingAbout, translation } from 'libopenlaser/geometry';
import { makeId } from 'libopenlaser/project';
import {
  cloneGroupMetadata,
  groupLeaves,
  addLayer,
  addObjects,
  duplicateObjects,
  removeObjects,
  transformObjects,
} from 'libopenlaser/project';
import { contourPaths, type ContourOptions } from 'libopenlaser/project';
import type { Asset, Id, Layer, SceneObject, VectorObject, ObjectGroup } from 'libopenlaser/project';
import { toast } from '$lib/ui/toasts.svelte';
import { editor } from './state/editor.svelte';
import { boundsOf, selectedObjects } from './lib/selection';
import { imageAreas } from './lib/image-area.svelte';
import { deleteParts, mirrorParts, nudgeParts } from './parts-actions';

/** Copied objects with their assets and layers, so a cut layer comes back with its settings. */
let clipboard: { objects: SceneObject[]; assets: Asset[]; layers: Layer[]; groups: ObjectGroup[] } | null =
  null;

export function canPaste(): boolean {
  return !!clipboard?.objects.length;
}

export function copySelection(): void {
  const project = editor.project;
  if (!project || editor.selection.size === 0) return;
  const objects = project.objects.filter((o) => editor.selection.has(o.id));
  const assets = objects.flatMap((o) =>
    o.kind === 'image' && project.assets[o.assetId] ? [project.assets[o.assetId]] : [],
  );
  const layerIds = new Set(objects.map((o) => o.layerId));
  clipboard = {
    objects,
    assets,
    layers: project.layers.filter((l) => layerIds.has(l.id)),
    groups: (project.groups ?? []).filter((g) =>
      groupLeaves(project, g.id).every((id) => editor.selection.has(id)),
    ),
  };
}

export function cutSelection(): void {
  // Cut takes the whole result, never a part on its own.
  editor.exitParts();
  copySelection();
  deleteSelection();
}

export function paste(): void {
  const project = editor.project;
  if (!project || !clipboard) return;
  const existing = new Set(project.layers.map((l) => l.id));
  const restore = clipboard.layers.filter((l) => !existing.has(l.id));
  const mapping = new Map(clipboard.objects.map((o) => [o.id, makeId()]));
  const groups = cloneGroupMetadata(
    { ...project, objects: clipboard.objects, groups: clipboard.groups },
    mapping,
    makeId,
  );
  const copies = clipboard.objects.map((o) => ({
    ...o,
    id: mapping.get(o.id)!,
    ...(o.kind === 'text' && o.pathLayout?.guideId && mapping.has(o.pathLayout.guideId)
      ? { pathLayout: { ...o.pathLayout, guideId: mapping.get(o.pathLayout.guideId) } }
      : {}),
    transform: multiply(translation(5, -5), o.transform),
  })) as SceneObject[];
  const { assets, layers } = clipboard;
  editor.commit((p) =>
    addObjects(
      { ...restore.reduce((acc, l) => addLayer(acc, l), p), groups: [...(p.groups ?? []), ...groups] },
      copies,
      assets,
    ),
  );
  editor.select(copies.map((c) => c.id));
  clipboard = { objects: copies, assets, layers, groups };
}

export function duplicateSelection(): void {
  if (!editor.project || editor.selection.size === 0) return;
  let ids: Id[] = [];
  const selection = editor.selection;
  editor.commit((p) => {
    const result = duplicateObjects(p, selection, makeId);
    ids = result.ids;
    return result.project;
  });
  editor.select(ids);
}

export function deleteSelection(): void {
  if (editor.partsOf) return deleteParts();
  if (!editor.project || editor.selection.size === 0) return;
  const ids = editor.selection;
  editor.commit((p) => removeObjects(p, ids));
  editor.clearSelection();
}

export type MirrorAxis = 'horizontal' | 'vertical';

/**
 * Mirrors the selection in place as one undo step: horizontally swaps left and right, vertically
 * swaps top and bottom, about the centre of what can move. Works on shapes, text and images alike
 * (a mirrored photo engraves mirrored, for glass or transfers). Locked objects stay as they are.
 */
export function mirrorSelection(axis: MirrorAxis): void {
  if (editor.partsOf) return mirrorParts(axis);
  const project = editor.project;
  if (!project || editor.selection.size === 0) return;
  const unlocked = selectedObjects(project, editor.selection).filter((o) => !o.locked);
  if (!unlocked.length) {
    toast.info('Locked objects cannot be mirrored. Unlock them first.');
    return;
  }
  const bounds = boundsOf(unlocked);
  if (!bounds) return;
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  const matrix = axis === 'horizontal' ? scalingAbout(-1, 1, cx, cy) : scalingAbout(1, -1, cx, cy);
  const ids = editor.selection;
  editor.sealHistory();
  editor.commit((p) => transformObjects(p, ids, matrix));
  editor.sealHistory();
}

export function nudge(dx: number, dy: number): void {
  if (editor.partsOf) return nudgeParts(dx, dy);
  if (!editor.project || editor.selection.size === 0) return;
  const ids = editor.selection;
  editor.commit((p) => transformObjects(p, ids, translation(dx, dy)), { coalesce: 'nudge' });
}

const OUTLINE_LAYER = 'Outline';

/**
 * Outline tool: one closed line around the selection on the "Outline" cut layer (made when
 * missing), selected afterwards so it can be moved or deleted straight away. A picture with
 * transparency is outlined by its opaque part, so its alpha is read first.
 */
export async function addOutline(options: ContourOptions): Promise<boolean> {
  const before = editor.project;
  if (!before || editor.selection.size === 0) return false;
  await imageAreas.load(
    before,
    before.objects.filter((o) => editor.selection.has(o.id)),
  );
  const project = editor.project;
  if (!project || editor.selection.size === 0) return false;
  const paths = contourPaths(
    project.objects.filter((o) => editor.selection.has(o.id)),
    options,
    imageAreas.area,
  );
  if (paths.length === 0) {
    toast.warning('The offset leaves nothing to outline.');
    return false;
  }
  const existing = project.layers.find((l) => l.mode === 'line' && l.name === OUTLINE_LAYER);
  const layer: Layer | null = existing ? null : { ...editor.makeLayer('line'), name: OUTLINE_LAYER };
  const outline: VectorObject = {
    id: makeId(),
    kind: 'vector',
    layerId: existing?.id ?? layer!.id,
    name: OUTLINE_LAYER,
    locked: false,
    visible: true,
    transform: [1, 0, 0, 1, 0, 0],
    paths,
  };
  editor.commit((p) => addObjects(layer ? addLayer(p, layer) : p, [outline]));
  editor.select([outline.id]);
  return true;
}
