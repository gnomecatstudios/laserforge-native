/**
 * Boolean operations in bed space, using the same tolerance and even-odd holes as CAM. Vectors and
 * text take part by their closed outlines. Images take part by their frame (their rectangle on the
 * bed) and are never traced: an image that comes first keeps its pixels inside the result and
 * loses them outside (see `imageBooleanRegion`).
 */
import { difference, intersection, union, xor } from '../geometry/clipper';
import { flattenPaths } from '../geometry/path';
import { signedArea } from '../geometry/polygon';
import { apply, IDENTITY } from '../geometry/mat2d';
import type { PathData, Vec2 } from '../geometry/types';
import type { ImageObject, Project, SceneObject, VectorObject } from './types';
import { canKeepParts, toPart } from './live-boolean';

export type BooleanOperation = 'union' | 'subtract' | 'intersect' | 'exclude';

/** The image's frame: its rectangle in bed space. */
export function imageFrame(image: ImageObject): Vec2[] {
  const { width: w, height: h } = image;
  return [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: h },
    { x: 0, y: h },
  ].map((p) => apply(image.transform, p));
}

const finite = (p: Vec2) => Number.isFinite(p.x) && Number.isFinite(p.y);

/** One operand as a normalized region in bed space; throws with a message the UI shows. */
function operandRegion(object: SceneObject): Vec2[][] {
  if (object.locked) throw new Error(`${object.name} is locked. Unlock it before using Boolean operations.`);
  if (!object.visible) throw new Error('Boolean operations require visible objects.');
  if (object.kind === 'image') {
    const frame = imageFrame(object);
    if (!frame.every(finite) || frame.some((p) => Math.abs(p.x) > 1e12 || Math.abs(p.y) > 1e12))
      throw new Error(`${object.name} has an invalid size or position.`);
    const region = union([frame], 'evenodd');
    if (!region.length) throw new Error(`${object.name} has no area.`);
    return region;
  }
  if (object.kind === 'text' && object.outlineDirty)
    throw new Error(`${object.name} has stale outlines. Wait for its font to finish loading.`);
  if (object.kind === 'text' && object.missingGlyphs?.length)
    throw new Error(`${object.name} has missing glyphs. Load the complete font first.`);
  if (!object.paths.length || object.paths.some((p) => !p.closed))
    throw new Error(`${object.name} contains empty or open paths. Close every path first.`);
  if (
    object.transform.some((n) => !Number.isFinite(n)) ||
    object.paths.some(
      (p) =>
        !finite(p.start) ||
        p.segments.some((s) => !finite(s.to) || (s.type === 'C' && (!finite(s.c1) || !finite(s.c2)))),
    )
  )
    throw new Error(`${object.name} contains invalid coordinates.`);
  const all = flattenPaths(object.paths, object.transform).map((p) => p.points);
  if (all.some((r) => r.some((p) => Math.abs(p.x) > 1e12 || Math.abs(p.y) > 1e12)))
    throw new Error(`${object.name} contains out-of-range geometry.`);
  // A path with no area (a line traced there and back, a speck under a micrometre) adds nothing
  // to a region, so it is left out rather than blocking the whole object. Traces made before
  // the tracer kept two-pixel strokes open could hold a few among thousands of good paths.
  const rings = all.filter((ring) => ring.length >= 3 && union([ring], 'evenodd').length > 0);
  const region = union(rings, 'evenodd');
  if (!region.length) throw new Error(`${object.name} has no enclosed area.`);
  return region;
}

/** The Boolean of every operand's region, in bed space, as nonzero rings. */
export function booleanRegion(objects: readonly SceneObject[], operation: BooleanOperation): Vec2[][] {
  if (objects.length < 2) throw new Error('Select at least two closed shapes, text or images.');
  // Normalize each operand independently before combining: holes stay holes and overlaps don't cancel.
  const regions = objects.map(operandRegion);
  let rings = regions[0];
  for (const region of regions.slice(1)) {
    if (operation === 'union') rings = union([...rings, ...region], 'nonzero');
    else if (operation === 'subtract') rings = difference(rings, region, 'nonzero');
    else if (operation === 'intersect') rings = intersection(rings, region, 'nonzero');
    else rings = xor(rings, region, 'nonzero');
  }
  return rings;
}

