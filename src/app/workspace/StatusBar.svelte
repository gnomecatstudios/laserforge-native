<script lang="ts">
  import { editor } from '../state/editor.svelte';
  import { canvas } from '../state/canvas.svelte';
  import { machine } from '../state/machine.svelte';
  import { pwa } from '../pwa.svelte';
  import { preferences } from '../state/preferences.svelte';
  import { lengthNumber, lengthUnit } from '../lib/units';

  const system = $derived(preferences.value.units);

  const objects = $derived(editor.project?.objects.length ?? 0);
  const laserMode = $derived(machine.state.settings[32]);
  /** Where a click lands: on the grid while drawing with Snap to grid on. */
  const pointer = $derived(canvas.snapCursor ?? canvas.cursor);
</script>

<div class="status" data-testid="status-bar">
  {#if editor.project}
    <span
      >{objects}
      {objects === 1 ? 'object' : 'objects'}{#if editor.selection.size}
        · {editor.selection.size} selected{/if}</span
    >
  {/if}
  {#if pointer}
    <span class="mono"
      >Cursor {lengthNumber(pointer.x, system)}, {lengthNumber(pointer.y, system)}
      {lengthUnit(system)}</span
    >
  {/if}
  <span class="spacer"></span>
  {#if machine.connected}
    {#if laserMode !== undefined}
      <span class="mono" class:warn={laserMode !== '1'}>Laser mode $32={laserMode}</span>
    {/if}
    <span class:go={machine.state.homed}>{machine.state.homed ? 'Homed' : 'Not homed'}</span>
  {/if}
  {#if pwa.offlineReady}<span class="go" title="Laser Forge works without an internet connection"
      >Offline ready</span
    >{/if}
</div>

<style>
  .status {
    height: var(--ol-statusbar-h);
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 0 16px;
    font-size: var(--ol-fs-sm);
    color: var(--ol-text-muted);
    white-space: nowrap;
  }

  .spacer {
    flex-grow: 1;
  }

  .go {
    color: var(--ol-go);
  }

  .warn {
    color: var(--ol-hold);
  }
</style>
