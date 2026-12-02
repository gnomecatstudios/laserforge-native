import { afterEach, describe, expect, it } from 'vitest';
import { createProject, defaultLayer, removeObjects, type VectorObject } from 'libopenlaser/project';
import { translation } from 'libopenlaser/geometry';
import { editor } from '$app/state/editor.svelte';
import { pen } from '$app/state/pen.svelte';
import { nodeSelection } from '$app/state/nodes.svelte';
import { nudge } from '$app/edit-actions';
import { canRedo, canUndo, redo, undo } from '$app/undo';

const square = (id: string, x: number): VectorObject => ({
  id,
  name: id,
  kind: 'vector',
  layerId: 'l',
  locked: false,
  visible: true,
  transform: translation(x, 0),
  paths: [
    {
      start: { x: 0, y: 0 },
      closed: true,
      segments: [
        { type: 'L', to: { x: 10, y: 0 } },
        { type: 'L', to: { x: 10, y: 10 } },
        { type: 'L', to: { x: 0, y: 10 } },
      ],
    },
  ],
});

function open() {
  editor.open({
    ...createProject(),
    layers: [defaultLayer({ id: 'l' })],
    objects: [square('a', 0), square('b', 50)],
  });
}
const x = (id: string) => editor.project!.objects.find((o) => o.id === id)!.transform[4];

afterEach(() => {
  pen.cancel();
  nodeSelection.clear();
  editor.close();
});

describe('undo and redo', () => {
  it('keeps nudges of different selections as separate steps', () => {
    open();
    editor.select(['a']);
    nudge(1, 0);
    nudge(1, 0);
    editor.select(['b']);
    nudge(1, 0);
    undo();
    expect(x('a')).toBe(2);
    expect(x('b')).toBe(50);
    undo();
    expect(x('a')).toBe(0);
  });

  it('still merges a run of nudges on one selection into one step', () => {
    open();
    editor.select(['a']);
    nudge(1, 0);
    nudge(1, 0);
    nudge(1, 0);
    undo();
    expect(x('a')).toBe(0);
  });

  it('selects what an undone delete brings back, and redo deselects it', () => {
    open();
    editor.select(['a']);
    editor.commit((p) => removeObjects(p, new Set(['a'])));
    editor.clearSelection();
    undo();
    expect([...editor.selection]).toEqual(['a']);
    redo();
    expect(editor.selection.size).toBe(0);
  });

  it('leaves the selection alone outside Design', () => {
    open();
    editor.select(['a']);
    editor.commit((p) => removeObjects(p, new Set(['a'])));
    editor.select(['b']);
    editor.view = 'bitmap';
    undo();
    expect([...editor.selection]).toEqual(['b']);
  });

  it('takes back the last pen node while a path is drawn, not an earlier change', () => {
    open();
    editor.select(['a']);
    nudge(5, 0);
    editor.tool = 'pen';
    pen.add({ x: 0, y: 0 });
    pen.add({ x: 10, y: 0 });
    expect(canRedo()).toBe(false);
    undo();
    expect(pen.nodes).toHaveLength(1);
    expect(x('a')).toBe(5);
    undo();
    expect(pen.nodes).toHaveLength(0);
    expect(canUndo()).toBe(true);
    undo();
    expect(x('a')).toBe(0);
  });

  it('forgets picked nodes, whose positions the step may have changed', () => {
    open();
    editor.select(['a']);
    editor.tool = 'node';
    nudge(1, 0);
    nodeSelection.pick('a', { path: 0, index: 1 });
    undo();
    expect(nodeSelection.picked).toEqual([]);
  });
});
