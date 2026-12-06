<script lang="ts">
  import Dialog from '$lib/ui/Dialog.svelte';
  import NumberField from '$lib/ui/NumberField.svelte';
  import Toggle from '$lib/ui/Toggle.svelte';
  import { MAX_GRID_MM, MIN_GRID_MM, type ThemePreference, type UnitSystem } from '$lib/storage/preferences';
  import LengthField from '../lib/LengthField.svelte';
  import { setGridSpacing, setSnapToGrid } from '../actions';
  import { playJobSound } from '../lib/job-sounds';
  import { preferences } from '../state/preferences.svelte';
  import { ui } from '../state/ui.svelte';
  import { resetTour } from '../state/tour';
  import { toast } from '$lib/ui/toasts.svelte';

  const p = $derived(preferences.value);
  const THEMES: Array<{ id: ThemePreference; label: string }> = [
    { id: 'system', label: 'System' },
    { id: 'dark', label: 'Dark' },
    { id: 'light', label: 'Light' },
  ];
  const UNITS: Array<{ id: UnitSystem; label: string; hint: string }> = [
    { id: 'metric', label: 'Metric', hint: 'Millimetres, and mm/min or mm/s' },
    { id: 'imperial', label: 'Imperial', hint: 'Inches, and in/min or in/s' },
  ];
</script>

<Dialog bind:open={ui.preferencesOpen} title="Preferences" width={480} testid="preferences-dialog">
  <div class="stack">
    <div class="field">
      Theme
      <div class="segmented" role="group" aria-label="Theme">
        {#each THEMES as t (t.id)}
          <button
            type="button"
            aria-pressed={p.theme === t.id}
            onclick={() => preferences.update({ theme: t.id })}>{t.label}</button
          >
        {/each}
      </div>
    </div>

    <div class="field">
      When a line fails during a job
      <div class="segmented" role="group" aria-label="Error policy">
        <button
          type="button"
          aria-pressed={p.errorPolicy === 'stop'}
          title="Holds the job on a controller error and waits for you"
          onclick={() => preferences.update({ errorPolicy: 'stop' })}>Pause and ask</button
        >
        <button
          type="button"
          aria-pressed={p.errorPolicy === 'continue'}
          title="Notes the error in the console and keeps going"
          onclick={() => preferences.update({ errorPolicy: 'continue' })}>Log and continue</button
        >
      </div>
    </div>

    <NumberField
      label="Status poll interval"
      hint="How often the machine is asked for its position and state"
      unit="ms"
      value={p.statusPollMs}
      min={50}
      max={1000}
      step={10}
      onchange={(v) => preferences.update({ statusPollMs: v })}
    />

    <Toggle
      label="Hide status reports and ok lines in the console"
      checked={p.quietConsole}
      onchange={(c) => preferences.update({ quietConsole: c })}
    />
    <Toggle
      label="Auto-scroll the console to the newest line"
      checked={p.consoleAutoScroll}
      onchange={(c) => preferences.update({ consoleAutoScroll: c })}
    />

    <h3>Units</h3>
    <div class="field">
      Lengths and speeds
      <div class="segmented" role="group" aria-label="Units" data-testid="units-picker">
        {#each UNITS as u (u.id)}
          <button
            type="button"
            aria-pressed={p.units === u.id}
            title={u.hint}
            onclick={() => preferences.update({ units: u.id })}>{u.label}</button
          >
        {/each}
      </div>
    </div>
    <p class="muted">
      {p.units === 'imperial' ? 'Inches and in/min (or in/s)' : 'Millimetres and mm/min (or mm/s)'} on screen. Projects
      and G-code always stay in millimetres, so files open the same either way.
    </p>

    <h3>Grid</h3>
    <Toggle
      label="Snap to grid"
      hint="Drawn points and dragged edges land on the grid; a dragged selection puts its anchor there. Hold Alt to place freely"
      checked={p.snapToGrid}
      onchange={(c) => setSnapToGrid(c)}
      testid="prefs-snap-to-grid"
    />
    <LengthField
      label="Grid spacing"
      hint="Distance between the bed's grid lines, from the machine's origin"
      decimals={2}
      step={1}
      min={MIN_GRID_MM}
      max={MAX_GRID_MM}
      value={p.gridSpacingMm}
      presets={[1, 2, 5, 10, 25]}
      imperialPresets={[0.0625, 0.125, 0.25, 0.5, 1]}
      presetLabel={(v, unit) => `${v} ${unit}`}
      onchange={(mm) => setGridSpacing(mm)}
      testid="prefs-grid-spacing"
    />

    <h3>Sounds</h3>
    <Toggle
      label="Play a sound when a job starts and stops"
      hint="A rising chime at the start, a bright one when it finishes, a falling one when stopped, and a low buzz if it fails"
      checked={p.jobSounds}
      onchange={(c) => {
        void preferences.update({ jobSounds: c });
        if (c) playJobSound('start');
      }}
      testid="job-sounds"
    />
    <div class="sound-tests" role="group" aria-label="Try the job sounds">
      <span class="muted">Try:</span>
      <button type="button" class="btn small" onclick={() => playJobSound('start')}>Start</button>
      <button type="button" class="btn small" onclick={() => playJobSound('complete')}>Finished</button>
      <button type="button" class="btn small" onclick={() => playJobSound('stopped')}>Stopped</button>
      <button type="button" class="btn small" onclick={() => playJobSound('failed')}>Failed</button>
    </div>
    <p class="muted">Sounds play at full volume, so your computer's volume sets how loud they are.</p>

    <h3>G-code debugging</h3>
    <Toggle
      label="Layer comments in output"
      hint="Writes a comment with the layer name before each layer's moves"
      checked={p.debug.gcodeComments}
      onchange={(c) => preferences.update({ debug: { ...p.debug, gcodeComments: c } })}
    />
    <Toggle
      label="Turn off the optimizer"
      hint="Keeps every repeated word and zero-length move, for comparing output"
      checked={p.debug.disableOptimizer}
      onchange={(c) => preferences.update({ debug: { ...p.debug, disableOptimizer: c } })}
    />
    <Toggle
      label="Leading zero in decimals (0.5)"
      hint="Writes 0.5 where the optimizer would write .5"
      checked={p.debug.leadingZero}
      onchange={(c) => preferences.update({ debug: { ...p.debug, leadingZero: c } })}
    />

    <h3>Tour</h3>
    <button
      type="button"
      class="btn small fit"
      onclick={() => {
        resetTour();
        ui.preferencesOpen = false;
        ui.tourOpen = true;
        toast.info('Starting the tour');
      }}>Show the tour again</button
    >
  </div>
</Dialog>

<style>
  .stack {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  h3 {
    margin-top: 6px;
    font-size: var(--ol-fs-md);
    font-weight: 600;
  }

  .fit {
    align-self: flex-start;
  }

  .sound-tests {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
</style>
