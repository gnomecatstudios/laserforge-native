import { beforeEach, expect, it, vi } from 'vitest';
import {
  apply,
  flattenPaths,
  IDENTITY,
  multiply,
  rotationAbout,
  signedArea,
  translation,
} from 'libopenlaser/geometry';
import {
  booleanObjects,
  booleanPaths,
  createProject,
  defaultLayer,
  imageBooleanRegion,
  type ImageObject,
  type SceneObject,
  type VectorObject,
} from 'libopenlaser/project';
import type { MaskRequest, MaskResult } from '$lib/workers/protocol';
import { editor } from '../../../src/app/state/editor.svelte';
import { booleanSelection, booleanSelectionIssue } from '../../../src/app/unite';
import { placeImageBoolean, ringsInImage } from '../../../src/app/lib/image-boolean';

const mask = vi.hoisted(() => ({
  requests: [] as unknown[],
  result: null as unknown,
}));
vi.mock('../../../src/app/lib/cam-client', () => ({
  maskImageInWorker: async (request: unknown) => {
    mask.requests.push(request);
    return mask.result;
  },
}));

function square(id: string, x = 0, y = 0, size = 10): VectorObject {
  return {
    id,
    name: id,
    kind: 'vector',
    layerId: 'layer',
    visible: true,
    locked: false,
    transform: [1, 0, 0, 1, x, y],
    paths: [
      {
        start: { x: 0, y: 0 },
        closed: true,
        segments: [
          { type: 'L', to: { x: size, y: 0 } },
          { type: 'L', to: { x: size, y: size } },
          { type: 'L', to: { x: 0, y: size } },
        ],
      },
    ],
  };
}
/** A 20 × 10 mm image of 40 × 20 px, its bottom-left corner at (x, y). */
function photo(id: string, x = 0, y = 0): ImageObject {
  return {
    id,
    name: `${id}.jpg`,
    kind: 'image',
    layerId: 'photos',
    visible: true,
    locked: false,
    transform: [1, 0, 0, 1, x, y],
    assetId: `${id}-asset`,
    width: 20,
    height: 10,
  };
}
const area = (paths: ReturnType<typeof booleanPaths>) =>
  Math.abs(flattenPaths(paths, IDENTITY).reduce((sum, p) => sum + signedArea(p.points), 0));
const project = (objects: SceneObject[] = [square('a'), square('b', 5)]) => ({
  ...createProject(),
  layers: [defaultLayer({ id: 'layer', mode: 'line' })],
  objects,
});
beforeEach(() => editor.open(project()));

