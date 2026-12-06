/**
 * Will the sheet hold together once it is cut? A sheet is its material inside the window plus the
 * frame all around it, so material that touches the window's edge is held by the frame. Material
 * that does not, an island, would drop out: it is flagged, and can be held on with a bridge (a
 * straight tab to the nearest part that is held). Parts narrower than the material can take are
 * flagged as fragile.
 *
 * Connectivity is 4-way: pixels that only touch at a corner are not joined once cut.
 */
import type { Vec2 } from '../geometry/types';
import { distanceTransform } from './edt';
import { forEachInCapsule } from './select';

export interface Components {
  /** Component per pixel, -1 outside the mask. */
  labels: Int32Array;
  sizes: number[];
  /** 1 for components that touch the image border. */
  border: Uint8Array;
}

/** 4-connected components of `mask`. */
export function components(mask: Uint8Array, width: number, height: number): Components {
  const labels = new Int32Array(width * height).fill(-1);
  const sizes: number[] = [];
  const border: number[] = [];
  const stack: number[] = [];
  for (let start = 0; start < labels.length; start++) {
    if (!mask[start] || labels[start] >= 0) continue;
    const id = sizes.length;
    let size = 0;
    let touches = 0;
    labels[start] = id;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop()!;
      size++;
      const x = i % width;
      const y = (i - x) / width;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) touches = 1;
      if (x > 0 && mask[i - 1] && labels[i - 1] < 0) {
        labels[i - 1] = id;
        stack.push(i - 1);
      }
      if (x < width - 1 && mask[i + 1] && labels[i + 1] < 0) {
        labels[i + 1] = id;
        stack.push(i + 1);
      }
      if (y > 0 && mask[i - width] && labels[i - width] < 0) {
        labels[i - width] = id;
        stack.push(i - width);
      }
      if (y < height - 1 && mask[i + width] && labels[i + width] < 0) {
        labels[i + width] = id;
        stack.push(i + width);
      }
    }
    sizes.push(size);
    border.push(touches);
  }
  return { labels, sizes, border: Uint8Array.from(border) };
}

