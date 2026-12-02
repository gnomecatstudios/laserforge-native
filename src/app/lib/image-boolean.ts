/**
 * Boolean operations with an image first: the image stays an image. Its pixels inside the result
 * are kept and the rest cleared, then it is cropped to what is left, in place (see `maskRaster`).
 * Nothing is traced. The other operands are used up, as in every Boolean operation.
 */
import { apply, invert } from 'libopenlaser/geometry';
import type { Vec2 } from 'libopenlaser/geometry';
import { removeUnusedAssets, replaceOperands } from 'libopenlaser/project';
import type { BooleanOperation, Id, ImageObject, Project } from 'libopenlaser/project';
import type { MaskResult } from '$lib/workers/protocol';
import { baseName, partObject } from './separate-place';

/** Bed-space rings in the image's object space (mm, Y-up), where its pixels are laid out. */
export function ringsInImage(image: ImageObject, rings: readonly Vec2[][]): Vec2[][] {
  const toImage = invert(image.transform);
  if (!toImage) throw new Error(`${image.name} has no area.`);
  return rings.map((ring) => ring.map((p) => apply(toImage, p)));
}

/**
 * The project with the operands replaced by what is left of the image, which takes the image's
 * place, layer and settings. Null `result.part` (nothing left) removes the operands.
 */
export function placeImageBoolean(
  project: Project,
  operandIds: readonly Id[],
  result: MaskResult,
  operation: BooleanOperation,
  ids: { object: Id; asset: Id },
): { project: Project; object: ImageObject | null } {
  const image = project.objects.find((o): o is ImageObject => o.id === operandIds[0] && o.kind === 'image');
  if (!image) throw new Error('The image is no longer in the project.');
  if (!result.part)
    return { project: removeUnusedAssets(replaceOperands(project, operandIds, null)), object: null };
  const name = `${baseName(image.name)} (${operation})`;
  const { object, asset } = partObject(image, result, result.part, ids, name, image.layerId);
  const next = replaceOperands(
    { ...project, assets: { ...project.assets, [asset.id]: asset } },
    operandIds,
    object,
  );
  return { project: removeUnusedAssets(next), object };
}
