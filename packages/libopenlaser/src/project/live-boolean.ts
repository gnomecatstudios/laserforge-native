/**
 * Editable Booleans. The result of a Boolean of shapes and text keeps its operands as parts, so a
 * part can be moved, turned or resized inside the result without undoing the operation. The
 * result's `paths` is always the Boolean of its parts, so CAM, export and the canvas never need
 * to know about the parts. Parts are stored relative to the result's transform: moving or scaling
 * the whole result carries them along.
 */
import { IDENTITY, apply, invert, multiply } from '../geometry/mat2d';
import type { Mat2D, PathData } from '../geometry/types';
import { booleanPaths, type BooleanOperation } from './boolean';
import type { BooleanParts, Id, Project, SceneObject, VectorObject } from './types';

/** Shapes and text can be kept as parts; images (clipped pixels) cannot. */
export function canKeepParts(objects: readonly SceneObject[]): boolean {
  return objects.every((o) => o.kind === 'vector' || o.kind === 'text');
}

/** An operand as a part: its outline and placement only (text keeps its outlines, not its font). */
export function toPart(object: SceneObject, owner: Mat2D = IDENTITY): VectorObject {
  if (object.kind === 'image') throw new Error('Images cannot be kept as Boolean parts.');
  const inverse = invert(owner);
  if (!inverse) throw new Error('The Boolean result has no area to hold its parts.');
  return {
    kind: 'vector',
    id: object.id,
    name: object.name,
    layerId: object.layerId,
    locked: false,
    visible: true,
    transform: multiply(inverse, object.transform),
    paths: object.paths,
    ...(object.kind === 'vector' && object.drawn ? { drawn: true } : {}),
  };
}

/** True when `object` is a Boolean result whose parts can still be edited. */
export function hasParts(
  object: SceneObject | null | undefined,
): object is VectorObject & { boolean: BooleanParts } {
  return object?.kind === 'vector' && !!object.boolean?.parts.length;
}

/** The parts placed on the bed, on the result's layer, as the canvas draws and picks them. */
export function partsOnBed(owner: VectorObject): VectorObject[] {
  return (owner.boolean?.parts ?? []).map((part) => ({
    ...part,
    layerId: owner.layerId,
    transform: multiply(owner.transform, part.transform),
  }));
}

function toLocal(paths: PathData[], inverse: Mat2D): PathData[] {
  return paths.map((p) => ({
    ...p,
    start: apply(inverse, p.start),
    segments: p.segments.map((s) =>
      s.type === 'C'
        ? { ...s, c1: apply(inverse, s.c1), c2: apply(inverse, s.c2), to: apply(inverse, s.to) }
        : { ...s, to: apply(inverse, s.to) },
    ),
  }));
}

/** The result with new parts and the geometry recalculated from them (possibly empty). */
export function withParts(
  owner: VectorObject,
  operation: BooleanOperation,
  parts: VectorObject[],
): VectorObject {
  const inverse = invert(owner.transform);
  if (!inverse) throw new Error(`${owner.name} has no area to hold its parts.`);
  const next: VectorObject = { ...owner, boolean: { operation, parts } };
  return { ...next, paths: toLocal(booleanPaths(partsOnBed(next), operation), inverse) };
}

function replaceObject(project: Project, object: VectorObject): Project {
  return { ...project, objects: project.objects.map((o) => (o.id === object.id ? object : o)) };
}

function ownerOf(project: Project, ownerId: Id): VectorObject & { boolean: BooleanParts } {
  const owner = project.objects.find((o) => o.id === ownerId);
  if (!hasParts(owner)) throw new Error('That object no longer has editable Boolean parts.');
  return owner;
}

/** Places parts (by id, in bed space) and recalculates the result. */
export function setPartTransforms(
  project: Project,
  ownerId: Id,
  transforms: ReadonlyMap<Id, Mat2D>,
): Project {
  const owner = ownerOf(project, ownerId);
  const inverse = invert(owner.transform);
  if (!inverse) return project;
  const parts = owner.boolean.parts.map((part) => {
    const bed = transforms.get(part.id);
    return bed ? { ...part, transform: multiply(inverse, bed) } : part;
  });
  return replaceObject(project, withParts(owner, owner.boolean.operation, parts));
}

/** Changes a result's operation (Union, Subtract, Intersect, Exclude), keeping its parts. */
export function setPartsOperation(project: Project, ownerId: Id, operation: BooleanOperation): Project {
  const owner = ownerOf(project, ownerId);
  if (owner.boolean.operation === operation) return project;
  return replaceObject(project, withParts(owner, operation, owner.boolean.parts));
}

/** Takes parts out of a result; at least two must stay (one part is no Boolean). */
export function removeParts(project: Project, ownerId: Id, ids: ReadonlySet<Id>): Project {
  const owner = ownerOf(project, ownerId);
  const parts = owner.boolean.parts.filter((p) => !ids.has(p.id));
  if (parts.length === owner.boolean.parts.length) return project;
  if (parts.length < 2)
    throw new Error('A Boolean needs at least two parts. Use Release parts to separate them.');
  return replaceObject(project, withParts(owner, owner.boolean.operation, parts));
}

/**
 * Undoes the Boolean: the parts come back as separate shapes in the result's place, on their
 * own layers when those still exist. Text comes back as its outlines.
 */
export function releaseParts(
  project: Project,
  ownerId: Id,
  makeId: () => Id,
): { project: Project; ids: Id[] } {
  const owner = ownerOf(project, ownerId);
  // The result's own id is free again once it is gone.
  const taken = new Set(project.objects.filter((o) => o.id !== ownerId).map((o) => o.id));
  for (const g of project.groups ?? []) taken.add(g.id);
  const layers = new Set(project.layers.map((l) => l.id));
  const released = partsOnBed(owner).map((part, i): VectorObject => {
    const id = taken.has(part.id) ? makeId() : part.id;
    taken.add(id);
    const stored = owner.boolean.parts[i].layerId;
    return {
      ...part,
      id,
      layerId: layers.has(stored) ? stored : owner.layerId,
      locked: owner.locked,
      visible: owner.visible,
    };
  });
  const ids = released.map((o) => o.id);
  const objects = project.objects.flatMap((o) => (o.id === ownerId ? released : [o]));
  const groups = project.groups?.map((g) => ({
    ...g,
    children: g.children.flatMap((key) => (key === ownerId ? ids : [key])),
  }));
  return { project: { ...project, objects, ...(groups ? { groups } : {}) }, ids };
}

/**
 * After an edit, a result whose geometry was changed some other way (nodes edited, outlined,
 * replaced) no longer matches its parts: it keeps the new geometry and drops the parts.
 */
export function dropStaleParts(previous: Project, next: Project): Project {
  if (previous.objects === next.objects) return next;
  const before = new Map(previous.objects.map((o) => [o.id, o]));
  let changed = false;
  const objects = next.objects.map((o) => {
    if (o.kind !== 'vector' || !o.boolean) return o;
    const old = before.get(o.id);
    if (!old || old.kind !== 'vector' || old.paths === o.paths || old.boolean !== o.boolean) return o;
    changed = true;
    const { boolean: _dropped, ...rest } = o;
    return rest;
  });
  return changed ? { ...next, objects } : next;
}