export interface Island {
  /** Pixels in it. */
  pixels: number;
  /** Its center, in pixels. */
  center: Vec2;
  /** Bounding box, in pixels. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Material not held by the frame, at least `minPixels` big (smaller bits are dropped when traced). */
export function floatingIslands(
  material: Uint8Array,
  width: number,
  height: number,
  minPixels = 1,
): Island[] {
  const { labels, sizes, border } = components(material, width, height);
  const boxes = sizes.map(() => ({ x0: width, y0: height, x1: 0, y1: 0, sx: 0, sy: 0 }));
  for (let i = 0; i < labels.length; i++) {
    const id = labels[i];
    if (id < 0 || border[id] || sizes[id] < minPixels) continue;
    const x = i % width;
    const y = (i - x) / width;
    const b = boxes[id];
    b.x0 = Math.min(b.x0, x);
    b.y0 = Math.min(b.y0, y);
    b.x1 = Math.max(b.x1, x + 1);
    b.y1 = Math.max(b.y1, y + 1);
    b.sx += x + 0.5;
    b.sy += y + 0.5;
  }
  const out: Island[] = [];
  sizes.forEach((size, id) => {
    if (border[id] || size < minPixels) return;
    const b = boxes[id];
    out.push({
      pixels: size,
      center: { x: b.sx / size, y: b.sy / size },
      x0: b.x0,
      y0: b.y0,
      x1: b.x1,
      y1: b.y1,
    });
  });
  return out.sort((a, b) => b.pixels - a.pixels);
}

/** Draws a straight tab of `widthPx` from a to b into `material`. */
export function drawBridge(
  material: Uint8Array,
  width: number,
  height: number,
  a: Vec2,
  b: Vec2,
  widthPx: number,
): void {
  forEachInCapsule(width, height, a, b, widthPx / 2, (i) => (material[i] = 1));
}

export interface BridgeResult {
  /** Tabs, in pixels, from the island to what holds it. */
  bridges: Array<{ a: Vec2; b: Vec2 }>;
  /** Islands still floating (more than `maxBridges`). */
  left: number;
}

/**
 * Tabs that hold every island of at least `minPixels` on: the nearest island first, each to the
 * nearest material already held (or the frame), so islands near each other chain together.
 */
export function bridgeIslands(
  material: Uint8Array,
  width: number,
  height: number,
  widthPx: number,
  minPixels = 1,
  maxBridges = 40,
): BridgeResult {
  const mat = material.slice();
  const bridges: Array<{ a: Vec2; b: Vec2 }> = [];
  for (;;) {
    const { labels, sizes, border } = components(mat, width, height);
    const floating = sizes.some((s, id) => !border[id] && s >= minPixels);
    if (!floating) return { bridges, left: 0 };
    if (bridges.length >= maxBridges) {
      return { bridges, left: sizes.filter((s, id) => !border[id] && s >= minPixels).length };
    }
    // Held: material in a component on the border, and the frame (the border ring itself).
    const held = new Uint8Array(width * height);
    for (let i = 0; i < held.length; i++) {
      const x = i % width;
      const y = (i - x) / width;
      if ((labels[i] >= 0 && border[labels[i]]) || x === 0 || y === 0 || x === width - 1 || y === height - 1)
        held[i] = 1;
    }
    const { dist2, nearest } = distanceTransform(held, width, height);
    let best = -1;
    let bestDist = Infinity;
    for (let i = 0; i < labels.length; i++) {
      const id = labels[i];
      if (id < 0 || border[id] || sizes[id] < minPixels) continue;
      if (dist2[i] < bestDist) {
        bestDist = dist2[i];
        best = i;
      }
    }
    if (best < 0 || nearest[best] < 0) return { bridges, left: 0 };
    const to = nearest[best];
    const point = (i: number): Vec2 => ({ x: (i % width) + 0.5, y: Math.floor(i / width) + 0.5 });
    const bridge = { a: point(best), b: point(to) };
    bridges.push(bridge);
    drawBridge(mat, width, height, bridge.a, bridge.b, Math.max(1, widthPx));
  }
}

export interface ThinSpots {
  /** 1 on material narrower than the minimum width. */
  mask: Uint8Array;
  /** Fragile places, largest first. */
  spots: Array<{ center: Vec2; pixels: number }>;
}

/**
 * Parts of the material narrower than `minWidthPx`: what a morphological opening of that width
 * removes. Material running into the frame at the window's edge is not counted as an edge.
 */
export function thinSpots(
  material: Uint8Array,
  width: number,
  height: number,
  minWidthPx: number,
): ThinSpots {
  const n = width * height;
  const mask = new Uint8Array(n);
  const r = minWidthPx / 2;
  const empty = new Uint8Array(n);
  let anyEmpty = false;
  for (let i = 0; i < n; i++) {
    if (!material[i]) {
      empty[i] = 1;
      anyEmpty = true;
    }
  }
  if (!anyEmpty || r <= 0.5) return { mask, spots: [] };
  const toEmpty = distanceTransform(empty, width, height).dist2;
  const core = new Uint8Array(n);
  let anyCore = false;
  for (let i = 0; i < n; i++) {
    if (material[i] && toEmpty[i] > r * r) {
      core[i] = 1;
      anyCore = true;
    }
  }
  const toCore = anyCore ? distanceTransform(core, width, height).dist2 : null;
  for (let i = 0; i < n; i++) if (material[i] && (!toCore || toCore[i] > r * r)) mask[i] = 1;
  const { labels, sizes } = components(mask, width, height);
  const sums = sizes.map(() => ({ x: 0, y: 0 }));
  for (let i = 0; i < n; i++) {
    const id = labels[i];
    if (id < 0) continue;
    sums[id].x += (i % width) + 0.5;
    sums[id].y += Math.floor(i / width) + 0.5;
  }
  const least = Math.max(4, Math.round(r * r));
  const spots = sizes
    .map((pixels, id) => ({ pixels, center: { x: sums[id].x / pixels, y: sums[id].y / pixels } }))
    .filter((s) => s.pixels >= least)
    .sort((a, b) => b.pixels - a.pixels);
  return { mask, spots };
}