it.each([
  ['union', 150],
  ['subtract', 50],
  ['intersect', 50],
  ['exclude', 100],
] as const)('%s overlapping shapes', (op, expected) => {
  expect(area(booleanPaths([square('a'), square('b', 5)], op))).toBeCloseTo(expected);
});
it('subtraction creates a hole and retains disconnected pieces', () => {
  const hole = booleanPaths([square('a'), square('b', 2, 2, 6)], 'subtract');
  expect(hole).toHaveLength(2);
  expect(area(hole)).toBeCloseTo(64);
  const cutter = square('c', 4, -1);
  cutter.transform = [0.2, 0, 0, 1.2, 4, -1];
  const split = booleanPaths([square('a'), cutter], 'subtract');
  expect(split).toHaveLength(2);
  expect(area(split)).toBeCloseTo(80);
});
it('subtracts all later operands', () => {
  expect(
    area(booleanPaths([square('a'), square('b', 0, 0, 2), square('c', 8, 8, 2)], 'subtract')),
  ).toBeCloseTo(92);
});
it('intersection keeps only the area common to every operand', () => {
  expect(area(booleanPaths([square('a'), square('b', 5), square('c', 7)], 'intersect'))).toBeCloseTo(30);
});
it.each(['intersect', 'exclude', 'subtract'] as const)('%s handles empty results', (op) => {
  const second = square('b', op === 'intersect' ? 20 : 0);
  expect(booleanPaths([square('a'), second], op)).toEqual([]);
});
it('XOR follows odd parity with three and four identical operands', () => {
  expect(area(booleanPaths([square('a'), square('b'), square('c')], 'exclude'))).toBeCloseTo(100);
  expect(booleanPaths([square('a'), square('b'), square('c'), square('d')], 'exclude')).toEqual([]);
});
it.each(['union', 'subtract', 'intersect', 'exclude'] as const)('%s preserves compound holes', (op) => {
  const compound = square('a');
  compound.paths.push(
    ...square('hole', 0, 0, 6).paths.map((p) => ({
      ...p,
      start: { x: 2, y: 2 },
      segments: p.segments.map((s) => ({ ...s, to: { x: s.to.x + 2, y: s.to.y + 2 } })),
    })),
  );
  const result = booleanPaths([compound, square('b', 20)], op);
  expect(area(result)).toBeCloseTo(op === 'intersect' ? 0 : op === 'subtract' ? 64 : 164);
});
it('applies translation, rotation, mirroring and nonuniform scaling before clipping', () => {
  const a = square('a');
  a.transform = multiply(translation(30, 40), multiply(rotationAbout(45, 0, 0), [-2, 0, 0, 3, 0, 0]));
  const b = { ...a, id: 'b' };
  expect(area(booleanPaths([a, b], 'intersect'))).toBeCloseTo(600, 0);
  expect(booleanPaths([a, b], 'exclude')).toEqual([]);
});
it('flattens curves with the shared tolerance', () => {
  const curved = square('a');
  curved.paths[0].segments[0] = { type: 'C', c1: { x: 3, y: -3 }, c2: { x: 7, y: -3 }, to: { x: 10, y: 0 } };
  const paths = booleanPaths([curved, { ...curved, id: 'b' }], 'union');
  expect(paths[0].segments.length).toBeGreaterThan(4);
  expect(area(paths)).toBeGreaterThan(100);
});
it('rejects open, empty, nonfinite, degenerate, unsupported and locked operands', () => {
  const open = square('open');
  open.paths[0].closed = false;
  const invalid = square('invalid');
  invalid.paths[0].start.x = NaN;
  const empty = square('empty');
  empty.paths = [];
  const degenerate = square('point', 0, 0, 0);
  for (const object of [open, invalid, empty, degenerate, { ...square('lock'), locked: true }])
    expect(() => booleanPaths([square('a'), object], 'union')).toThrow();
  expect(() =>
    booleanPaths([square('a'), { ...square('b'), kind: 'image' } as unknown as VectorObject], 'union'),
  ).toThrow(/invalid size/);
  expect(() => booleanPaths([square('a'), { ...photo('p'), width: 0 }], 'union')).toThrow(/no area/);
});
it('uses selection order and preserves the base layer, properties, unrelated objects and input', () => {
  const a = square('a');
  const b = { ...square('b', 5), layerId: 'other', drawn: true };
  const p = {
    ...project([a, b, square('unrelated', 30)]),
    layers: [...project().layers, defaultLayer({ id: 'other', mode: 'fill' })],
  };
  const result = booleanObjects(p, ['b', 'a'], 'subtract', 'result');
  expect(result.object).toMatchObject({ layerId: 'other', drawn: true, transform: IDENTITY });
  expect(area(result.object!.paths)).toBeCloseTo(50);
  expect(result.project.objects.find((o) => o.id === 'unrelated')).toBe(p.objects[2]);
  expect(p.objects).toHaveLength(3);
  expect(() => booleanObjects(p, ['a', 'b'], 'union', 'a')).toThrow(/ID/);
  expect(() => booleanObjects(p, ['a', 'missing'], 'union', 'result')).toThrow();
});
it.each(['union', 'subtract', 'intersect', 'exclude'] as const)(
  '%s commits exactly one undo step and supports redo',
  (op) => {
    const before = editor.project;
    editor.select(['b', 'a']);
    booleanSelection(op);
    const after = editor.project;
    expect(after).not.toBe(before);
    expect(editor.selection.size).toBe(1);
    editor.undo();
    expect(editor.project).toEqual(before);
    expect(editor.canUndo).toBe(false);
    editor.redo();
    expect(editor.project).toEqual(after);
  },
);
it('empty results delete operands in one undoable step', () => {
  editor.open(project([square('a'), square('b')]));
  editor.select(['a', 'b']);
  booleanSelection('exclude');
  expect(editor.project?.objects).toEqual([]);
  expect(editor.selection.size).toBe(0);
  editor.undo();
  expect(editor.project?.objects).toHaveLength(2);
  editor.redo();
  expect(editor.project?.objects).toHaveLength(0);
});
it('locked selection rejects the entire operation without a history entry', () => {
  editor.open(project([square('a'), { ...square('b'), locked: true }]));
  editor.select(['a', 'b']);
  const before = editor.project;
  expect(booleanSelectionIssue()).toMatch(/locked/);
  booleanSelection('union');
  expect(editor.project).toBe(before);
  expect(editor.canUndo).toBe(false);
});

