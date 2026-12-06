/**
 * Puts a depth map into the project: a new image exactly over the original, on a new layer right
 * after the original's, set to engrave in Grayscale with its tone left alone (the map already is
 * the relief: white stays untouched, black burns deepest). The original is hidden underneath, so
 * it can be made into another map, or removed. One undo step.
 */
import { DEFAULT_IMAGE_SETTINGS } from 'libopenlaser/cam';
import { addLayer, removeObjects, updateObject } from 'libopenlaser/project';
import type { Asset, Id, ImageObject, Layer, MakeId, Project } from 'libopenlaser/project';
import { baseName } from './separate-place';

export const DEPTH_LAYER_NAME = 'Depth map';

export interface DepthOutput {
  width: number;
  height: number;
  png: Blob;
}

export interface DepthPlaced {
  project: Project;
  objectId: Id;
  layerId: Id;
}

/**
 * A depth map's layer from `base` (a copy of the original's layer, with its own id and color):
 * Grayscale, neutral tone, burning. Speed, power and passes stay as they were. Min power is raised
 * to `minPower` (a CO₂ tube's firing point), never past the layer's power: below it the tube does
 * not fire, and the shallow part of the relief would not burn at all.
 */
export function depthLayer(base: Layer, minPower = 0): Layer {
  const { materialId: _material, ...rest } = base;
  return {
    ...rest,
    name: DEPTH_LAYER_NAME,
    mode: 'image',
    visible: true,
    output: true,
    minPower: Math.min(base.power, Math.max(base.minPower, minPower)),
    image: {
      ...(base.image ?? DEFAULT_IMAGE_SETTINGS),
      algorithm: 'grayscale',
      passThrough: false,
      brightness: 0,
      contrast: 0,
      gamma: 1,
      invert: false,
    },
  };
}

export function placeDepthMap(
  project: Project,
  imageId: Id,
  map: DepthOutput,
  /** `minPower`: the least power the map's layer burns with, percent (see `depthLayer`). */
  options: { keepOriginal: boolean; minPower?: number },
  makeId: MakeId,
  /** A new layer like the original's (or a fresh image layer when it has none). */
  newLayer: (source: Layer | null) => Layer,
): DepthPlaced {
  const image = project.objects.find((o): o is ImageObject => o.id === imageId && o.kind === 'image');
  if (!image) throw new Error('The image is no longer in the project.');
  const source = project.layers.find((l) => l.id === image.layerId) ?? null;
  const layer = depthLayer(newLayer(source), options.minPower);
  const name = `${baseName(image.name)} depth`;
  const asset: Asset = {
    id: makeId(),
    mime: 'image/png',
    name: `${name}.png`,
    data: map.png,
    widthPx: map.width,
    heightPx: map.height,
  };
  // Same box and placement as the original, so the relief lands exactly where the picture was.
  const object: ImageObject = {
    id: makeId(),
    kind: 'image',
    layerId: layer.id,
    name,
    locked: false,
    visible: true,
    transform: image.transform,
    assetId: asset.id,
    width: image.width,
    height: image.height,
  };

  const at = source ? project.layers.indexOf(source) + 1 : project.layers.length;
  let next = addLayer(project, layer, at);
  // The map sits just above the original in the stacking order.
  next = {
    ...next,
    assets: { ...next.assets, [asset.id]: asset },
    objects: next.objects.flatMap((o) => (o.id === image.id ? [o, object] : [o])),
  };
  next = options.keepOriginal
    ? updateObject(next, image.id, { visible: false })
    : removeObjects(next, new Set([image.id]));
  return { project: next, objectId: object.id, layerId: layer.id };
}
