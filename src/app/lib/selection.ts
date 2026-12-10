/** Geometry of the current selection, in bed space. */
import { objectBounds } from 'libopenlaser/cam';
import { textPlaceholderSize } from 'libopenlaser/project';
import {
  decompose,
  multiply,
  rotationAbout,
  scalingAbout,
  transformRect,
  translation,
  unionRect,
} from 'libopenlaser/geometry';
import type { Mat2D, Rect, Vec2 } from 'libopenlaser/geometry';
import type { Anchor, Id, Project, SceneObject } from 'libopenlaser/project';

export function selectedObjects(project: Project, ids: ReadonlySet<Id>): SceneObject[] {
  return project.objects.filter((o) => ids.has(o.id));
}

export function boundsOf(objects: SceneObject[]): Rect | null {
  let bounds: Rect | null = null;
  for (const object of objects) {
    // Text still waiting for its font has no outlines; use its estimated block meanwhile.
    const b =
      object.kind === 'text' && object.paths.length === 0
        ? transformRect(object.transform, {
            minX: 0,
            minY: 0,
            maxX: textPlaceholderSize(object).width,
            maxY: textPlaceholderSize(object).height,
          })
        : objectBounds(object);
    bounds = unionRect(bounds, b);
  }
  return bounds;
}

/** Anchor point of a rect in bed space (Y up: 'b' is minY). */
export function anchorOf(r: Rect, anchor: Anchor): Vec2 {
  const x = anchor.endsWith('l') ? r.minX : anchor.endsWith('r') ? r.maxX : (r.minX + r.maxX) / 2;
  const y = anchor.startsWith('t') ? r.maxY : anchor.startsWith('b') ? r.minY : (r.minY + r.maxY) / 2;
  return { x, y };
}

/** Moves the selection so its anchor lands on `to`. */
export function moveAnchorTo(r: Rect, anchor: Anchor, to: Partial<Vec2>): Mat2D {
  const p = anchorOf(r, anchor);
  return translation((to.x ?? p.x) - p.x, (to.y ?? p.y) - p.y);
}

/** Scales the selection about its anchor to the requested size. */
export function resizeAbout(
  r: Rect,
  anchor: Anchor,
  size: { width?: number; height?: number },
  keepAspect: boolean,
): Mat2D {
  const w = r.maxX - r.minX;
  const h = r.maxY - r.minY;
  let sx = size.width !== undefined && w > 0 ? size.width / w : 1;
  let sy = size.height !== undefined && h > 0 ? size.height / h : 1;
  if (keepAspect) {
    if (size.width !== undefined) sy = sx;
    else sx = sy;
  }
  const p = anchorOf(r, anchor);
  return scalingAbout(sx, sy, p.x, p.y);
}

/** Multipliers in the Scale fields: the selection's size now over its size when it was picked. */
export interface ScaleFactors {
  x: number;
  y: number;
}

export const UNSCALED: ScaleFactors = { x: 1, y: 1 };

export type ScaleAxis = 'both' | 'x' | 'y';

function scaledApart(factors: ScaleFactors): boolean {
  return Math.abs(factors.x - factors.y) >= 1e-9;
}

/** The single Scale field's value: 1 when the width and height were scaled apart. */
export function uniformScale(factors: ScaleFactors): number {
  return scaledApart(factors) ? 1 : factors.x;
}

/**
 * A Scale field edit as the factors it starts from and ends at. The width and height fields set
 * their own axis. The single field sets both; after the axes were scaled apart it starts over
 * from the current size, as it then shows 1.
 */
export function scaleStep(
  current: ScaleFactors,
  axis: ScaleAxis,
  value: number,
): { from: ScaleFactors; to: ScaleFactors } {
  if (axis === 'x') return { from: current, to: { x: value, y: current.y } };
  if (axis === 'y') return { from: current, to: { x: current.x, y: value } };
  return { from: scaledApart(current) ? UNSCALED : current, to: { x: value, y: value } };
}

/** Scales the selection about its anchor from its size at the `from` factors to its size at `to`. */
export function rescaleAbout(r: Rect, anchor: Anchor, from: ScaleFactors, to: ScaleFactors): Mat2D {
  const p = anchorOf(r, anchor);
  return scalingAbout(to.x / from.x, to.y / from.y, p.x, p.y);
}

export function rotateAbout(r: Rect, anchor: Anchor, degrees: number): Mat2D {
  const p = anchorOf(r, anchor);
  return rotationAbout(degrees, p.x, p.y);
}

/** Rotation shown in the selection bar: the object's own rotation for a single object. */
export function displayRotation(objects: SceneObject[]): number {
  if (objects.length !== 1) return 0;
  const r = decompose(objects[0].transform).rotation;
  const normalized = ((r % 360) + 360) % 360;
  return Math.round(normalized * 1000) / 1000;
}

export { multiply };

/**
 * Whether resizing keeps proportions by default: on for text, images and imported or traced art,
 * whose proportions are the design; off for rectangles, ellipses and library shapes, which are
 * drawn to size.
 */
export function keepsAspectByDefault(objects: readonly SceneObject[]): boolean {
  return objects.some((o) => o.kind !== 'vector' || (!o.drawn && !o.shape));
}
