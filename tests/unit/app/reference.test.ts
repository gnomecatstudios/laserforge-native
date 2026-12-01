// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { compileJob } from 'libopenlaser/cam';
import { createProject, defaultLayer, rectanglePath, REFERENCE_LAYER_NAME } from 'libopenlaser/project';
import type { ImageObject, Project, VectorObject } from 'libopenlaser/project';
import { translation } from 'libopenlaser/geometry';
import { compileInput, profile } from '../../../packages/libopenlaser/test/unit/cam/fixtures';

const session = vi.hoisted(() => ({ canStop: false, stop: vi.fn() }));
vi.mock('$app/machines/registry', () => ({ connectedSession: () => session }));

const { handleKeydown } = await import('$app/shortcuts');
const { editor } = await import('$app/state/editor.svelte');
const { pen } = await import('$app/state/pen.svelte');
const { engraveReference, setReferenceStrength, traceByHand, useAsReference } =
  await import('$app/reference-actions');
const { planFrame } = await import('$app/lib/frame-plan');
const { jobSummary } = await import('$app/lib/job-summary');
const { designPrintSvg } = await import('$app/lib/print-svg');
const { drawOrder } = await import('$app/canvas/scene-render');

function photo(id = 'photo', layerId = 'img'): ImageObject {
  return {
    id,
    kind: 'image',
    name: `${id}.jpg`,
    layerId,
    visible: true,
    locked: false,
    transform: translation(10, 10),
    assetId: 'a',
    width: 40,
    height: 30,
  };
}

function square(id: string, layerId = 'cut'): VectorObject {
  return {
    id,
    kind: 'vector',
    name: id,
    layerId,
    visible: true,
    locked: false,
    transform: translation(100, 100),
    paths: [rectanglePath(10, 10)],
  };
}

function start(): Project {
  const p = createProject({ name: 'Trace' });
  p.layers.push(defaultLayer({ id: 'img', mode: 'image' }), defaultLayer({ id: 'cut', mode: 'line' }));
  p.assets.a = { id: 'a', mime: 'image/png', name: 'photo.png', data: new Blob() };
  p.objects.push(photo(), square('logo'));
  editor.open(p);
  return p;
}

const object = <T>(id: string) => editor.project!.objects.find((o) => o.id === id) as T;

function key(name: string): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
  Object.defineProperty(event, 'target', { value: document.body });
  return event;
}

beforeEach(() => {
  session.canStop = false;
  session.stop.mockClear();
  pen.cancel();
  pen.stopTracing();
  document.body.innerHTML = '';
});

describe('tagging reference images', () => {
  it('moves the image to a Reference layer with output off, in one undo step', () => {
    start();
    expect(useAsReference('photo')).toBe(true);
    const image = object<ImageObject>('photo');
    expect(image.reference).toEqual({ opacity: 0.5 });
    const layer = editor.project!.layers.find((l) => l.id === image.layerId)!;
    expect(layer).toMatchObject({ name: REFERENCE_LAYER_NAME, output: false, mode: 'image' });
    expect(useAsReference('photo')).toBe(false);
    editor.undo();
    expect(object<ImageObject>('photo').reference).toBeUndefined();
    expect(editor.project!.layers.map((l) => l.id)).toEqual(['img', 'cut']);
  });

  it('never tags a locked image, or anything that is not an image', () => {
    const p = start();
    editor.open({ ...p, objects: p.objects.map((o) => ({ ...o, locked: o.id === 'photo' })) });
    expect(useAsReference('photo')).toBe(false);
    expect(useAsReference('logo')).toBe(false);
    expect(editor.canUndo).toBe(false);
  });

  it('puts the image back to engrave and drops the emptied Reference layer', () => {
    start();
    useAsReference('photo');
    expect(engraveReference('photo')).toBe(true);
    const image = object<ImageObject>('photo');
    expect(image.reference).toBeUndefined();
    expect(image.layerId).toBe('img');
    expect(editor.project!.layers.map((l) => l.id)).toEqual(['img', 'cut']);
    expect(engraveReference('photo')).toBe(false);
  });

  it('changes opacity live as one undo step per drag', () => {
    start();
    useAsReference('photo');
    setReferenceStrength('photo', 0.3);
    setReferenceStrength('photo', 0.2);
    editor.sealHistory();
    expect(object<ImageObject>('photo').reference).toEqual({ opacity: 0.2 });
    editor.undo();
    expect(object<ImageObject>('photo').reference).toEqual({ opacity: 0.5 });
  });

  it('keeps new art off the Reference layer, even while it is the active layer', () => {
    start();
    useAsReference('photo');
    editor.select(['photo']);
    const references = object<ImageObject>('photo').layerId;
    expect(editor.activeLayerId).toBe(references);
    expect(editor.layerFor('image').id).toBe('img');
    expect(editor.layerFor('line').id).toBe('cut');
    expect(editor.newImageLayer().output).toBe(true);
  });
});

