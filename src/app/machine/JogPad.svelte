<script lang="ts">
  import ChevronUp from '@lucide/svelte/icons/chevron-up';
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import House from '@lucide/svelte/icons/house';
  import type { Component, Snippet } from 'svelte';
  import { machine } from '../state/machine.svelte';
  import { preferences } from '../state/preferences.svelte';
  import { fromLength, lengthNumber, lengthUnit, toLength } from '../lib/units';

  const system = $derived(preferences.value.units);

  /** `children` sits under the step picker: machine actions such as unlock and air assist. */
  let { disabled = false, children }: { disabled?: boolean; children?: Snippet } = $props();

  /** Jog steps in the display unit; the machine always moves in mm. */
  const METRIC_STEPS = [0.1, 1, 10, 50];
  const IMPERIAL_STEPS = [0.01, 0.1, 0.5, 2];
  const steps = $derived(system === 'imperial' ? IMPERIAL_STEPS : METRIC_STEPS);
  const isStep = (s: number) => Math.abs(fromLength(s, system) - machine.jogStep) < 1e-6;

  // Switching units leaves a step the pad no longer offers: pick the nearest one it does.
  $effect(() => {
    const list = steps;
    if (list.some(isStep)) return;
    const current = toLength(machine.jogStep, system);
    const nearest = list.reduce((a, b) =>
      Math.abs(Math.log(b / current)) < Math.abs(Math.log(a / current)) ? b : a,
    );
    machine.jogStep = fromLength(nearest, system);
  });
  /** Holding a jog button longer than this switches to continuous jogging. */
  const HOLD_MS = 350;

  let holdTimer: ReturnType<typeof setTimeout> | null = null;
  let continuous = false;

  function down(event: PointerEvent, dx: number, dy: number) {
    if (disabled || event.button !== 0) return;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    continuous = false;
    holdTimer = setTimeout(() => {
      continuous = true;
      machine.startContinuousJog(dx, dy);
    }, HOLD_MS);
  }

  function up(dx: number, dy: number) {
    if (holdTimer) clearTimeout(holdTimer);
    holdTimer = null;
    if (continuous) machine.cancelJog();
    else if (!disabled) void machine.jog(dx * machine.jogStep, dy * machine.jogStep);
    continuous = false;
  }

  function cancel() {
    if (holdTimer) clearTimeout(holdTimer);
    holdTimer = null;
    if (continuous) machine.cancelJog();
    continuous = false;
  }

  const pad: Array<{ dx: number; dy: number; label: string; icon: Component } | null> = [
    null,
    { dx: 0, dy: 1, label: 'Jog Y plus', icon: ChevronUp },
    null,
    { dx: -1, dy: 0, label: 'Jog X minus', icon: ChevronLeft },
    null,
    { dx: 1, dy: 0, label: 'Jog X plus', icon: ChevronRight },
    null,
    { dx: 0, dy: -1, label: 'Jog Y minus', icon: ChevronDown },
    null,
  ];
</script>

<div class="jog" class:off={disabled} aria-disabled={disabled}>
  <div class="pad">
    {#each pad as cell, i (i)}
      {#if i === 4}
        <button
          type="button"
          class="key home"
          aria-label="Home"
          title="Home ($H)"
          {disabled}
          onclick={() => machine.home()}
          data-testid="home"><House size={16} /></button
        >
      {:else if cell}
        <button
          type="button"
          class="key"
          aria-label={cell.label}
          title="{cell.label} · hold to move continuously"
          {disabled}
          onpointerdown={(e) => down(e, cell.dx, cell.dy)}
          onpointerup={() => up(cell.dx, cell.dy)}
          onpointercancel={cancel}
          onkeydown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              void machine.jog(cell.dx * machine.jogStep, cell.dy * machine.jogStep);
            }
          }}
          data-testid="jog-{cell.dx}-{cell.dy}"><cell.icon size={16} /></button
        >
      {:else}
        <span></span>
      {/if}
    {/each}
  </div>
  <div class="readout">
    <div class="pos mono" data-testid="position">
      <span><span class="muted">X</span> {lengthNumber(machine.position?.x ?? 0, system, 3)}</span>
      <span><span class="muted">Y</span> {lengthNumber(machine.position?.y ?? 0, system, 3)}</span>
    </div>
    <div class="step-block">
      <span class="unit">Step ({lengthUnit(system)})</span>
      <div class="steps" role="group" aria-label="Jog step">
        {#each steps as s (s)}
          <button
            type="button"
            class="step mono"
            aria-pressed={isStep(s)}
            onclick={() => (machine.jogStep = fromLength(s, system))}
            {disabled}>{s}</button
          >
        {/each}
      </div>
    </div>
    {#if children}<div class="extra">{@render children()}</div>{/if}
  </div>
</div>

<style>
  .jog {
    display: flex;
    gap: 14px;
    align-items: stretch;
  }

  .jog.off {
    opacity: 0.4;
  }

  .pad {
    display: grid;
    grid-template-columns: repeat(3, 42px);
    gap: 4px;
    flex-shrink: 0;
  }

  .key {
    width: 42px;
    height: 42px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 0;
    border-radius: 8px;
    background: var(--ol-surface-2);
    color: var(--ol-text-2);
    touch-action: none;
  }

  .key:hover:not(:disabled) {
    color: var(--ol-text);
    background: var(--ol-border);
  }

  .key:disabled {
    opacity: 1;
  }

  .home {
    background: var(--ol-border);
  }

  .readout {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 8px;
    min-width: 0;
  }

  .pos {
    display: flex;
    flex-direction: column;
    font-size: var(--ol-fs-lg);
    font-weight: 500;
    line-height: 1.3;
    white-space: nowrap;
  }

  .step-block {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .extra {
    display: flex;
    gap: 4px;
  }

  .steps {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 3px;
  }

  .step {
    height: 28px;
    border-radius: 6px;
    border: 1px solid var(--ol-border);
    background: transparent;
    color: var(--ol-text-2);
    font-size: var(--ol-fs-xs);
    font-weight: 500;
  }

  .step[aria-pressed='true'] {
    border-color: var(--ol-signal);
    background: var(--ol-signal-tint);
    color: var(--ol-signal-text);
  }

  .unit {
    font-size: var(--ol-fs-xs);
    color: var(--ol-text-muted);
  }
</style>
