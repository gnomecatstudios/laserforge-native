// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createProject, defaultLayer, rectanglePath, type VectorObject } from 'libopenlaser/project';
import { burnedPaths, translation } from 'libopenlaser/geometry';

const session = vi.hoisted(() => ({ canStop: false, stop: vi.fn() }));
vi.mock('$app/machines/registry', () => ({ connectedSession: () => session }));

const { handleKeydown } = await import('$app/shortcuts');
const { editor } = await import('$app/state/editor.svelte');
const { nodeSelection, skipInversion } = await import('$app/state/nodes.svelte');
const { toasts } = await import('$lib/ui/toasts.svelte');

/** Shift+D on the canvas, as the keyboard sends it. */
function invertKey(): boolean {
  const event = new KeyboardEvent('keydown', { key: 'D', shiftKey: true, bubbles: true, cancelable: true });
  Object.defineProperty(event, 'target', { value: document.body });
  return handleKeydown(event);
}

const vector = (id: string, layerId: string, extra: Partial<VectorObject> = {}): VectorObject => ({
  id,
  kind: 'vector',
  name: id,
  layerId,
  visible: true,
  locked: false,
  transform: translation(10, 10),
  paths: [rectanglePath(10, 10)],
  ...extra,
});

const object = (id: string) => editor.project!.objects.find((o) => o.id === id) as VectorObject;
const marks = (id: string) => object(id).paths.flatMap((p) => p.segments.map((s) => !!s.skip));
const messages = () => toasts.items.map((t) => t.message);

beforeEach(() => {
  toasts.items = [];
  nodeSelection.clear();
  const p = createProject({ name: 'Invert skip' });
  p.layers.push(defaultLayer({ id: 'cut', mode: 'line' }), defaultLayer({ id: 'fill', mode: 'fill' }));
  p.objects.push(
    vector('box', 'cut'),
    vector('star', 'cut', { shape: { kind: 'star', params: { points: 5 }, width: 10, height: 10 } }),
    vector('pinned', 'cut', { locked: true }),
    vector('patch', 'fill'),
  );
  editor.open(p);
  editor.view = 'design';
  editor.tool = 'select';
});

describe('Invert Skip on whole shapes', () => {
  it('skips every line of a plain shape, so nothing of it burns, in one undo step', () => {
    editor.select(['box']);
    expect(skipInversion()).toMatchObject({ issue: null, scope: 'shapes' });
    expect(invertKey()).toBe(true);
    expect(marks('box')).toEqual([true, true, true, true]);
    expect(burnedPaths(object('box').paths)).toEqual([]);
    // The design keeps every line and the shape stays selected.
    expect(object('box').paths[0].segments.map((s) => s.to)).toEqual(
      rectanglePath(10, 10).segments.map((s) => s.to),
    );
    expect(editor.selection.has('box')).toBe(true);
    editor.undo();
    expect(marks('box')).toEqual([false, false, false, false]);
    editor.redo();
    expect(marks('box')).toEqual([true, true, true, true]);
  });

  it('turns back with Shift+D again', () => {
    editor.select(['box']);
    invertKey();
    invertKey();
    expect(marks('box')).toEqual([false, false, false, false]);
    expect(burnedPaths(object('box').paths)).toEqual(object('box').paths);
  });

  it('works on every selected shape at once, leaves locked ones, and makes shapes plain paths', () => {
    editor.select(['box', 'star', 'pinned']);
    invertKey();
    expect(marks('box').every(Boolean)).toBe(true);
    expect(marks('star').every(Boolean)).toBe(true);
    expect(object('star').shape).toBeUndefined();
    expect(marks('pinned').some(Boolean)).toBe(false);
    // One step undoes both.
    editor.undo();
    expect(marks('box').some(Boolean)).toBe(false);
    expect(marks('star').some(Boolean)).toBe(false);
  });

  it('says why when nothing can be inverted', () => {
    editor.select(['pinned']);
    invertKey();
    expect(messages()).toContain('Locked shapes cannot be changed. Unlock them first.');
    expect(marks('pinned').some(Boolean)).toBe(false);
  });

  it('reminds that a fill layer still fills the shape', () => {
    editor.select(['patch']);
    invertKey();
    expect(marks('patch').every(Boolean)).toBe(true);
    expect(messages()).toContain(
      'Fill layers still fill the whole shape: skipped lines leave Cut and Score layers only.',
    );
  });
});

describe('Invert Skip with nodes picked', () => {
  beforeEach(() => {
    editor.select(['box']);
    editor.tool = 'node';
  });

  it('inverts only the lines between the picked nodes, which stay picked', () => {
    // The box's corners: start (0,0) is index -1, then (10,0), (10,10), (0,10).
    nodeSelection.pick('box', { path: 0, index: -1 });
    nodeSelection.pick('box', { path: 0, index: 0 }, 'add');
    nodeSelection.pick('box', { path: 0, index: 1 }, 'add');
    expect(skipInversion()).toMatchObject({ issue: null, scope: 'nodes' });
    invertKey();
    expect(marks('box')).toEqual([true, true, false, false]);
    expect(nodeSelection.picked).toHaveLength(3);
    // Picking a stretch with a skipped and a burned line flips each one.
    nodeSelection.pick('box', { path: 0, index: 0 });
    nodeSelection.pick('box', { path: 0, index: 2 }, 'add');
    invertKey();
    expect(marks('box')).toEqual([true, false, true, false]);
  });

  it('needs a second node, and inverts the whole shape once the picks are dropped', () => {
    nodeSelection.pick('box', { path: 0, index: 0 });
    invertKey();
    expect(messages()[0]).toMatch(/^Pick two nodes to invert the line between them/);
    expect(marks('box').some(Boolean)).toBe(false);
    nodeSelection.clear();
    expect(skipInversion()).toMatchObject({ issue: null, scope: 'shapes' });
    invertKey();
    expect(marks('box').every(Boolean)).toBe(true);
  });
});