describe('leaving references out of the job', () => {
  it('burns the traced lines and never the reference', () => {
    start();
    useAsReference('photo');
    const plan = compileJob(compileInput(editor.project!, { assets: new Map() }));
    expect(plan.toolpaths.map((t) => t.layerId)).toEqual(['cut']);
    expect(plan.warnings.filter((w) => w.blocking)).toEqual([]);
    const summary = jobSummary(
      { name: 'job', lines: plan.gcode, moves: { count: 0 } as never, bounds: plan.bounds, stats: null },
      editor.project,
    );
    expect(summary.layers).toBe(1);
  });

  it('explains that a selected reference has nothing to frame', () => {
    start();
    useAsReference('photo');
    const job = {
      bounds: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
      moves: {} as never,
      offset: { x: 0, y: 0 },
      yAxis: null,
    };
    const plan = planFrame(job, profile(), 'box', { project: editor.project!, ids: new Set(['photo']) });
    expect(plan).toEqual({
      error: 'Reference images never burn. Select the art traced from it, or frame the whole job.',
    });
  });

  it('prints only what burns', () => {
    start();
    const before = designPrintSvg(editor.project!, profile(), () => 'data:')!;
    expect(before.svg).toContain('<image');
    useAsReference('photo');
    const after = designPrintSvg(editor.project!, profile(), () => 'data:')!;
    expect(after.svg).not.toContain('<image');
  });

  it('draws references under everything else', () => {
    start();
    useAsReference('photo');
    const p = editor.project!;
    const reordered = [...p.objects].reverse();
    expect(drawOrder(reordered).map((o) => o.id)).toEqual(['photo', 'logo']);
  });
});

describe('tracing by hand', () => {
  it('tags the image, brings out the pen and keeps it out between shapes', () => {
    start();
    editor.select(['photo']);
    traceByHand('photo');
    expect(object<ImageObject>('photo').reference).toBeDefined();
    expect(editor.tool).toBe('pen');
    expect(pen.tracing).toBe('photo');
    expect(editor.selection.size).toBe(0);

    for (const [x, y] of [
      [0, 0],
      [10, 0],
      [10, 10],
    ])
      pen.add({ x, y });
    pen.finish(true);
    const traced = editor.project!.objects.at(-1) as VectorObject;
    expect(traced).toMatchObject({ kind: 'vector', name: 'Traced shape', layerId: 'cut' });
    expect(traced.paths[0].closed).toBe(true);
    expect(editor.tool).toBe('pen');
    expect(editor.selection.size).toBe(0);
  });

  it('opens the nodes of a path drawn without tracing, as before', () => {
    start();
    editor.tool = 'pen';
    pen.add({ x: 0, y: 0 });
    pen.add({ x: 5, y: 5 });
    pen.finish();
    expect(editor.project!.objects.at(-1)).toMatchObject({ name: 'Drawn path' });
    expect(editor.tool).toBe('node');
  });

  it('takes back nodes with Backspace without deleting the selection', () => {
    start();
    editor.tool = 'pen';
    editor.select(['logo']);
    pen.add({ x: 0, y: 0 });
    pen.add({ x: 5, y: 5 });
    expect(handleKeydown(key('Backspace'))).toBe(true);
    expect(pen.nodes).toHaveLength(1);
    expect(editor.project!.objects.some((o) => o.id === 'logo')).toBe(true);
  });

  it('cancels the path with Esc, and stops tracing with Esc again', () => {
    start();
    traceByHand('photo');
    pen.add({ x: 0, y: 0 });
    expect(handleKeydown(key('Escape'))).toBe(true);
    expect(pen.nodes).toHaveLength(0);
    expect(editor.tool).toBe('pen');
    expect(handleKeydown(key('Escape'))).toBe(true);
    expect(editor.tool).toBe('select');
    expect(pen.tracing).toBeNull();
  });

  it('lets Esc stop a running job before anything else', () => {
    start();
    traceByHand('photo');
    pen.add({ x: 0, y: 0 });
    session.canStop = true;
    expect(handleKeydown(key('Escape'))).toBe(true);
    expect(session.stop).toHaveBeenCalledOnce();
    expect(pen.nodes).toHaveLength(1);
  });

  it('stops tracing when the reference is put back to engrave', () => {
    start();
    traceByHand('photo');
    engraveReference('photo');
    expect(pen.tracing).toBeNull();
  });
});
