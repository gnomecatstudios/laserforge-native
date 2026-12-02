// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createProject, defaultLayer, rectanglePath } from 'libopenlaser/project';
import { translation } from 'libopenlaser/geometry';

const session = vi.hoisted(() => ({ canStop: false, stop: vi.fn() }));
vi.mock('$app/machines/registry', () => ({ connectedSession: () => session }));

const { handleKeydown, LISTED_SHORTCUTS, SHORTCUTS } = await import('$app/shortcuts');
const { editor } = await import('$app/state/editor.svelte');

function key(name: string, init: KeyboardEventInit = {}, target: Element = document.body): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init });
  Object.defineProperty(event, 'target', { value: target });
  return event;
}

function start(): void {
  const p = createProject({ name: 'Menu keys' });
  p.layers.push(defaultLayer({ id: 'cut', mode: 'line' }));
  p.objects.push({
    id: 'box',
    kind: 'vector',
    name: 'box',
    layerId: 'cut',
    visible: true,
    locked: false,
    transform: translation(10, 10),
    paths: [rectanglePath(10, 10)],
  });
  editor.open(p);
  editor.view = 'design';
  editor.tool = 'select';
  editor.select(['box']);
}

/** An open bits-ui dropdown menu (the app Menu), focused as it is once opened. */
function openMenu(): HTMLElement {
  document.body.innerHTML = `
    <button id="trigger" data-state="open"></button>
    <div role="menu" data-state="open" tabindex="-1"><div role="menuitem" id="item">New project</div></div>`;
  return document.getElementById('item')!;
}

beforeEach(() => {
  session.canStop = false;
  session.stop.mockClear();
  document.body.innerHTML = '';
  start();
});

describe('keys typed while a dropdown menu is open', () => {
  it('Delete and Backspace leave the selection behind the menu alone', () => {
    const item = openMenu();
    for (const name of ['Delete', 'Backspace']) {
      const event = key(name, {}, item);
      expect(handleKeydown(event)).toBe(false);
      expect(event.defaultPrevented).toBe(false);
    }
    expect(editor.project!.objects.map((o) => o.id)).toEqual(['box']);
  });

  it('letters go to the menu (type-ahead), not to the tool shortcuts', () => {
    const item = openMenu();
    for (const name of ['e', 'r', 't', 's', 'p']) expect(handleKeydown(key(name, {}, item))).toBe(false);
    expect(editor.tool).toBe('select');
    expect(editor.view).toBe('design');
  });

  it('Escape closes the menu instead of clearing the selection, wherever focus is', () => {
    openMenu();
    for (const target of [document.getElementById('item')!, document.getElementById('trigger')!]) {
      const event = key('Escape', {}, target);
      expect(handleKeydown(event)).toBe(false);
      expect(event.defaultPrevented).toBe(false);
    }
    expect(editor.selection.has('box')).toBe(true);
  });

  it('Escape still stops a running job first', () => {
    openMenu();
    session.canStop = true;
    expect(handleKeydown(key('Escape', {}, document.getElementById('item')!))).toBe(true);
    expect(session.stop).toHaveBeenCalledOnce();
  });

  it('Ctrl shortcuts still work, so the browser never takes them', () => {
    const item = openMenu();
    editor.clearSelection();
    const event = key('a', { ctrlKey: true }, item);
    expect(handleKeydown(event)).toBe(true);
    expect(event.defaultPrevented).toBe(true);
    expect(editor.selection.has('box')).toBe(true);
  });

  it('Delete works again once the menu has closed', () => {
    document.body.innerHTML = '<button id="trigger" data-state="closed"></button>';
    expect(handleKeydown(key('Delete'))).toBe(true);
    expect(editor.project!.objects).toHaveLength(0);
  });
});

describe('tool keys shown in the tool rail', () => {
  it('T picks the Text tool and S the Shapes tool', () => {
    expect(handleKeydown(key('t'))).toBe(true);
    expect(editor.tool).toBe('text');
    expect(handleKeydown(key('s'))).toBe(true);
    expect(editor.tool).toBe('shape');
  });

  it('Shift+T still traces rather than picking the Text tool', () => {
    handleKeydown(key('T', { shiftKey: true }));
    expect(editor.tool).not.toBe('text');
  });

  it('are listed in the shortcut sheet', () => {
    const labels = LISTED_SHORTCUTS.map((s) => s.label);
    expect(labels).toContain('Text tool');
    expect(labels).toContain('Shapes tool');
  });

  it('every single key a tool button advertises has a shortcut behind it', () => {
    const rail = readFileSync(
      resolve(import.meta.dirname, '../../../src/app/workspace/ToolRail.svelte'),
      'utf8',
    );
    const advertised = [
      ...[...rail.matchAll(/\bkey: '([A-Z])'/g)].map((m) => m[1]),
      ...[...rail.matchAll(/formatCombo\('([A-Z])'\)/g)].map((m) => m[1]),
    ];
    expect(advertised).toEqual(expect.arrayContaining(['V', 'N', 'B', 'H', 'R', 'E', 'S', 'T', 'M']));
    for (const letter of advertised) {
      expect(
        SHORTCUTS.some((s) => s.keys.includes(letter)),
        `${letter} has no shortcut`,
      ).toBe(true);
    }
  });

  it('do nothing outside the design view', () => {
    editor.view = 'preview';
    expect(handleKeydown(key('t'))).toBe(false);
    expect(editor.tool).toBe('select');
  });
});
