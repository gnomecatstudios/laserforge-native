/**
 * Reference images from the UI: tag a photo or sketch to trace over by hand, set how strongly it
 * shows, trace it with the pen, or put it back to engrave. Each change is one undo step.
 */
import {
  isReference,
  referenceLayer,
  removeLayer,
  REFERENCE_LAYER_COLOR,
  REFERENCE_LAYER_NAME,
  setReferenceOpacity,
  tagReferences,
  untagReferences,
} from 'libopenlaser/project';
import type { Id, ImageObject, Layer, Project } from 'libopenlaser/project';
import { toast } from '$lib/ui/toasts.svelte';
import { editor } from './state/editor.svelte';
import { pen } from './state/pen.svelte';

function image(project: Project | null, id: Id): ImageObject | null {
  const object = project?.objects.find((o) => o.id === id);
  return object?.kind === 'image' ? object : null;
}

/** The layer references go on: the project's own, or a new one with output off. */
function referenceTarget(project: Project): Layer {
  return (
    referenceLayer(project) ?? {
      ...editor.makeLayer('image', REFERENCE_LAYER_COLOR),
      name: REFERENCE_LAYER_NAME,
      output: false,
    }
  );
}

/** Tags an image as a reference: shown faded to trace over, never burned. True when it changed. */
export function useAsReference(id: Id): boolean {
  const project = editor.project;
  const object = image(project, id);
  if (!project || !object || isReference(object) || object.locked) return false;
  const layer = referenceTarget(project);
  editor.commit((p) => tagReferences(p, new Set([id]), layer));
  editor.sealHistory();
  editor.activeLayerId = layer.id;
  toast.success(`“${object.name}” is a reference image: it shows faded to trace over and never burns.`);
  return true;
}

/**
 * Puts a reference back to engrave, on the first image layer with output on (or a new one). The
 * reference layer goes too when that leaves it empty. True when it changed.
 */
export function engraveReference(id: Id): boolean {
  const project = editor.project;
  const object = image(project, id);
  if (!project || !object || !isReference(object) || object.locked) return false;
  const from = referenceLayer(project);
  const target = project.layers.find((l) => l.mode === 'image' && l.output) ?? editor.newImageLayer();
  editor.commit((p) => {
    const next = untagReferences(p, new Set([id]), target);
    const empty = from && !next.objects.some((o) => o.layerId === from.id);
    return empty ? removeLayer(next, from.id) : next;
  });
  editor.sealHistory();
  editor.activeLayerId = target.id;
  if (pen.tracing === id) pen.stopTracing();
  toast.success(`“${object.name}” engraves again, on “${target.name}”.`);
  return true;
}

/** Live while a slider moves (one undo step per drag); call `editor.sealHistory()` when it ends. */
export function setReferenceStrength(id: Id, opacity: number): void {
  editor.commit((p) => setReferenceOpacity(p, id, opacity), { coalesce: `reference-opacity:${id}` });
}

/** Trace an image by hand with the pen. It becomes a reference first when it is not one yet. */
export function traceByHand(id: Id): void {
  const object = image(editor.project, id);
  if (!object) return;
  if (!isReference(object) && !useAsReference(id)) return;
  editor.view = 'design';
  pen.startTracing(id);
}
