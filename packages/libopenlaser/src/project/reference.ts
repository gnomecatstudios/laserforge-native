/**
 * Reference images: photos or sketches placed on the bed to trace over by hand with the pen. They
 * show faded on screen and are left out of the job, framing and print templates.
 *
 * The `reference` field on the image decides it. Tagging also moves the image onto a layer with
 * output off, so the Layers panel groups the references, and app versions that predate the field
 * still leave them out of the job.
 */
import type { Id, ImageObject, Layer, Project, ReferenceImage, SceneObject } from './types';

/** How strongly a newly tagged reference shows on the bed. */
export const DEFAULT_REFERENCE_OPACITY = 0.5;
export const MIN_REFERENCE_OPACITY = 0.1;
/** Name of the layer references move to when tagged. */
export const REFERENCE_LAYER_NAME = 'Reference';
/** Neutral grey, so the layer reads as "not burned" beside the palette colors. */
export const REFERENCE_LAYER_COLOR = '#9BA1A6';

export function isReference(object: SceneObject): object is ImageObject & { reference: ReferenceImage } {
  return object.kind === 'image' && object.reference !== undefined;
}

/** Whether an object takes part in a job: visible, and not a reference image. */
export function burnsInJob(object: SceneObject): boolean {
  return object.visible && !isReference(object);
}

export function clampReferenceOpacity(opacity: number): number {
  if (!Number.isFinite(opacity)) return DEFAULT_REFERENCE_OPACITY;
  return Math.min(1, Math.max(MIN_REFERENCE_OPACITY, opacity));
}

/**
 * The layer references live on: output off, image mode, holding a reference or named for them.
 * Null when the project has none yet.
 */
export function referenceLayer(project: Project): Layer | null {
  const candidates = project.layers.filter((l) => !l.output && l.mode === 'image');
  return (
    candidates.find((l) => project.objects.some((o) => o.layerId === l.id && isReference(o))) ??
    candidates.find((l) => l.name === REFERENCE_LAYER_NAME) ??
    null
  );
}

/**
 * Tags the given images as references and moves them onto `layer`, which is added (after the
 * other layers) when it is not in the project yet. Other objects and images already tagged keep
 * their place and opacity. Returns the project unchanged when there is nothing to tag.
 */
export function tagReferences(
  project: Project,
  ids: ReadonlySet<Id>,
  layer: Layer,
  opacity = DEFAULT_REFERENCE_OPACITY,
): Project {
  const tagging = project.objects.some((o) => ids.has(o.id) && o.kind === 'image' && !isReference(o));
  if (!tagging) return project;
  const layers = project.layers.some((l) => l.id === layer.id)
    ? project.layers
    : [...project.layers, { ...layer, output: false, mode: 'image' as const }];
  return {
    ...project,
    layers,
    objects: project.objects.map((o) =>
      ids.has(o.id) && o.kind === 'image' && !isReference(o)
        ? { ...o, layerId: layer.id, reference: { opacity: clampReferenceOpacity(opacity) } }
        : o,
    ),
  };
}

/**
 * Clears the reference tag from the given images and moves them onto `layer` (an image layer
 * with output on, added when new), so they engrave again. Returns the project unchanged when none
 * of them is a reference.
 */
export function untagReferences(project: Project, ids: ReadonlySet<Id>, layer: Layer): Project {
  if (!project.objects.some((o) => ids.has(o.id) && isReference(o))) return project;
  const layers = project.layers.some((l) => l.id === layer.id) ? project.layers : [...project.layers, layer];
  return {
    ...project,
    layers,
    objects: project.objects.map((o) => {
      if (!ids.has(o.id) || !isReference(o)) return o;
      const { reference: _reference, ...image } = o;
      return { ...image, layerId: layer.id };
    }),
  };
}

/** Sets how strongly a reference image shows. Other objects are left alone. */
export function setReferenceOpacity(project: Project, id: Id, opacity: number): Project {
  const value = clampReferenceOpacity(opacity);
  let changed = false;
  const objects = project.objects.map((o) => {
    if (o.id !== id || !isReference(o) || o.reference.opacity === value) return o;
    changed = true;
    return { ...o, reference: { ...o.reference, opacity: value } };
  });
  return changed ? { ...project, objects } : project;
}
