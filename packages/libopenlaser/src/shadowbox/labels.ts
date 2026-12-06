/**
 * Who owns each pixel. Every opaque pixel belongs to exactly one piece, so nothing is cut twice:
 * - a focal point, when one was picked there;
 * - else the zone it was moved to by hand;
 * - else the zone its depth falls in.
 *
 * Owners are numbered zones first (0..zones-1, far to near), then focal points. Deleted zones and
 * transparent pixels belong to nobody (NO_OWNER).
 */
import { zoneOf } from './zones';
import type { DepthField, PixelRect } from './types';

export const NO_OWNER = 255;
/** Focal points a split may have: owner numbers must fit in a byte beside the zones. */
export const MAX_FOCALS = 64;

export interface OwnerInputs {
  field: DepthField;
  cutoffs: readonly number[];
  /** Per pixel: 0 = by depth, else the zone index + 1 it was moved to. */
  zoneMap: Uint8Array;
  /** Per pixel: 0 = none, else the focal point index + 1. */
  focalMap: Uint8Array;
  /** Zone indices that make no layer. */
  deletedZones?: ReadonlySet<number>;
}

/** The owner of every pixel, or only of those in `rect` (written into `into`). */
export function composeOwners(inputs: OwnerInputs, into?: Uint8Array, rect?: PixelRect): Uint8Array {
  const { field, cutoffs, zoneMap, focalMap, deletedZones } = inputs;
  const { width, height, depth, opaque } = field;
  const zones = cutoffs.length + 1;
  const out = into ?? new Uint8Array(width * height);
  const r = rect ?? { x0: 0, y0: 0, x1: width, y1: height };
  for (let y = r.y0; y < r.y1; y++) {
    for (let x = r.x0; x < r.x1; x++) {
      const i = y * width + x;
      if (!opaque[i]) {
        out[i] = NO_OWNER;
        continue;
      }
      if (focalMap[i]) {
        out[i] = zones + focalMap[i] - 1;
        continue;
      }
      const zone = zoneMap[i] && zoneMap[i] <= zones ? zoneMap[i] - 1 : zoneOf(depth[i], cutoffs);
      out[i] = deletedZones?.has(zone) ? NO_OWNER : zone;
    }
  }
  return out;
}

/** Pixels per owner (index = owner number). */
export function ownerCounts(owners: Uint8Array): Uint32Array {
  const counts = new Uint32Array(256);
  for (let i = 0; i < owners.length; i++) counts[owners[i]]++;
  return counts;
}

/**
 * The material of the sheet for `owner`: 1 where the sheet stays, 0 where it is cut away.
 * With `inFront` (fill behind), the sheet also continues under the pieces stacked in front of it.
 */
export function sheetMaterial(owners: Uint8Array, owner: number, inFront?: ReadonlySet<number>): Uint8Array {
  const out = new Uint8Array(owners.length);
  for (let i = 0; i < owners.length; i++) {
    const o = owners[i];
    out[i] = o === owner || (inFront !== undefined && o !== NO_OWNER && inFront.has(o)) ? 1 : 0;
  }
  return out;
}

/** Rewrites every value of `map` through `table` (256 entries), in place. */
export function remap(map: Uint8Array, table: ArrayLike<number>): Uint8Array {
  for (let i = 0; i < map.length; i++) map[i] = table[map[i]];
  return map;
}

/** A lookup table that keeps every value except the ones in `changes`. */
export function remapTable(changes: Record<number, number>): Uint8Array {
  const table = new Uint8Array(256);
  for (let v = 0; v < 256; v++) table[v] = v in changes ? changes[v] : v;
  return table;
}

/**
 * Zone-map values after zone `removed` is merged into its neighbor (the cutoff between them goes):
 * hand-moved pixels of the removed zone follow it into `into`, and the zones above shift down.
 */
export function zoneMergeTable(removed: number, into: number): Uint8Array {
  const changes: Record<number, number> = {};
  const target = into > removed ? into - 1 : into;
  for (let z = 0; z < 255; z++) {
    if (z === removed) changes[z + 1] = target + 1;
    else if (z > removed) changes[z + 1] = z;
  }
  return remapTable(changes);
}

/** Zone-map values after a new zone is inserted at index `at` (the zones from `at` shift up). */
export function zoneInsertTable(at: number): Uint8Array {
  const changes: Record<number, number> = {};
  for (let z = 254; z >= at; z--) changes[z + 1] = Math.min(255, z + 2);
  return remapTable(changes);
}

/** Focal-map values after focal point `removed` goes: its pixels become `into` (0 = none). */
export function focalRemoveTable(removed: number, into: number | null): Uint8Array {
  const changes: Record<number, number> = {};
  const target = into === null ? 0 : (into > removed ? into - 1 : into) + 1;
  for (let f = 0; f < 254; f++) {
    if (f === removed) changes[f + 1] = target;
    else if (f > removed) changes[f + 1] = f;
  }
  return remapTable(changes);
}

/** Bounding box of the set pixels of `mask`, or null when there are none. */
export function maskBounds(mask: Uint8Array, width: number, height: number): PixelRect | null {
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!mask[y * width + x]) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return x1 < 0 ? null : { x0, y0, x1: x1 + 1, y1: y1 + 1 };
}
