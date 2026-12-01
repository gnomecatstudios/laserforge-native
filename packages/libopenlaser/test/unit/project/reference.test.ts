import { describe, expect, it } from 'vitest';
import { compileJob, jobBounds } from 'libopenlaser/cam';
import type { RasterSource } from 'libopenlaser/cam/types';
import { translation } from 'libopenlaser/geometry/mat2d';
import {
  burnsInJob,
  DEFAULT_REFERENCE_OPACITY,
  isReference,
  MIN_REFERENCE_OPACITY,
  referenceLayer,
  REFERENCE_LAYER_NAME,
  setReferenceOpacity,
  tagReferences,
  untagReferences,
} from 'libopenlaser/project/reference';
import { deserializeProject, serializeProject } from 'libopenlaser/project/serialize';
import { createProject } from 'libopenlaser/project/factory';
import type { ImageObject, Layer, Project } from 'libopenlaser/project/types';
import { compileInput, imageObject, layer, project, rectPath, vectorObject } from '../cam/fixtures';

/** A solid black 4×4 photo: every pixel burns. */
function blackPhoto(): RasterSource {
  const data = new Uint8ClampedArray(4 * 4 * 4);
  for (let i = 0; i < 16; i++) data.set([0, 0, 0, 255], i * 4);
  return { width: 4, height: 4, data };
}

const refLayer = (partial: Partial<Layer> = {}): Layer =>
  layer({ id: 'ref', name: REFERENCE_LAYER_NAME, mode: 'image', output: false, ...partial });

function photoProject(reference?: ImageObject['reference']): Project {
  const photo = { ...imageObject('photo', 'img', 'a', 20, 20, translation(10, 10)), reference };
  return project(
    [layer({ id: 'img', mode: 'image' }), layer({ id: 'cut' })],
    [photo, vectorObject('outline', 'cut', [rectPath(50, 50, 10, 10)])],
  );
}

const image = (p: Project, id: string) => p.objects.find((o) => o.id === id) as ImageObject;

