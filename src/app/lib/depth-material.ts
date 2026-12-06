/**
 * Depth mode's material sums. A depth map only says how deep each point goes as a share of full
 * depth (black, the layer's full power); how many millimetres that is depends on the laser, the
 * layer's speed and passes, and the material. Measuring how deep full power burns on a scrap
 * (`fullDepthMm`) links the two, so a max depth in mm becomes the map's depth limit in percent.
 */
import type { DepthMaterial } from '$lib/storage/preferences';

/** The relief is at risk once its deepest point is this close to the back of the material. */
export const THROUGH_MARGIN = 0.9;

const clampLimit = (percent: number) => Math.min(100, Math.max(1, percent));

/** Both the max depth and how deep full power burns are known, so the max depth sets the limit. */
export function holdsMaxDepth(material: DepthMaterial): boolean {
  return material.maxDepthMm > 0 && material.fullDepthMm > 0;
}

/**
 * The depth limit the map is made with, percent of full depth: from the material's max depth
 * when the max depth and full power depth are known, else `manual`, the limit set by hand.
 */
export function depthLimit(material: DepthMaterial, manual: number): number {
  if (!holdsMaxDepth(material)) return clampLimit(Number.isFinite(manual) ? manual : 100);
  return clampLimit((material.maxDepthMm / material.fullDepthMm) * 100);
}

/** The max depth, mm, that gives a depth limit of `percent` (needs full power depth). */
export function maxDepthFor(material: DepthMaterial, percent: number): number {
  return (material.fullDepthMm * clampLimit(percent)) / 100;
}

/**
 * How deep the deepest point goes, mm: what full power burns, cut to the depth limit; or, until
 * that is measured, the max depth asked for. Null when neither is known.
 */
export function deepestMm(material: DepthMaterial, limit: number): number | null {
  if (material.fullDepthMm > 0) return (material.fullDepthMm * clampLimit(limit)) / 100;
  return material.maxDepthMm > 0 ? material.maxDepthMm : null;
}

/** The deepest point would reach the back of the material, or come within a tenth of it. */
export function burnsThrough(material: DepthMaterial, limit: number): boolean {
  const deepest = deepestMm(material, limit);
  return deepest !== null && material.thicknessMm > 0 && deepest >= material.thicknessMm * THROUGH_MARGIN;
}

/** Full power burns less deep than the max depth asked for, so the relief stops short of it. */
export function fallsShort(material: DepthMaterial): boolean {
  return holdsMaxDepth(material) && material.fullDepthMm < material.maxDepthMm;
}
