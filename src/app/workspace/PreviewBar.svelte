<script lang="ts">
  import Play from '@lucide/svelte/icons/play';
  import Pause from '@lucide/svelte/icons/pause';
  import LoaderCircle from '@lucide/svelte/icons/loader-circle';
  import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
  import { count, duration } from '../lib/format';
  import { preview } from '../state/preview.svelte';
  import { editor } from '../state/editor.svelte';
  import { preferences } from '../state/preferences.svelte';
  import { distanceLabel } from '../lib/units';

  const system = $derived(preferences.value.units);

  const source = $derived(preview.source);
  const moves = $derived(source?.moves ?? null);
  const layerCount = $derived(preview.layerSpans.length);
  const steppingLayers = $derived(preview.steppingLayers);
  /** Scrubber positions: moves in run order, or the longest layer's moves for all layers at once. */
  const total = $derived(preview.steps);
  const position = $derived(preview.scrub ?? total);
  const lineAt = $derived(
    moves && !steppingLayers && position > 0 ? moves.line[Math.min(position, total) - 1] + 1 : 0,
  );
  const lineCount = $derived(source?.lines.length ?? 0);
  const percent = $derived(total > 0 ? Math.round((Math.min(position, total) / total) * 100) : 0);
  const warnings = $derived(source?.warnings ?? []);

  const MODES = [
    { all: false, label: 'In order', hint: 'Step through the job as it runs, one layer after another' },
    {
      all: true,
      label: 'All layers',
      hint: 'Step through every layer at once: each one draws the same share of its moves',
    },
  ] as const;

  // Plays the whole job in about eight seconds regardless of its size.
  const PLAY_SECONDS = 8;
  let raf = 0;

  function toggle() {
    if (preview.playing) {
      stop();
      return;
    }
    if (!moves || total === 0) return;
    if (position >= total) preview.scrub = 0;
    preview.playing = true;
    let last = performance.now();
    const step = (now: number) => {
      if (!preview.playing) return;
      const dt = (now - last) / 1000;
      last = now;
      const next = Math.min(
        total,
        (preview.scrub ?? 0) + Math.max(1, Math.round((total / PLAY_SECONDS) * dt)),
      );
      preview.scrub = next;
      if (next >= total) {
        stop();
        preview.scrub = null;
        return;
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }

  function stop() {
    preview.playing = false;
    cancelAnimationFrame(raf);
  }

  $effect(() => () => cancelAnimationFrame(raf));
</script>

<div class="bar" data-testid="preview-bar">
  <button
    type="button"
    class="icon-btn play"
    aria-label={preview.playing ? 'Pause preview' : 'Play preview'}
    onclick={toggle}
    disabled={total === 0}
  >
    {#if preview.playing}<Pause size={16} />{:else}<Play size={16} />{/if}
  </button>
  <div class="scrub">
    <div class="head">
      <label class="label" for="preview-scrubber">
        {#if preview.compiling}
          <LoaderCircle size={12} class="spin" />Compiling…
        {:else if preview.error && !editor.gcode}
          <span class="err">{preview.error}</span>
        {:else}
          Step through job
        {/if}
      </label>
      <div class="segmented modes" role="group" aria-label="Step through" data-testid="preview-step-mode">
        {#each MODES as mode (mode.label)}
          <button
            type="button"
            aria-pressed={mode.all ? steppingLayers : !steppingLayers}
            title={mode.all && layerCount < 2 ? 'The job needs two layers or more' : mode.hint}
            disabled={mode.all && layerCount < 2}
            onclick={() => {
              stop();
              preview.setAllLayers(mode.all);
            }}
            data-testid={mode.all ? 'preview-step-all-layers' : 'preview-step-in-order'}>{mode.label}</button
          >
        {/each}
      </div>
    </div>
    <input
      id="preview-scrubber"
      type="range"
      min="0"
      max={total}
      value={position}
      disabled={total === 0}
      aria-label={steppingLayers ? 'Step through all layers at once' : 'Step through job'}
      oninput={(e) => {
        stop();
        const v = Number(e.currentTarget.value);
        preview.scrub = v >= total ? null : v;
      }}
      data-testid="preview-scrubber"
    />
  </div>
  <div class="stats mono">
    {#if steppingLayers}
      <span data-testid="preview-lines">{count(layerCount)} layers · {percent}% each</span>
    {:else}
      <span data-testid="preview-lines">{count(lineAt)} / {count(lineCount)} lines</span>
    {/if}
    {#if source?.stats}
      <span class="muted"
        >est. {duration(source.stats.estimatedSeconds)} · burn {distanceLabel(
          source.stats.burnDistance,
          system,
        )} · travel {distanceLabel(source.stats.travelDistance, system)}</span
      >
    {/if}
  </div>
  {#if warnings.length}
    <div class="warnings" role="status">
      {#each warnings as w, i (i)}
        <span class="warn" class:blocking={w.blocking} title={w.message}
          ><TriangleAlert size={12} />{w.message}</span
        >
      {/each}
    </div>
  {/if}
</div>

<style>
  .bar {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 12px 16px;
    border-top: 1px solid var(--ol-border);
    background: var(--ol-surface);
    flex-wrap: wrap;
  }

  .play {
    background: var(--ol-surface-2);
  }

  .scrub {
    flex: 1 1 280px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: var(--ol-fs-sm);
    color: var(--ol-text-muted);
  }

  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .label {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .modes {
    padding: 2px;
  }

  .modes button {
    flex: none;
    height: 22px;
    padding: 0 10px;
    font-size: var(--ol-fs-xs);
  }

  .err {
    color: var(--ol-hold);
  }

  input[type='range'] {
    width: 100%;
    accent-color: var(--ol-signal);
  }

  .stats {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    font-size: var(--ol-fs-sm);
    line-height: 1.6;
    color: var(--ol-text-2);
  }

  .warnings {
    flex-basis: 100%;
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }

  .warn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 3px 8px;
    border-radius: var(--ol-radius-xs);
    background: var(--ol-hold-tint);
    color: var(--ol-hold);
    font-size: var(--ol-fs-sm);
  }

  .warn.blocking {
    background: var(--ol-signal-tint);
    color: var(--ol-signal-text);
  }

  :global(.spin) {
    animation: spin 1s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
