<script lang="ts">
  /**
   * Snap to grid, beside the zoom controls: the magnet turns it on and off (G); the spacing next to
   * it opens the grid's settings. The spacing also sets the grid the bed shows.
   */
  import { Popover } from 'bits-ui';
  import Magnet from '@lucide/svelte/icons/magnet';
  import Toggle from '$lib/ui/Toggle.svelte';
  import { MAX_GRID_MM, MIN_GRID_MM } from '$lib/storage/preferences';
  import LengthField from '../lib/LengthField.svelte';
  import { formatCombo } from '../lib/keys';
  import { shortLength } from '../lib/units';
  import { preferences } from '../state/preferences.svelte';
  import { setGridSpacing, setSnapToGrid } from '../actions';
  import { SNAP_KEYS } from '../shortcuts';

  const on = $derived(preferences.value.snapToGrid);
  const spacing = $derived(shortLength(preferences.value.gridSpacingMm, preferences.value.units));
  let open = $state(false);
</script>

<div class="snap" role="group" aria-label="Grid">
  <button
    type="button"
    class="icon-btn sm"
    aria-pressed={on}
    aria-label="Snap to grid"
    data-tip="Snap to grid ({formatCombo(SNAP_KEYS)}). Hold Alt to place freely"
    data-testid="snap-to-grid"
    onclick={() => setSnapToGrid(!on)}><Magnet size={16} /></button
  >
  <Popover.Root bind:open>
    <Popover.Trigger
      class="btn ghost small mono spacing"
      aria-label="Grid spacing {spacing}"
      data-tip="Grid spacing"
      data-testid="grid-spacing">{spacing}</Popover.Trigger
    >
    <Popover.Portal>
      <Popover.Content
        class="ol-menu grid-menu"
        side="top"
        align="end"
        sideOffset={8}
        data-testid="grid-menu"
      >
        <h3>Grid</h3>
        <LengthField
          label="Spacing"
          hint="Distance between grid lines, from the machine's origin"
          decimals={2}
          step={1}
          min={MIN_GRID_MM}
          max={MAX_GRID_MM}
          value={preferences.value.gridSpacingMm}
          presets={[1, 2, 5, 10, 25]}
          imperialPresets={[0.0625, 0.125, 0.25, 0.5, 1]}
          presetLabel={(v, unit) => `${v} ${unit}`}
          onchange={(mm) => setGridSpacing(mm)}
          testid="grid-spacing-field"
        />
        <Toggle
          label="Snap to grid"
          checked={on}
          onchange={(c) => setSnapToGrid(c)}
          testid="grid-snap-toggle"
        />
        <p class="muted">
          Drawn points and dragged edges land on the grid. A dragged selection puts its anchor, the point X
          and Y show, on the grid. Hold Alt to place freely.
        </p>
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>
</div>

<style>
  .snap {
    display: flex;
    align-items: center;
    gap: 2px;
  }

  .snap [aria-pressed='true'] {
    color: var(--ol-signal);
  }

  .snap :global(.spacing) {
    padding: 0 6px;
  }

  :global(.grid-menu) {
    width: 260px;
    min-width: 0;
    padding: 14px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  h3 {
    margin: 0;
    font-size: var(--ol-fs-md);
    font-weight: 600;
  }

  p {
    margin: 0;
    font-size: var(--ol-fs-sm);
  }
</style>