export function booleanPaths(objects: readonly SceneObject[], operation: BooleanOperation): PathData[] {
  return booleanRegion(objects, operation).map((points) => ({
    start: points[0],
    segments: points.slice(1).map((to) => ({ type: 'L', to })),
    closed: true,
  }));
}

/**
 * Why `operation` cannot keep an image that comes first: its pixels end at its frame, so it can
 * only lose area. Null for Subtract and Intersect, or when a shape or text comes first.
 */
export function imageBaseIssue(base: SceneObject | undefined, operation: BooleanOperation): string | null {
  if (base?.kind !== 'image' || operation === 'subtract' || operation === 'intersect') return null;
  const name = operation === 'union' ? 'Union' : 'Exclude';
  return `${name} can't grow an image past its frame. Select a shape first to use the image's frame, or use Subtract or Intersect.`;
}

const regionArea = (rings: readonly Vec2[][]) => rings.reduce((sum, ring) => sum + signedArea(ring), 0);

/**
 * What an image that comes first keeps: the Boolean of its frame with the other operands, which
 * stays inside the frame for Subtract and Intersect. `whole` when it keeps all of the image;
 * empty rings when it keeps none.
 */
export function imageBooleanRegion(
  objects: readonly SceneObject[],
  operation: BooleanOperation,
): { image: ImageObject; rings: Vec2[][]; whole: boolean } {
  const image = objects[0];
  if (image?.kind !== 'image') throw new Error('The first selected object is not an image.');
  const issue = imageBaseIssue(image, operation);
  if (issue) throw new Error(issue);
  const rings = booleanRegion(objects, operation);
  const frame = Math.abs(signedArea(imageFrame(image)));
  // Clipping is exact to about a micrometre; a millionth of the frame is no visible change.
  const whole = Math.abs(Math.abs(regionArea(rings)) - frame) <= frame * 1e-6;
  return { image, rings, whole };
}

/** The operands in selection order, checked to exist, be distinct and sit on visible layers. */
export function booleanOperands(project: Project, ids: readonly string[]): SceneObject[] {
  if (new Set(ids).size !== ids.length) throw new Error('Boolean operands must be distinct.');
  return ids.map((selected) => {
    const object = project.objects.find((o) => o.id === selected);
    if (!object) throw new Error('A selected object no longer exists.');
    if (!project.layers.some((l) => l.id === object.layerId && l.visible))
      throw new Error('Selected objects must belong to visible layers.');
    return object;
  });
}

/**
 * Replaces the operands with `result` (or removes them when it is null): the result takes the
 * base's (first id's) place in the stacking order and in its group; unrelated objects are kept.
 */
export function replaceOperands(
  project: Project,
  ids: readonly string[],
  result: SceneObject | null,
): Project {
  const selected = new Set(ids);
  const objects = project.objects.flatMap((o) =>
    o.id === ids[0] ? (result ? [result] : []) : selected.has(o.id) ? [] : [o],
  );
  const groups = project.groups?.map((g) => ({
    ...g,
    children: g.children.flatMap((key) =>
      key === ids[0] ? (result ? [result.id] : []) : selected.has(key) ? [] : [key],
    ),
  }));
  return { ...project, ...(groups ? { groups } : {}), objects };
}

/** Atomic replacement; operand order is selection order, never project z-order. */
export function booleanObjects(
  project: Project,
  ids: readonly string[],
  operation: BooleanOperation,
  id: string,
): { project: Project; object: VectorObject | null } {
  const objects = booleanOperands(project, ids);
  if (objects[0].kind === 'image')
    throw new Error('An image that comes first stays an image: its pixels are clipped, not traced.');
  if (project.objects.some((o) => o.id === id)) throw new Error('The result ID is already in use.');
  const paths = booleanPaths(objects, operation);
  const object: VectorObject | null = paths.length
    ? {
        layerId: objects[0].layerId,
        locked: objects[0].locked,
        visible: objects[0].visible,
        ...(objects[0].kind === 'vector' ? { drawn: objects[0].drawn } : {}),
        kind: 'vector',
        id,
        name: `${objects[0].name} (${operation})`,
        paths,
        transform: IDENTITY,
        shape: undefined,
        // Shapes and text stay editable inside the result (see `live-boolean.ts`).
        ...(canKeepParts(objects) ? { boolean: { operation, parts: objects.map((o) => toPart(o)) } } : {}),
      }
    : null;
  // Keep the result at the base's stacking position and retain all unrelated objects and assets.
  return { project: replaceOperands(project, ids, object), object };
}
