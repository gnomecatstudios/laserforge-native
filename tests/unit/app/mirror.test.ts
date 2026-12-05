// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createProject, defaultLayer, type SceneObject, type VectorObject } from 'libopenlaser/project';
import { apply, determinant, translation, type Mat2D } from 'libopenlaser/geometry';

const session = vi.hoisted(() => ({ canStop: false, stop: vi.fn() }));
vi.mock('$app/machines/registry', () => ({ connectedSession: () => session }));

const { handleKeydown } = await import('$app/shortcuts');
const { mirrorSelection } = await import('$app/edit-actions');
const { editor } = await import('$app/state/editor.svelte');
const { boundsOf } = await import('$app/lib/selection');

/** A right triangle with its right angle at the bottom left, so every mirror shows. */
function triangle(id: string, x: number, y: number, extra: Partial<VectorObject> = {}): VectorObject {
  return {
    id,
    kind: 'vector',
    name: id,
    layerId: 'cut',
    visible: true,
    locked: false,
    transform: translation(x, y),
    paths: [
      {
        start: { x: 0, y: 0 },
        closed: true,
        segments: [
          { type: 'L', to: { x: 20, y: 0 } },
          { type: 'L', to: { x: 0, y: 10 } },
        ],
      },
    ],
    ...extra,
  };
}

function open(objects: SceneObject[], selected: string[]) {
  const p = createProject({ name: 'Mirror' });
  p.layers.push(defaultLayer({ id: 'cut', mode: 'line' }));
  p.objects.push(...objects);
  editor.open(p);
  editor.view = 'design';
  editor.tool = 'select';
  editor.select(selected);
}

const object = (id: string) => editor.project!.objects.find((o) => o.id === id)!;
/** Where a point of an object's own space lands on the bed now. */
const at = (id: string, x: number, y: number) => apply(object(id).transform, { x, y });
const close = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  expect(a.x).toBeCloseTo(b.x, 9);
  expect(a.y).toBeCloseTo(b.y, 9);
};
const sameMatrix = (a: Mat2D, b: Mat2D) => a.forEach((n, i) => expect(n).toBeCloseTo(b[i], 9));

function key(name: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init });
  Object.defineProperty(event, 'target', { value: document.body });
  return event;
}

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('mirroring the selection', () => {
  it('mirrors horizontally in place: left and right swap, the bounds stay put', () => {
    open([triangle('t', 100, 50)], ['t']);
    const before = boundsOf([object('t')])!;
    mirrorSelection('horizontal');
    expect(boundsOf([object('t')])).toEqual(before);
    // The right angle moves from the bottom left to the bottom right; the tip stays at the top.
    close(at('t', 0, 0), { x: 120, y: 50 });
    close(at('t', 20, 0), { x: 100, y: 50 });
    close(at('t', 0, 10), { x: 120, y: 60 });
    expect(determinant(object('t').transform)).toBeLessThan(0);
  });

  it('mirrors vertically in place: top and bottom swap', () => {
    open([triangle('t', 100, 50)], ['t']);
    mirrorSelection('vertical');
    close(at('t', 0, 0), { x: 100, y: 60 });
    close(at('t', 0, 10), { x: 100, y: 50 });
    close(at('t', 20, 0), { x: 120, y: 60 });
  });

  it('mirrors several objects about their shared centre, as one undo step', () => {
    open([triangle('a', 0, 0), triangle('b', 80, 0)], ['a', 'b']);
    const before = editor.project;
    mirrorSelection('horizontal');
    // Together they span x 0..100: each one swaps sides as well as turning around.
    close(at('a', 0, 0), { x: 100, y: 0 });
    close(at('b', 0, 0), { x: 20, y: 0 });
    editor.undo();
    expect(editor.project).toBe(before);
  });

  it('mirroring twice gives back the original placement', () => {
    open([triangle('t', 33, 7)], ['t']);
    const original = object('t').transform;
    mirrorSelection('vertical');
    mirrorSelection('vertical');
    sameMatrix(object('t').transform, original);
    mirrorSelection('horizontal');
    mirrorSelection('horizontal');
    sameMatrix(object('t').transform, original);
  });

  it('leaves locked objects where they are, and does nothing when all are locked', () => {
    open([triangle('free', 0, 0), triangle('held', 200, 0, { locked: true })], ['free', 'held']);
    const held = object('held').transform;
    mirrorSelection('horizontal');
    // The free one turns around within its own bounds: the locked one does not widen the mirror.
    close(at('free', 0, 0), { x: 20, y: 0 });
    expect(object('held').transform).toBe(held);

    open([triangle('held', 0, 0, { locked: true })], ['held']);
    const project = editor.project;
    mirrorSelection('vertical');
    expect(editor.project).toBe(project);
    expect(editor.canUndo).toBe(false);
  });

  it('mirrors images, which then engrave mirrored', () => {
    const photo: SceneObject = {
      id: 'photo',
      kind: 'image',
      name: 'photo.png',
      layerId: 'cut',
      visible: true,
      locked: false,
      transform: translation(10, 10),
      assetId: 'asset',
      width: 40,
      height: 20,
    };
    open([photo], ['photo']);
    mirrorSelection('horizontal');
    close(at('photo', 0, 0), { x: 50, y: 10 });
    expect(determinant(object('photo').transform)).toBeLessThan(0);
  });
});

describe('mirror shortcuts', () => {
  it('Shift+H mirrors horizontally and Shift+V vertically; plain H and V still pick tools', () => {
    open([triangle('t', 100, 50)], ['t']);
    expect(handleKeydown(key('H', { shiftKey: true }))).toBe(true);
    close(at('t', 0, 0), { x: 120, y: 50 });
    expect(handleKeydown(key('V', { shiftKey: true }))).toBe(true);
    close(at('t', 0, 0), { x: 120, y: 60 });

    const mirrored = object('t').transform;
    expect(handleKeydown(key('h'))).toBe(true);
    expect(editor.tool).toBe('pan');
    expect(handleKeydown(key('v'))).toBe(true);
    expect(editor.tool).toBe('select');
    expect(object('t').transform).toBe(mirrored);
  });

  it('does nothing without a selection', () => {
    open([triangle('t', 100, 50)], []);
    expect(handleKeydown(key('H', { shiftKey: true }))).toBe(false);
  });
});