it('keeps disconnected intersection regions', () => {
  const compound = square('compound');
  compound.paths.push(
    ...square('island').paths.map((p) => ({
      ...p,
      start: { x: 20, y: 0 },
      segments: p.segments.map((s) => ({ ...s, to: { x: s.to.x + 20, y: s.to.y } })),
    })),
  );
  const result = booleanPaths([compound, square('cover', 0, 0, 40)], 'intersect');
  expect(result).toHaveLength(2);
  expect(area(result)).toBeCloseTo(200);
});
it('does not mutate or record history for unsupported or open selections', () => {
  const open = square('b');
  open.paths[0].closed = false;
  editor.open(project([square('a'), open]));
  editor.select(['a', 'b']);
  const before = editor.project;
  expect(booleanSelectionIssue()).toMatch(/open/);
  booleanSelection('subtract');
  expect(editor.project).toBe(before);
  expect(editor.canUndo).toBe(false);
});

it('XOR of three overlapping objects retains odd-covered areas', () => {
  expect(area(booleanPaths([square('a'), square('b', 5), square('c', 7)], 'exclude'))).toBeCloseTo(100);
});
it('rejects invisible layers and repeated operands atomically', () => {
  const p = project();
  p.layers[0].visible = false;
  expect(() => booleanObjects(p, ['a', 'b'], 'union', 'result')).toThrow(/visible/);
  expect(() => booleanObjects(project(), ['a', 'a'], 'union', 'result')).toThrow(/distinct/);
});

// ---------------------------------------------------------------- images

const ringsArea = (rings: { x: number; y: number }[][]) =>
  Math.abs(rings.reduce((sum, ring) => sum + signedArea(ring), 0));
function photoProject(objects: (VectorObject | ImageObject)[]) {
  const images = objects.filter((o): o is ImageObject => o.kind === 'image');
  return {
    ...project(objects),
    layers: [defaultLayer({ id: 'layer', mode: 'line' }), defaultLayer({ id: 'photos', mode: 'image' })],
    assets: Object.fromEntries(
      images.map((o) => [
        o.assetId,
        { id: o.assetId, mime: 'image/jpeg', name: o.name, data: new Blob([]), widthPx: 40, heightPx: 20 },
      ]),
    ),
  };
}

it('takes images by their frame when a shape comes first, without tracing them', () => {
  // The 10 × 10 square at (0, 0) and the 20 × 10 frame at (5, 0) overlap in 5 × 10.
  expect(area(booleanPaths([square('a'), photo('p', 5)], 'union'))).toBeCloseTo(250);
  expect(area(booleanPaths([square('a'), photo('p', 5)], 'subtract'))).toBeCloseTo(50);
  expect(area(booleanPaths([square('a'), photo('p', 5)], 'intersect'))).toBeCloseTo(50);
  expect(area(booleanPaths([square('a'), photo('p', 5)], 'exclude'))).toBeCloseTo(200);
  const rotated = { ...photo('r'), transform: multiply(rotationAbout(30, 0, 0), [2, 0, 0, 1, 0, 0]) };
  expect(area(booleanPaths([rotated, square('big', -100, -100, 200)], 'intersect'))).toBeCloseTo(400, 1);
  const result = booleanObjects(photoProject([square('a'), photo('p', 5)]), ['a', 'p'], 'union', 'r');
  expect(result.object).toMatchObject({ kind: 'vector', layerId: 'layer' });
  expect(result.project.objects.map((o) => o.id)).toEqual(['r']);
});

