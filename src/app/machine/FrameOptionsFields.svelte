<script lang="ts">
  import { frameOptions, type FrameTarget } from '../state/frame.svelte';
  import type { FrameShape } from '$lib/storage/preferences';

  /**
   * What Frame traces: all objects or the selected ones, and (where the machine can trace any
   * shape) a box or the outline. Two slim grid cells with no labels, so the pinned frame controls
   * stay short on small screens (a Raspberry Pi touchscreen is 600 px tall).
   */
  let { disabled = false, shape = true }: { disabled?: boolean; shape?: boolean } = $props();

  const TARGETS: Array<{ id: FrameTarget; label: string; hint: string }> = [
    { id: 'job', label: 'All', hint: 'Frame everything in the job' },
    {
      id: 'selection',
      label: 'Selected',
      hint: 'Frame only the selected objects, where they burn in the job',
    },
  ];
  const SHAPES: Array<{ id: FrameShape; label: string; hint: string }> = [
    { id: 'box', label: 'Box', hint: 'Trace the rectangle around the design' },
    {
      id: 'outline',
      label: 'Outline',
      hint: 'Trace tightly around the design, like a rubber band. Shows whether round or odd shapes fit',
    },
  ];

  // Selected falls back to All when the selection is cleared, and stays there.
  $effect(() => {
    if (!frameOptions.canFrameSelection) frameOptions.picked = 'job';
  });
</script>

<div class="segmented fit" role="group" aria-label="Objects to frame" data-testid="frame-target">
  {#each TARGETS as t (t.id)}
    <button
      type="button"
      aria-pressed={frameOptions.target === t.id}
      title={t.id === 'selection' && !frameOptions.canFrameSelection
        ? 'Select objects on the bed first'
        : t.hint}
      disabled={disabled || (t.id === 'selection' && !frameOptions.canFrameSelection)}
      onclick={() => (frameOptions.target = t.id)}
      data-testid="frame-target-{t.id}">{t.label}</button
    >
  {/each}
</div>

{#if shape}
  <div class="segmented fit" role="group" aria-label="Frame shape" data-testid="frame-shape">
    {#each SHAPES as s (s.id)}
      <button
        type="button"
        aria-pressed={frameOptions.shape === s.id}
        title={s.hint}
        {disabled}
        onclick={() => frameOptions.setShape(s.id)}
        data-testid="frame-shape-{s.id}">{s.label}</button
      >
    {/each}
  </div>
{/if}

<style>
  .fit {
    min-width: 0;
    padding: 2px;
  }

  .fit button {
    min-width: 0;
    height: 26px;
    padding: 0 6px;
    white-space: nowrap;
  }

  .fit button:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
</style>
