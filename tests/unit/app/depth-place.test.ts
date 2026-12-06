import { describe, expect, it } from 'vitest';
import { createProject, defaultLayer } from 'libopenlaser/project';
import type { ImageObject, Layer, Project } from 'libopenlaser/project';
import { DEPTH_LAYER_NAME, depthLayer, placeDepthMap } from '$app/lib/depth-place';

const png = new Blob([], { type: 'image/png' });
const map = { width: 400, height: 200, png };

function setup(change: Partial<ImageObject> = {}): Project {
  const base = createProject({ name: 'Test', id: () => 'p' });
  const image: ImageObject = {
    id: 'img',
    kind: 'image',
    layerId: 'L1',
    name: 'portrait.jpg',
    locked: false,
    visible: true,
    transform: [2, 0, 0, 2, 10, 20],
    assetId: 'a0',
    width: 50,
    height: 25,
    ...change,
  };
  const other: ImageObject = { ...image, id: 'other', name: 'other.jpg', layerId: 'L2', assetId: 'a1' };
  return {
    ...base,
    layers: [
      {
        ...defaultLayer({ id: 'L1', mode: 'image', name: 'Photo' }),
        power: 70,
        speed: 1800,
        passes: 3,
        materialId: 'birch',
      },
      defaultLayer({ id: 'L2', mode: 'image', name: 'Other' }),
    ],
    objects: [image, other],
    assets: {
      a0: { id: 'a0', mime: 'image/jpeg', name: 'portrait.jpg', data: png, widthPx: 800, heightPx: 400 },
      a1: { id: 'a1', mime: 'image/jpeg', name: 'other.jpg', data: png, widthPx: 80, heightPx: 40 },
    },
  };
}

/** Ids in order, and a layer copied from the original's as the editor's `layerLike` does. */
function tools() {
  let n = 0;
  const makeId = () => `n${n++}`;
  const newLayer = (source: Layer | null): Layer =>
    source
      ? { ...source, id: 'D', name: 'Layer 3', color: '#00FF00' }
      : defaultLayer({ id: 'D', mode: 'image', name: 'Layer 3' });
  return { makeId, newLayer };
}

describe('depthLayer', () => {
  it('engraves in Grayscale with neutral tone, keeping speed, power and passes', () => {
    const layer = depthLayer({
      ...defaultLayer({ id: 'X', mode: 'image', name: 'Photo' }),
      output: false,
      passes: 4,
      materialId: 'oak',
      image: { ...defaultLayer({ id: 'Y', mode: 'image' }).image!, gamma: 2, invert: true, dpi: 318 },
    });
    expect(layer.name).toBe(DEPTH_LAYER_NAME);
    expect(layer.output).toBe(true);
    expect(layer.passes).toBe(4);
    expect(layer.materialId).toBeUndefined();
    expect(layer.image).toMatchObject({
      algorithm: 'grayscale',
      passThrough: false,
      gamma: 1,
      invert: false,
      brightness: 0,
      contrast: 0,
      dpi: 318,
    });
  });

  it('keeps min power without a floor', () => {
    const base = { ...defaultLayer({ id: 'X', mode: 'image' }), power: 55, minPower: 0 };
    expect(depthLayer(base).minPower).toBe(0);
  });

  it('raises min power to the floor, never lowering it or passing the power', () => {
    const base = { ...defaultLayer({ id: 'X', mode: 'image' }), power: 55, minPower: 0 };
    expect(depthLayer(base, 10).minPower).toBe(10);
    expect(depthLayer({ ...base, minPower: 15 }, 10).minPower).toBe(15);
    expect(depthLayer({ ...base, power: 8 }, 10).minPower).toBe(8);
  });
});

describe('placeDepthMap min power', () => {
  it('gives the depth layer the min power asked for (a CO₂ firing point)', () => {
    const { makeId, newLayer } = tools();
    const placed = placeDepthMap(setup(), 'img', map, { keepOriginal: true, minPower: 10 }, makeId, newLayer);
    const layer = placed.project.layers.find((l) => l.id === placed.layerId);
    expect(layer).toMatchObject({ name: DEPTH_LAYER_NAME, power: 70, minPower: 10 });
  });

  it('leaves min power alone when none is asked for', () => {
    const { makeId, newLayer } = tools();
    const placed = placeDepthMap(setup(), 'img', map, { keepOriginal: true }, makeId, newLayer);
    const layer = placed.project.layers.find((l) => l.id === placed.layerId);
    expect(layer?.minPower).toBe(defaultLayer({ id: 'Z', mode: 'image' }).minPower);
  });
});

describe('placeDepthMap', () => {
  it('lays the map exactly over the original on a new layer after the original’s, and hides the original', () => {
    const { makeId, newLayer } = tools();
    const placed = placeDepthMap(setup(), 'img', map, { keepOriginal: true }, makeId, newLayer);
    const p = placed.project;

    expect(p.layers.map((l) => l.id)).toEqual(['L1', 'D', 'L2']);
    const layer = p.layers[1];
    expect(layer).toMatchObject({ name: DEPTH_LAYER_NAME, power: 70, speed: 1800, passes: 3 });
    expect(layer.image?.algorithm).toBe('grayscale');
    expect(placed.layerId).toBe('D');

    // Stacked right above the original, in the same place and size.
    expect(p.objects.map((o) => o.id)).toEqual(['img', placed.objectId, 'other']);
    const object = p.objects[1] as ImageObject;
    expect(object).toMatchObject({
      kind: 'image',
      layerId: 'D',
      name: 'portrait depth',
      visible: true,
      transform: [2, 0, 0, 2, 10, 20],
      width: 50,
      height: 25,
    });
    expect(p.assets[object.assetId]).toMatchObject({
      mime: 'image/png',
      name: 'portrait depth.png',
      widthPx: 400,
      heightPx: 200,
    });
    expect(p.assets[object.assetId].data).toBe(png);

    // The original stays, hidden so it does not burn, with its asset.
    expect(p.objects[0]).toMatchObject({ id: 'img', visible: false });
    expect(p.assets.a0).toBeDefined();
  });

  it('replaces the original when it is not kept', () => {
    const { makeId, newLayer } = tools();
    const placed = placeDepthMap(setup(), 'img', map, { keepOriginal: false }, makeId, newLayer);
    expect(placed.project.objects.map((o) => o.id)).toEqual([placed.objectId, 'other']);
    expect(placed.project.assets.a0).toBeUndefined();
    expect(placed.project.assets.a1).toBeDefined();
  });

  it('makes a burning map from a reference image, without the reference tag', () => {
    const { makeId, newLayer } = tools();
    const project = setup({ reference: { opacity: 0.4 }, locked: true });
    const placed = placeDepthMap(project, 'img', map, { keepOriginal: true }, makeId, newLayer);
    const object = placed.project.objects.find((o) => o.id === placed.objectId) as ImageObject;
    expect(object.reference).toBeUndefined();
    expect(object.locked).toBe(false);
  });

  it('fails when the image has gone', () => {
    const { makeId, newLayer } = tools();
    expect(() => placeDepthMap(setup(), 'gone', map, { keepOriginal: true }, makeId, newLayer)).toThrow(
      /no longer/,
    );
  });
});