it('an image that comes first keeps what is inside the result: Subtract and Intersect only', () => {
  // The 10 × 10 square at (15, 0) covers the right 5 × 10 of the 20 × 10 frame.
  const cut = imageBooleanRegion([photo('p'), square('a', 15, 0, 10)], 'subtract');
  expect(ringsArea(cut.rings)).toBeCloseTo(150);
  expect(cut.whole).toBe(false);
  const clip = imageBooleanRegion([photo('p'), square('a', 15, 0, 10)], 'intersect');
  expect(ringsArea(clip.rings)).toBeCloseTo(50);
  // A shape that covers the image, or misses it, leaves the image whole.
  expect(imageBooleanRegion([photo('p'), square('a', -5, -5, 40)], 'intersect').whole).toBe(true);
  expect(imageBooleanRegion([photo('p'), square('a', 50, 50)], 'subtract').whole).toBe(true);
  expect(imageBooleanRegion([photo('p'), square('a', 50, 50)], 'intersect').rings).toEqual([]);
  for (const op of ['union', 'exclude'] as const)
    expect(() => imageBooleanRegion([photo('p'), square('a')], op)).toThrow(/can't grow an image/);
  expect(() => booleanObjects(photoProject([photo('p'), square('a')]), ['p', 'a'], 'subtract', 'r')).toThrow(
    /stays an image/,
  );
});

it('says why Union and Exclude are unavailable when an image comes first', () => {
  editor.open(photoProject([photo('p'), square('a', 5)]));
  editor.select(['p', 'a']);
  expect(booleanSelectionIssue()).toBeNull();
  expect(booleanSelectionIssue('subtract')).toBeNull();
  expect(booleanSelectionIssue('intersect')).toBeNull();
  expect(booleanSelectionIssue('union')).toMatch(/Select a shape first/);
  expect(booleanSelectionIssue('exclude')).toMatch(/can't grow an image/);
  // With the shape first the image is its frame, so every operation works.
  editor.select(['a', 'p']);
  expect(booleanSelectionIssue('union')).toBeNull();
  const before = editor.project;
  expect(booleanSelection('union')).toBe(true);
  expect(editor.project).not.toBe(before);
});

it('maps bed-space rings into the image, where its pixels are laid out', () => {
  const image = { ...photo('p'), transform: multiply(translation(30, 40), [2, 0, 0, 2, 0, 0]) };
  const [ring] = ringsInImage(image, [
    [
      { x: 30, y: 40 },
      { x: 50, y: 40 },
      { x: 50, y: 60 },
    ],
  ]);
  expect(ring).toEqual([
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
  ]);
});

it('puts what is left of the image in its place, cropped, and uses up the other operands', () => {
  const p = photoProject([square('before', 40), photo('p', 10, 20), square('a'), square('after', 60)]);
  const result: MaskResult = {
    sourceWidth: 40,
    sourceHeight: 20,
    // Columns 10–29 and rows 0–9 of the 40 × 20 px image.
    part: { x: 10, y: 0, width: 20, height: 10, blob: new Blob([]) },
  };
  const { project: next, object } = placeImageBoolean(p, ['p', 'a'], result, 'intersect', {
    object: 'r',
    asset: 'ra',
  });
  expect(next.objects.map((o) => o.id)).toEqual(['before', 'r', 'after']);
  expect(object).toMatchObject({
    kind: 'image',
    layerId: 'photos',
    name: 'p (intersect)',
    width: 10,
    height: 5,
  });
  // Rows 0–9 are the top half: the crop's bottom-left sits 5 mm up and 5 mm in.
  expect(apply(object!.transform, { x: 0, y: 0 })).toEqual({ x: 15, y: 25 });
  expect(Object.keys(next.assets)).toEqual(['ra']);
  expect(next.assets.ra).toMatchObject({ mime: 'image/png', widthPx: 20, heightPx: 10 });
  const empty = placeImageBoolean(p, ['p', 'a'], { ...result, part: null }, 'intersect', {
    object: 'r',
    asset: 'ra',
  });
  expect(empty.object).toBeNull();
  expect(empty.project.objects.map((o) => o.id)).toEqual(['before', 'after']);
  expect(empty.project.assets).toEqual({});
});

it('cuts a shape out of an image in one undo step, sending the worker the region in image space', async () => {
  editor.open(photoProject([photo('p'), square('a', 15, 0, 10)]));
  editor.select(['p', 'a']);
  mask.requests.length = 0;
  mask.result = {
    sourceWidth: 40,
    sourceHeight: 20,
    part: { x: 0, y: 0, width: 40, height: 20, blob: new Blob([]) },
  } satisfies MaskResult;
  const before = editor.project;
  expect(booleanSelection('subtract')).toBe(true);
  await vi.waitFor(() => expect(editor.project).not.toBe(before));
  const request = mask.requests[0] as Omit<MaskRequest, 'type' | 'id'>;
  expect(request).toMatchObject({ assetId: 'p-asset', width: 20, height: 10 });
  expect(ringsArea(request.rings)).toBeCloseTo(150);
  const [result] = editor.project!.objects;
  expect(result).toMatchObject({ kind: 'image', name: 'p (subtract)' });
  expect(editor.selection).toEqual(new Set([result.id]));
  editor.undo();
  expect(editor.project).toEqual(before);
});

it('leaves an image whole without the worker when the shapes do not cut it', () => {
  editor.open(photoProject([photo('p'), square('a', 50, 50)]));
  editor.select(['p', 'a']);
  mask.requests.length = 0;
  expect(booleanSelection('subtract')).toBe(true);
  expect(mask.requests).toEqual([]);
  expect(editor.project!.objects).toEqual([expect.objectContaining({ kind: 'image', assetId: 'p-asset' })]);
});

/** A square holding one more path that runs out and straight back: a line with no area. */
function squareWithSliver(id: string, x = 0, y = 0): VectorObject {
  const object = square(id, x, y);
  object.paths.push({
    start: { x: 2, y: 3 },
    closed: true,
    segments: [
      { type: 'L', to: { x: 2, y: 8 } },
      { type: 'L', to: { x: 2, y: 3 } },
    ],
  });
  return object;
}

it('leaves out paths with no area instead of refusing the object, as traces can hold', () => {
  editor.open(project([squareWithSliver('trace'), square('b', 5)]));
  editor.select(['trace', 'b']);
  expect(booleanSelectionIssue('union')).toBeNull();
  // The sliver adds nothing: the result is the two squares alone.
  expect(area(booleanPaths([squareWithSliver('trace'), square('b', 5)], 'union'))).toBeCloseTo(150);
  expect(area(booleanPaths([squareWithSliver('trace'), square('b', 5)], 'subtract'))).toBeCloseTo(50);
  expect(booleanSelection('union')).toBe(true);
  expect(editor.project!.objects).toHaveLength(1);
});

it('still refuses an object whose every path has no area, or whose coordinates are out of range', () => {
  const sliver = squareWithSliver('sliver');
  sliver.paths.shift();
  expect(() => booleanPaths([square('a'), sliver], 'union')).toThrow(/no enclosed area/);
  const far = square('far');
  far.paths[0].start = { x: 1e13, y: 0 };
  expect(() => booleanPaths([square('a'), far], 'union')).toThrow(/out-of-range/);
});
