<script lang="ts">
  import X from '@lucide/svelte/icons/x';
  import { ui } from '../state/ui.svelte';
  import LocateFixed from '@lucide/svelte/icons/locate-fixed';
  import Flag from '@lucide/svelte/icons/flag';
  import ErrorBoundary from '$lib/ui/ErrorBoundary.svelte';
  import Toggle from '$lib/ui/Toggle.svelte';
  import { setJobSettings } from 'libopenlaser/project';
  import type { JobSettings } from 'libopenlaser/project';
  import { editor } from '../state/editor.svelte';
  import { machine } from '../state/machine.svelte';
  import { shownAdapter } from '../machines/registry';
  import AnchorPicker from '../workspace/AnchorPicker.svelte';
  import MachineSwitcher from './MachineSwitcher.svelte';
  import AccessoryPicker from './AccessoryPicker.svelte';
  import { preferences } from '../state/preferences.svelte';
  import { lengthNumber, lengthUnit } from '../lib/units';

  const system = $derived(preferences.value.units);

  /** The connected machine's panel, else the selected machine's. */
  const adapter = $derived(shownAdapter());
  const running = $derived(adapter.live?.session.jobActive ?? false);
  const jobSettings = $derived(editor.project?.jobSettings ?? null);

  const ORIGINS: Array<{ id: JobSettings['origin']; label: string; hint: string }> = [
    { id: 'absolute', label: 'Absolute', hint: 'Bed coordinates are machine coordinates' },
    { id: 'current-position', label: 'Current', hint: 'Start the job where the laser is now' },
    { id: 'user-origin', label: 'User', hint: 'Start the job at the origin you set' },
  ];

  function setOrigin(patch: Partial<JobSettings>) {
    editor.commit((p) => setJobSettings(p, patch));
  }
</script>

<section class="machine" aria-label="Machine" data-testid="machine-panel">
  <div class="head">
    <h2>Machine</h2>
    <span class="head-end">
      <button
        type="button"
        class="icon-btn sm"
        aria-label="Close machine menu"
        onclick={() => (ui.machineOpen = false)}
        data-testid="machine-close"><X size={15} /></button
      >
    </span>
  </div>

  <MachineSwitcher />
  <ErrorBoundary name="Setup" compact><AccessoryPicker /></ErrorBoundary>

  <ErrorBoundary name={adapter.label} compact><adapter.panel /></ErrorBoundary>

  {#if jobSettings && !running && adapter.capabilities.jobOrigin}
    {@const selected = ORIGINS.find((o) => o.id === jobSettings.origin) ?? ORIGINS[0]}
    <div class="origin-block" data-testid="job-origin">
      <div class="origin-head">
        <h3>Job origin</h3>
        <span class="origin-end">
          {#if jobSettings.origin === 'user-origin' && jobSettings.userOrigin}
            <span class="mono muted small"
              >{lengthNumber(jobSettings.userOrigin.x, system, 3)}, {lengthNumber(
                jobSettings.userOrigin.y,
                system,
                3,
              )}
              {lengthUnit(system)}</span
            >
          {/if}
          <select
            class="input origin-select"
            value={jobSettings.origin}
            title={selected.hint}
            aria-label="Job origin"
            onchange={(e) => setOrigin({ origin: e.currentTarget.value as JobSettings['origin'] })}
            data-testid="origin-select"
          >
            {#each ORIGINS as o (o.id)}<option value={o.id} title={o.hint}>{o.label}</option>{/each}
          </select>
        </span>
      </div>
      {#if jobSettings.origin === 'absolute'}
        <Toggle
          label="Home before framing"
          hint="Home the machine every time you press Frame"
          checked={preferences.value.homeBeforeFrame}
          disabled={machine.autoHoming}
          onchange={(c) => void preferences.update({ homeBeforeFrame: c })}
          testid="home-before-frame"
        />
      {:else}
        <div class="origin">
          <AnchorPicker
            size="md"
            label="Job anchor"
            value={jobSettings.anchor}
            onchange={(a) => setOrigin({ anchor: a })}
          />
          {#if machine.connected}
            <div class="origin-actions">
              <button
                type="button"
                class="btn small"
                disabled={running}
                title="Use the laser's current position as the job origin"
                onclick={() => machine.setUserOriginHere()}
                data-testid="set-origin"><Flag size={14} />Set origin here</button
              >
              <button
                type="button"
                class="btn small"
                disabled={running}
                title="Move the laser to the job origin with the laser off"
                onclick={() => machine.goToOrigin()}><LocateFixed size={14} />Go to origin</button
              >
            </div>
          {/if}
        </div>
      {/if}
    </div>
  {/if}
</section>

<style>
  .machine {
    padding: 12px 14px 14px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .head {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }

  .head h2 {
    margin: 0;
    font-size: var(--ol-fs-md);
    font-weight: 600;
  }

  .head-end {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .small {
    font-size: var(--ol-fs-xs);
  }

  .origin-block {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-top: 10px;
    border-top: 1px solid var(--ol-border);
  }

  /* Heading on the left; the readout and the origin select on the right. */
  .origin-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
  }

  .origin-end {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .origin-select {
    width: auto;
    height: 30px;
    padding: 0 8px;
    font-size: var(--ol-fs-sm);
  }

  h3 {
    margin: 0;
    font-size: var(--ol-fs-sm);
    font-weight: 600;
    color: var(--ol-text-2);
  }

  /* The anchor grid with its two actions stacked beside it. */
  .origin {
    display: flex;
    gap: 10px;
    align-items: center;
  }

  .origin-actions {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .origin-actions .btn {
    justify-content: flex-start;
  }
</style>
