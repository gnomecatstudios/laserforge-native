import { expect, it } from 'vitest';
import { apply, flattenPaths, signedArea, translation, rotationAbout, multiply } from 'libopenlaser/geometry';
import {
  booleanObjects,
  deserializeProject,
  dropStaleParts,
  partsOnBed,
  releaseParts,
  removeParts,
  serializeProject,
  setPartTransforms,
  setPartsOperation,
  type BooleanOperation,
  type Project,
  type VectorObject,
} from 'libopenlaser/project';
import { layer, project, rectPath, vectorObject } from '../cam/fixtures';

const area = (object: VectorObject) =>
  flattenPaths(object.paths, object.transform).reduce((sum, p) => sum + signedArea(p.points), 0);

/** Two 10 mm squares overlapping by 5 mm in x, combined with `operation`. */
function combined(operation: BooleanOperation): { project: Project; result: VectorObject } {
  const source = project(
    [layer({ id: 'l' })],
    [vectorObject('a', 'l', [rectPath(0, 0, 10, 10)]), vectorObject('b', 'l', [rectPath(5, 0, 10, 10)])],
  );
  const { project: next, object } = booleanObjects(source, ['a', 'b'], operation, 'r');
  return { project: next, result: object! };
}

const resultOf = (p: Project) => p.objects.find((o) => o.id === 'r') as VectorObject;

it.each(['union', 'subtract', 'intersect', 'exclude'] as const)('%s keeps its operands as parts', (op) => {
  const { result } = combined(op);
  expect(result.boolean?.operation).toBe(op);
  expect(result.boolean?.parts.map((p) => p.id)).toEqual(['a', 'b']);
});

it('moving a part of an intersection recalculates it without redoing the operation', () => {
  const { project: p, result } = combined('intersect');
  expect(area(result)).toBeCloseTo(50, 3);
  const b = partsOnBed(result)[1];
  const moved = setPartTransforms(p, 'r', new Map([['b', multiply(translation(-3, 0), b.transform)]]));
  expect(area(resultOf(moved))).toBeCloseTo(80, 3);
  expect(resultOf(moved).boolean?.parts).toHaveLength(2);
});

it('turning the cutter of a subtraction changes the cut', () => {
  const { project: p, result } = combined('subtract');
  expect(area(result)).toBeCloseTo(50, 3);
  const b = partsOnBed(result)[1];
  const turned = setPartTransforms(
    p,
    'r',
    new Map([['b', multiply(rotationAbout(Math.PI / 4, 10, 5), b.transform)]]),
  );
  const left = area(resultOf(turned));
  expect(left).toBeGreaterThan(50);
  expect(left).toBeLessThan(100);
});

it('parts follow the whole result when it moves, and stay editable there', () => {
  const { project: p } = combined('intersect');
  const shifted = {
    ...p,
    objects: p.objects.map((o) => (o.id === 'r' ? { ...o, transform: translation(100, 0) } : o)),
  };
  const result = resultOf(shifted);
  expect(partsOnBed(result)[0].transform[4]).toBeCloseTo(100);
  const b = partsOnBed(result)[1];
  const next = resultOf(
    setPartTransforms(shifted, 'r', new Map([['b', multiply(translation(-3, 0), b.transform)]])),
  );
  expect(area(next)).toBeCloseTo(80, 3);
  // Geometry is in the result's frame: on the bed it sits 100 mm over.
  const xs = flattenPaths(next.paths, next.transform).flatMap((r) => r.points.map((q) => q.x));
  expect(Math.min(...xs)).toBeCloseTo(102, 3);
  expect(apply(next.transform, { x: 0, y: 0 }).x).toBe(100);
});

it('switches operation in place', () => {
  const { project: p } = combined('intersect');
  expect(area(resultOf(setPartsOperation(p, 'r', 'union')))).toBeCloseTo(150, 3);
  expect(area(resultOf(setPartsOperation(p, 'r', 'subtract')))).toBeCloseTo(50, 3);
});

it('an empty result keeps its parts so they can be moved back', () => {
  const { project: p, result } = combined('intersect');
  const b = partsOnBed(result)[1];
  const apart = setPartTransforms(p, 'r', new Map([['b', multiply(translation(50, 0), b.transform)]]));
  expect(resultOf(apart).paths).toHaveLength(0);
  expect(resultOf(apart).boolean?.parts).toHaveLength(2);
});

it('release puts the parts back as shapes', () => {
  const { project: p } = combined('subtract');
  const { project: released, ids } = releaseParts(p, 'r', () => 'x');
  expect(ids).toEqual(['a', 'b']);
  expect(released.objects.map((o) => o.id)).toEqual(['a', 'b']);
});

it('a Boolean keeps at least two parts', () => {
  const { project: p } = combined('intersect');
  expect(() => removeParts(p, 'r', new Set(['b']))).toThrow(/two parts/);
});

it('editing the outline some other way drops the parts', () => {
  const { project: p } = combined('intersect');
  const edited = {
    ...p,
    objects: p.objects.map((o) => (o.kind === 'vector' ? { ...o, paths: [rectPath(0, 0, 1, 1)] } : o)),
  };
  expect(resultOf(dropStaleParts(p, edited)).boolean).toBeUndefined();
  // Moving it keeps them.
  const moved = { ...p, objects: p.objects.map((o) => ({ ...o, transform: translation(1, 1) })) };
  expect(resultOf(dropStaleParts(p, moved)).boolean).toBeDefined();
});

it('parts survive saving and opening', async () => {
  const { project: p } = combined('intersect');
  const restored = await deserializeProject(await serializeProject(p));
  expect(resultOf(restored).boolean?.parts).toHaveLength(2);
});
