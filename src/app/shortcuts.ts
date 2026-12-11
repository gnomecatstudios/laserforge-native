/**
 * Keyboard shortcuts (SPEC §9.6). Browser defaults for these combos (new window, save page, print,
 * open file, zoom) are captured and remapped to app commands. Shortcuts stay out of text fields,
 * except Esc during a job: Stop must be instant wherever focus is.
 */
import { groupSelection, ungroupSelection } from './group-actions';
import { isTypingTarget, matches, ownsArrowKeys } from './lib/keys';
import { editor } from './state/editor.svelte';
import { pen } from './state/pen.svelte';
import { invertSkip, joinPickedNodes, nodeSelection, toggleSkipPickedSegments } from './state/nodes.svelte';
import { canvas } from './state/canvas.svelte';
import { preferences } from './state/preferences.svelte';
import { connectedSession } from './machines/registry';
import { route } from './state/route.svelte';
import { currentBed } from './state/work-area';
import { ui } from './state/ui.svelte';
import { redoPicks, undoPicks } from './workspace/separation.svelte';
import { booleanSelection, booleanSelectionIssue } from './unite';
import { leaveParts } from './parts-actions';
import * as actions from './actions';
import { checkForUpdates } from './updates/updates.svelte';

export interface Shortcut {
  keys: string[];
  label: string;
  group: 'File' | 'Edit' | 'View' | 'Tools' | 'Machine' | 'Help';
  run: () => void;
  /** Fires even while typing in a field. */
  global?: boolean;
  /** Skip (let the browser handle it) when false. */
  when?: () => boolean;
}

const hasProject = () => editor.project !== null;
const designing = () => editor.project !== null && editor.view === 'design';
const hasSelection = () => designing() && editor.selection.size > 0;
const nudgeStep = 1;

/** The one selected text object's id, when exactly one text is selected. */
/** The one selected image, which Enter opens in Bitmap mode. */
function selectedImage(): string | null {
  if (editor.selection.size !== 1) return null;
  const [id] = editor.selection;
  return editor.project?.objects.find((o) => o.id === id && o.kind === 'image')?.id ?? null;
}

function selectedText(): string | null {
  if (editor.selection.size !== 1) return null;
  const [id] = editor.selection;
  return (
    editor.project?.objects.find((o) => o.id === id && o.kind === 'text' && !o.locked && !o.pathLayout)?.id ??
    null
  );
}

function bed() {
  return currentBed();
}

/**
 * Ctrl+Alt+U. Browsers keep Ctrl+Tab for switching tabs, so the old Ctrl+Tab+U chord left the
 * app before U arrived. Ctrl+U alone also works.
 */
export const UPDATE_KEYS = 'Mod+Alt+U';

/** Mirror the selection. Plain H and V pick the Pan and Select tools. */
export const MIRROR_KEYS = { horizontal: 'Shift+H', vertical: 'Shift+V' } as const;

/** Nodes tool: join the two picked nodes with a line, or merge them when they meet. */
export const JOIN_NODES_KEYS = 'J';

/** Nodes tool: the laser skips the line between the picked nodes, or burns it again. */
export const SKIP_SEGMENT_KEYS = 'D';

/**
 * Invert what the laser skips: every line of the selected shapes, or in the Nodes tool the lines
 * between the picked nodes. Burned lines are skipped and skipped lines burn.
 */
export const INVERT_SKIP_KEYS = 'Shift+D';

/** Import a drawing: like Import image (Ctrl+I), keeping only the pen or marker ink. */
export const DRAWING_KEYS = 'Mod+Alt+I';

/** Snap to grid on or off. */
export const SNAP_KEYS = 'G';

export const BOOLEAN_COMMANDS = [
  { operation: 'union', label: 'Union', keys: 'Mod+Shift+U' },
  { operation: 'subtract', label: 'Subtract', keys: 'Mod+Shift+D' },
  { operation: 'intersect', label: 'Intersect', keys: 'Mod+Shift+I' },
  { operation: 'exclude', label: 'Exclude (XOR)', keys: 'Mod+Shift+X' },
] as const;

