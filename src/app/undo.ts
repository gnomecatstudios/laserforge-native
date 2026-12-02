/**
 * Undo and redo: Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y, and the top bar buttons all come here, so the
 * keys and the buttons always do the same thing.
 */
import { editor } from './state/editor.svelte';
import { nodeSelection } from './state/nodes.svelte';
import { pen } from './state/pen.svelte';
import { canRedoPicks, canUndoPicks, redoPicks, undoPicks } from './workspace/separation.svelte';

/** A path is being drawn: undo takes back its last node rather than an earlier change. */
const drawing = () => editor.view === 'design' && editor.tool === 'pen' && pen.nodes.length > 0;

export function undo(): void {
  if (drawing()) {
    pen.removeLast();
    return;
  }
  if (undoPicks()) return;
  editor.undo();
  // Picked nodes are positions in paths the step may have changed: Delete must not hit others.
  nodeSelection.clear();
}

export function redo(): void {
  if (drawing() || redoPicks()) return;
  editor.redo();
  nodeSelection.clear();
}

export const canUndo = (): boolean => drawing() || canUndoPicks() || editor.canUndo;
export const canRedo = (): boolean => !drawing() && (canRedoPicks() || editor.canRedo);