describe('reference images', () => {
  it('are images with the reference field set, and never burn', () => {
    const p = photoProject({ opacity: 0.4 });
    expect(isReference(image(p, 'photo'))).toBe(true);
    expect(burnsInJob(image(p, 'photo'))).toBe(false);
    expect(isReference(image(photoProject(), 'photo'))).toBe(false);
    expect(burnsInJob(p.objects[1])).toBe(true);
    expect(burnsInJob({ ...p.objects[1], visible: false })).toBe(false);
  });

  it('are left out of the compiled job and its bounds, even on an output image layer', () => {
    const assets = new Map([['a', blackPhoto()]]);
    const burning = compileJob(compileInput(photoProject(), { assets }));
    expect(burning.toolpaths.map((t) => t.layerId)).toEqual(['img', 'cut']);

    const traced = compileJob(compileInput(photoProject({ opacity: 0.5 }), { assets }));
    expect(traced.toolpaths.map((t) => t.layerId)).toEqual(['cut']);
    expect(traced.warnings.filter((w) => w.blocking)).toEqual([]);
    expect(jobBounds(photoProject({ opacity: 0.5 }))).toEqual({ minX: 50, minY: 50, maxX: 60, maxY: 60 });
  });

  it('alone make an empty job', () => {
    const p = photoProject({ opacity: 0.5 });
    const only = { ...p, objects: p.objects.filter((o) => o.id === 'photo') };
    const plan = compileJob(compileInput(only, { assets: new Map([['a', blackPhoto()]]) }));
    expect(plan.gcode).toEqual([]);
    expect(plan.warnings.map((w) => w.code)).toEqual(['empty-job']);
  });

  it('tag onto a new reference layer with output off, at the default opacity', () => {
    const p = photoProject();
    const tagged = tagReferences(p, new Set(['photo', 'outline']), refLayer({ output: true }));
    const photo = image(tagged, 'photo');
    expect(photo.reference).toEqual({ opacity: DEFAULT_REFERENCE_OPACITY });
    expect(photo.layerId).toBe('ref');
    // Vectors are not images: they are left alone.
    expect(tagged.objects[1]).toBe(p.objects[1]);
    const added = tagged.layers.at(-1)!;
    expect(added).toMatchObject({ id: 'ref', output: false, mode: 'image' });
    expect(referenceLayer(tagged)?.id).toBe('ref');
  });

  it('tag onto an existing reference layer without adding another', () => {
    const p = { ...photoProject(), layers: [...photoProject().layers, refLayer()] };
    const tagged = tagReferences(p, new Set(['photo']), refLayer(), 3);
    expect(tagged.layers).toHaveLength(3);
    expect(image(tagged, 'photo').reference).toEqual({ opacity: 1 });
  });

  it('leave the project unchanged when there is nothing to tag or untag', () => {
    const p = photoProject({ opacity: 0.3 });
    expect(tagReferences(p, new Set(['photo']), refLayer())).toBe(p);
    expect(tagReferences(p, new Set(['missing']), refLayer())).toBe(p);
    const plain = photoProject();
    expect(untagReferences(plain, new Set(['photo']), layer({ id: 'img', mode: 'image' }))).toBe(plain);
  });

  it('untag back onto an image layer that burns', () => {
    const p = { ...photoProject({ opacity: 0.3 }), layers: [...photoProject().layers, refLayer()] };
    const moved = { ...p, objects: p.objects.map((o) => (o.id === 'photo' ? { ...o, layerId: 'ref' } : o)) };
    const target = layer({ id: 'new', mode: 'image' });
    const back = untagReferences(moved, new Set(['photo']), target);
    const photo = image(back, 'photo');
    expect('reference' in photo).toBe(false);
    expect(photo.layerId).toBe('new');
    expect(back.layers.map((l) => l.id)).toEqual(['img', 'cut', 'ref', 'new']);
  });

  it('clamp their opacity, and only change references', () => {
    const p = photoProject({ opacity: 0.5 });
    expect(image(setReferenceOpacity(p, 'photo', 0.8), 'photo').reference).toEqual({ opacity: 0.8 });
    expect(image(setReferenceOpacity(p, 'photo', 0), 'photo').reference).toEqual({
      opacity: MIN_REFERENCE_OPACITY,
    });
    expect(image(setReferenceOpacity(p, 'photo', 7), 'photo').reference).toEqual({ opacity: 1 });
    expect(image(setReferenceOpacity(p, 'photo', Number.NaN), 'photo').reference).toEqual({
      opacity: DEFAULT_REFERENCE_OPACITY,
    });
    expect(setReferenceOpacity(p, 'photo', 0.5)).toBe(p);
    const plain = photoProject();
    expect(setReferenceOpacity(plain, 'photo', 0.8)).toBe(plain);
  });

  it('find the reference layer by its references, then by name', () => {
    const p = photoProject();
    expect(referenceLayer(p)).toBeNull();
    const named = { ...p, layers: [...p.layers, refLayer({ id: 'named' })] };
    expect(referenceLayer(named)?.id).toBe('named');
    // An output layer is never the reference layer, whatever its name.
    expect(referenceLayer({ ...p, layers: [...p.layers, refLayer({ output: true })] })).toBeNull();
    const holding = {
      ...named,
      layers: [...named.layers, refLayer({ id: 'holding', name: 'Guides' })],
      objects: named.objects.map((o) =>
        o.id === 'photo' ? { ...o, layerId: 'holding', reference: { opacity: 0.5 } } : o,
      ),
    };
    expect(referenceLayer(holding)?.id).toBe('holding');
  });

  it('keep the tag and opacity through a project file', async () => {
    const p = createProject({ name: 'Trace', now: '2026-01-01T00:00:00.000Z', id: () => 'p1' });
    p.layers.push(refLayer());
    p.assets.a = {
      id: 'a',
      mime: 'image/png',
      name: 'photo.png',
      data: new Blob([new Uint8Array([1, 2, 3])]),
    };
    p.objects.push({ ...imageObject('photo', 'ref', 'a', 20, 10), reference: { opacity: 0.35 } });
    const back = await deserializeProject(await serializeProject(p));
    expect(image(back, 'photo').reference).toEqual({ opacity: 0.35 });
    expect(back.layers.find((l) => l.id === 'ref')?.output).toBe(false);
  });
});