export const SHORTCUTS: Shortcut[] = [
  {
    keys: ['Mod+G'],
    label: 'Group Selection',
    group: 'Edit',
    when: () => designing() && editor.selectedUnits.length > 1,
    run: groupSelection,
  },
  {
    keys: ['Mod+Shift+G'],
    label: 'Ungroup',
    group: 'Edit',
    when: () => designing() && !!editor.selectedGroup,
    run: ungroupSelection,
  },
  ...BOOLEAN_COMMANDS.map((command): Shortcut => ({
    keys: [command.keys],
    label: command.label,
    group: 'Edit',
    when: () => designing() && booleanSelectionIssue(command.operation) === null,
    run: () => booleanSelection(command.operation),
  })),
  {
    keys: ['Enter'],
    label: 'Finish drawn path',
    group: 'Tools',
    when: () => designing() && editor.tool === 'pen',
    run: () => pen.finish(),
  },
  {
    keys: ['Backspace', 'Delete'],
    label: 'Remove the last drawn node',
    group: 'Tools',
    // Ahead of Delete selection: while a path is being drawn, these only take back nodes.
    when: () => designing() && editor.tool === 'pen' && pen.nodes.length > 0,
    run: () => pen.removeLast(),
  },
  { keys: ['N'], label: 'Nodes tool', group: 'Tools', when: designing, run: () => (editor.tool = 'node') },
  { keys: ['B'], label: 'Draw path', group: 'Tools', when: designing, run: () => (editor.tool = 'pen') },
  {
    keys: ['Escape'],
    label: 'Stop the job',
    group: 'Machine',
    global: true,
    when: () => connectedSession()?.canStop ?? false,
    run: () => void connectedSession()?.stop(),
  },

  { keys: ['Mod+N'], label: 'New project', group: 'File', run: () => actions.newProject() },
  { keys: ['Mod+O'], label: 'Open project or G-code', group: 'File', run: () => void actions.openFile() },
  {
    keys: ['Mod+S'],
    label: 'Save project',
    group: 'File',
    when: hasProject,
    run: () => void actions.saveProject(),
  },
  {
    keys: ['Mod+Shift+S'],
    label: 'Save as',
    group: 'File',
    when: hasProject,
    run: () => void actions.saveProjectAs(),
  },
  { keys: ['Mod+I'], label: 'Import image or SVG', group: 'File', run: () => void actions.importArt() },
  {
    keys: [DRAWING_KEYS],
    label: 'Import a drawing in ink only mode',
    group: 'File',
    run: () => void actions.importDrawing(),
  },
  {
    keys: ['Mod+E'],
    label: 'Export job (G-code or .rd)',
    group: 'File',
    when: () => editor.hasDocument,
    run: () => void actions.exportJob(),
  },
  {
    keys: ['Mod+P'],
    label: 'Print template',
    group: 'File',
    when: hasProject,
    run: () => actions.printDesign(),
  },
  {
    keys: ['Shift+T'],
    label: 'Trace image',
    group: 'Edit',
    when: designing,
    run: () => actions.traceSelectedImage(),
  },

  {
    keys: ['Mod+Z'],
    label: 'Undo',
    group: 'Edit',
    when: hasProject,
    run: () => undoPicks() || editor.undo(),
  },
  {
    keys: ['Mod+Shift+Z', 'Mod+Y'],
    label: 'Redo',
    group: 'Edit',
    when: hasProject,
    run: () => redoPicks() || editor.redo(),
  },
  { keys: ['Mod+C'], label: 'Copy', group: 'Edit', when: hasSelection, run: () => actions.copySelection() },
  { keys: ['Mod+X'], label: 'Cut', group: 'Edit', when: hasSelection, run: () => actions.cutSelection() },
  { keys: ['Mod+V'], label: 'Paste', group: 'Edit', when: designing, run: () => actions.paste() },
  {
    keys: ['Enter'],
    label: 'Edit selected text',
    group: 'Edit',
    when: () => designing() && selectedText() !== null,
    run: () => canvas.editText(selectedText()!),
  },
  {
    keys: ['Enter'],
    label: 'Edit selected image in Bitmap mode',
    group: 'Edit',
    when: () => designing() && selectedImage() !== null,
    run: () => editor.editImage(selectedImage()!),
  },
  {
    keys: ['Mod+D'],
    label: 'Duplicate',
    group: 'Edit',
    when: hasSelection,
    run: () => actions.duplicateSelection(),
  },
  {
    keys: [MIRROR_KEYS.horizontal],
    label: 'Mirror horizontally',
    group: 'Edit',
    when: hasSelection,
    run: () => actions.mirrorSelection('horizontal'),
  },
  {
    keys: [MIRROR_KEYS.vertical],
    label: 'Mirror vertically',
    group: 'Edit',
    when: hasSelection,
    run: () => actions.mirrorSelection('vertical'),
  },
  { keys: ['Mod+A'], label: 'Select all', group: 'Edit', when: designing, run: () => editor.selectAll() },
  {
    keys: [JOIN_NODES_KEYS],
    label: 'Join two picked nodes (node tool)',
    group: 'Edit',
    when: () => hasSelection() && editor.tool === 'node',
    run: joinPickedNodes,
  },
  {
    keys: [SKIP_SEGMENT_KEYS],
    label: 'Laser skips the line between picked nodes, or burns it again (node tool)',
    group: 'Edit',
    when: () => hasSelection() && editor.tool === 'node',
    run: toggleSkipPickedSegments,
  },
  {
    keys: [INVERT_SKIP_KEYS],
    label: 'Invert what the laser skips: whole shapes, or the line between picked nodes',
    group: 'Edit',
    when: hasSelection,
    run: invertSkip,
  },
  {
    keys: ['Delete', 'Backspace'],
    label: 'Delete node (node tool)',
    group: 'Edit',
    // In the node tool Delete only removes nodes, never the whole object.
    when: () => hasSelection() && editor.tool === 'node',
    run: () => nodeSelection.removeSelected(),
  },
  {
    keys: ['Delete', 'Backspace'],
    label: 'Delete selection',
    group: 'Edit',
    when: hasSelection,
    run: () => actions.deleteSelection(),
  },
  {
    keys: ['ArrowLeft'],
    label: 'Nudge 1 mm (Shift: 10 mm)',
    group: 'Edit',
    when: hasSelection,
    run: () => actions.nudge(-nudgeStep, 0),
  },
  {
    keys: ['ArrowRight'],
    label: 'Nudge right',
    group: 'Edit',
    when: hasSelection,
    run: () => actions.nudge(nudgeStep, 0),
  },
  {
    keys: ['ArrowUp'],
    label: 'Nudge up',
    group: 'Edit',
    when: hasSelection,
    run: () => actions.nudge(0, nudgeStep),
  },
  {
    keys: ['ArrowDown'],
    label: 'Nudge down',
    group: 'Edit',
    when: hasSelection,
    run: () => actions.nudge(0, -nudgeStep),
  },
  {
    keys: ['Shift+ArrowLeft'],
    label: 'Nudge 10 mm left',
    group: 'Edit',
    when: hasSelection,
    run: () => actions.nudge(-10, 0),
  },
  {
    keys: ['Shift+ArrowRight'],
    label: 'Nudge 10 mm right',
    group: 'Edit',
    when: hasSelection,
    run: () => actions.nudge(10, 0),
  },
  {
    keys: ['Shift+ArrowUp'],
    label: 'Nudge 10 mm up',
    group: 'Edit',
    when: hasSelection,
    run: () => actions.nudge(0, 10),
  },
  {
    keys: ['Shift+ArrowDown'],
    label: 'Nudge 10 mm down',
    group: 'Edit',
    when: hasSelection,
    run: () => actions.nudge(0, -10),
  },
  {
    // After Stop the job, which always wins. Esc again leaves the pen (and tracing).
    keys: ['Escape'],
    label: 'Cancel the drawn path',
    group: 'Tools',
    when: () => designing() && editor.tool === 'pen' && pen.nodes.length > 0,
    run: () => pen.cancel(),
  },
  {
    keys: ['Escape'],
    label: 'Clear selection',
    group: 'Edit',
    when: () =>
      !!editor.groupScope || editor.selection.size > 0 || canvas.measure !== null || editor.tool !== 'select',
    run: () => {
      // First Esc drops the picked part, the next one closes the parts.
      if (editor.partsOf) {
        if (editor.partSelection.size) editor.selectParts([]);
        else leaveParts();
        return;
      }
      if (editor.groupScope) {
        editor.exitGroup();
        return;
      }
      pen.cancel();
      pen.stopTracing();
      editor.clearSelection();
      canvas.measure = null;
      editor.tool = 'select';
    },
  },

  {
    keys: ['Mod+0', 'Shift+1'],
    label: 'Fit bed',
    group: 'View',
    when: () => editor.hasDocument,
    run: () => canvas.fit(bed()),
  },
  {
    keys: ['Mod+='],
    label: 'Zoom in',
    group: 'View',
    when: () => editor.hasDocument,
    run: () => canvas.zoomBy(1.25),
  },
  {
    keys: ['Mod+-'],
    label: 'Zoom out',
    group: 'View',
    when: () => editor.hasDocument,
    run: () => canvas.zoomBy(0.8),
  },
  {
    keys: ['Shift+2'],
    label: 'Zoom to selection',
    group: 'View',
    when: () => editor.hasDocument,
    run: () => actions.zoomToSelection(),
  },
  {
    keys: [SNAP_KEYS],
    label: 'Snap to grid on or off (hold Alt to place freely)',
    group: 'View',
    when: designing,
    run: () => actions.setSnapToGrid(!preferences.value.snapToGrid, true),
  },
  {
    keys: ['P'],
    label: 'Switch Design and Preview',
    group: 'View',
    when: hasProject,
    run: () => (editor.view = editor.view === 'design' ? 'preview' : 'design'),
  },

  { keys: ['V'], label: 'Select tool', group: 'Tools', when: designing, run: () => (editor.tool = 'select') },
  {
    keys: ['H'],
    label: 'Pan tool',
    group: 'Tools',
    when: () => editor.hasDocument,
    run: () => (editor.tool = 'pan'),
  },
  {
    keys: ['R'],
    label: 'Rectangle tool',
    group: 'Tools',
    when: designing,
    run: () => (editor.tool = 'rect'),
  },
  {
    keys: ['E'],
    label: 'Ellipse tool',
    group: 'Tools',
    when: designing,
    run: () => (editor.tool = 'ellipse'),
  },
  {
    // Draws the shape last picked in the Shapes menu (a star until one is picked).
    keys: ['S'],
    label: 'Shapes tool',
    group: 'Tools',
    when: designing,
    run: () => (editor.tool = 'shape'),
  },
  { keys: ['T'], label: 'Text tool', group: 'Tools', when: designing, run: () => (editor.tool = 'text') },
  {
    keys: ['O'],
    label: 'Outline selection',
    group: 'Tools',
    when: hasSelection,
    run: () => (ui.outlineOpen = true),
  },
  {
    keys: ['M'],
    label: 'Measure tool',
    group: 'Tools',
    when: () => editor.hasDocument,
    run: () => (editor.tool = 'measure'),
  },

  {
    keys: ['Escape'],
    label: 'Close the Machine panel',
    group: 'Machine',
    when: () => ui.machineOpen,
    run: () => (ui.machineOpen = false),
  },
  { keys: ['?'], label: 'Keyboard shortcuts', group: 'Help', run: () => (ui.shortcutsOpen = true) },
  { keys: ['F1'], label: 'Help', group: 'Help', run: () => route.go('help') },
  {
    keys: [UPDATE_KEYS, 'Mod+U'],
    label: 'Check for updates',
    group: 'Help',
    // Works while typing too: no field uses Ctrl+U, and the browser's view-source is not wanted here.
    global: true,
    run: () => void checkForUpdates(),
  },
];

/** Shortcuts worth listing (nudge variants collapse into one row). */
export const LISTED_SHORTCUTS = SHORTCUTS.filter((s) => !/^Nudge (right|up|down|10)/.test(s.label));

function dialogOpen(): boolean {
  return document.querySelector('[role="dialog"], [role="alertdialog"]') !== null;
}

/** Open bits-ui popovers. They carry no dialog role, but own Escape and the keys typed inside them. */
const OPEN_POPOVER = '[data-popover-content][data-state="open"]';

/** Open dropdown menus (Menu, Connect over, layer menus). They exist in the page only while open. */
const OPEN_MENU = '[role="menu"][data-state="open"]';

function popoverOwns(event: KeyboardEvent): boolean {
  if (event.target instanceof Element && event.target.closest(OPEN_POPOVER)) return true;
  // An open menu takes plain keys: arrows and Enter pick, letters jump to an item, Escape closes it.
  // Without this, Delete removed the selection behind the menu and E picked the Ellipse tool.
  // Ctrl/⌘ shortcuts still work, so Ctrl+S saves rather than reaching the browser.
  const mod = event.ctrlKey || event.metaKey;
  if (!mod && document.querySelector(OPEN_MENU) !== null) return true;
  // Escape dismisses the open popover first, wherever focus is (e.g. still on its trigger).
  return event.key === 'Escape' && document.querySelector(OPEN_POPOVER) !== null;
}

export function handleKeydown(event: KeyboardEvent): boolean {
  const typing = isTypingTarget(event.target);
  const arrowWidget = event.key.startsWith('Arrow') && ownsArrowKeys(event.target);
  const inPopover = popoverOwns(event);
  for (const shortcut of SHORTCUTS) {
    if (!shortcut.keys.some((k) => matches(event, k))) continue;
    if ((typing || arrowWidget || inPopover) && !shortcut.global) continue;
    if (!shortcut.global && (dialogOpen() || document.querySelector('[data-canvas-menu]'))) continue;
    if (shortcut.when && !shortcut.when()) continue;
    event.preventDefault();
    event.stopPropagation();
    shortcut.run();
    return true;
  }
  return false;
}

export function installShortcuts(): () => void {
  const listener = (event: KeyboardEvent) => {
    if (event.defaultPrevented && !(event.key === 'Escape' && connectedSession()?.canStop)) return;
    handleKeydown(event);
  };
  // Capture phase, so Stop wins over any component handling Escape.
  window.addEventListener('keydown', listener, true);
  return () => window.removeEventListener('keydown', listener, true);
}
