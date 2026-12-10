<script lang="ts">
  import Link from '@lucide/svelte/icons/link';
  import Unlink from '@lucide/svelte/icons/unlink';
  import NumberField from '$lib/ui/NumberField.svelte';
  import LengthField from '../lib/LengthField.svelte';
  import { transformObjects, type Id } from 'libopenlaser/project';
  import type { Mat2D, Rect } from 'libopenlaser/geometry';
  import {
    UNSCALED,
    anchorOf,
    boundsOf,
    displayRotation,
    moveAnchorTo,
    rescaleAbout,
    resizeAbout,
    rotateAbout,
    scaleStep,
    selectedObjects,
    uniformScale,
    type ScaleAxis,
    type ScaleFactors,
  } from '../lib/selection';
  import { editor } from '../state/editor.svelte';
  import AnchorPicker from './AnchorPicker.svelte';

  const objects = $derived(editor.project ? selectedObjects(editor.project, editor.selection) : []);
  const bounds = $derived(boundsOf(objects));
  const anchorPoint = $derived(bounds ? anchorOf(bounds, editor.anchor) : null);
  const rotation = $derived(displayRotation(objects));
  const canRotate = $derived(objects.length > 0);
  const has = $derived(bounds !== null && editor.view === 'design');

  /**
   * What the Scale fields last did: the selection they scaled, to which factors, and the size that
   * left it. Another selection, or a size change made any other way, shows 1 again.
   */
  let scaled = $state.raw<{ selection: ReadonlySet<Id>; factors: ScaleFactors; size: Rect } | null>(null);
  const factors = $derived(
    scaled && bounds && scaled.selection === editor.selection && sameSize(scaled.size, bounds)
      ? scaled.factors
      : UNSCALED,
  );

  function sameSize(a: Rect, b: Rect): boolean {
    const near = (p: number, q: number) => Math.abs(p - q) <= 1e-6 * Math.max(1, Math.abs(p));
    return near(a.maxX - a.minX, b.maxX - b.minX) && near(a.maxY - a.minY, b.maxY - b.minY);
  }

  function apply(matrix: Mat2D, live: boolean, key: string) {
    const ids = editor.selection;
    editor.commit((p) => transformObjects(p, ids, matrix), { coalesce: `field-${key}` });
    if (!live) editor.sealHistory();
  }

  /** Scales the selection about the anchor to `value` times its size when it was picked. */
  function scale(axis: ScaleAxis, value: number, live: boolean) {
    if (!bounds) return;
    const { from, to } = scaleStep(factors, axis, value);
    if (to.x === from.x && to.y === from.y) {
      if (!live) editor.sealHistory();
      return;
    }
    const before = bounds;
    apply(rescaleAbout(before, editor.anchor, from, to), live, `scale-${axis}`);
    // `bounds` now reads the size this left. Locked objects keep theirs, and keep their factors.
    const after = bounds;
    if (after && !sameSize(before, after)) scaled = { selection: editor.selection, factors: to, size: after };
  }
</script>

<div class="bar mono" data-testid="selection-bar">
  <AnchorPicker value={editor.anchor} onchange={(a) => (editor.anchor = a)} />
  <div class="fields" class:off={!has}>
    <LengthField
      compact
      showUnit={false}
      label="X"
      decimals={3}
      step={0.1}
      value={anchorPoint?.x ?? 0}
      disabled={!has}
      testid="sel-x"
      onchange={(v, live) => bounds && apply(moveAnchorTo(bounds, editor.anchor, { x: v }), live, 'x')}
    />
    <LengthField
      compact
      showUnit={false}
      label="Y"
      decimals={3}
      step={0.1}
      value={anchorPoint?.y ?? 0}
      disabled={!has}
      testid="sel-y"
      onchange={(v, live) => bounds && apply(moveAnchorTo(bounds, editor.anchor, { y: v }), live, 'y')}
    />
    <LengthField
      compact
      showUnit={false}
      label="W"
      decimals={3}
      step={0.1}
      min={0.01}
      value={bounds ? bounds.maxX - bounds.minX : 0}
      disabled={!has}
      testid="sel-w"
      onchange={(v, live) =>
        bounds && apply(resizeAbout(bounds, editor.anchor, { width: v }, editor.keepAspect), live, 'w')}
    />
    <button
      type="button"
      class="icon-btn sm lock"
      aria-label={editor.keepAspect ? 'Keep aspect ratio: on' : 'Keep aspect ratio: off'}
      aria-pressed={editor.keepAspect}
      title="Keep aspect ratio"
      onclick={() => (editor.keepAspect = !editor.keepAspect)}
    >
      {#if editor.keepAspect}<Link size={14} />{:else}<Unlink size={14} />{/if}
    </button>
    <LengthField
      compact
      showUnit={false}
      label="H"
      decimals={3}
      step={0.1}
      min={0.01}
      value={bounds ? bounds.maxY - bounds.minY : 0}
      disabled={!has}
      testid="sel-h"
      onchange={(v, live) =>
        bounds && apply(resizeAbout(bounds, editor.anchor, { height: v }, editor.keepAspect), live, 'h')}
    />
    <div class="angle">
      <NumberField
        compact
        label="∠"
        unit="°"
        decimals={1}
        step={1}
        value={rotation}
        disabled={!has || !canRotate}
        testid="sel-angle"
        onchange={(v, live) => bounds && apply(rotateAbout(bounds, editor.anchor, v - rotation), live, 'r')}
      />
    </div>
    <div class="scale" role="group" aria-label="Scale">
      {#if editor.keepAspect}
        <NumberField
          compact
          label="×"
          decimals={3}
          step={0.1}
          min={0.001}
          max={100}
          value={uniformScale(factors)}
          disabled={!has}
          hint="Scale: multiplies the selection's size about the anchor. 2 doubles it, 0.5 halves it, and 1 is its size when selected"
          testid="sel-scale"
          onchange={(v, live) => scale('both', v, live)}
        />
      {:else}
        <NumberField
          compact
          label="W×"
          decimals={3}
          step={0.1}
          min={0.001}
          max={100}
          value={factors.x}
          disabled={!has}
          hint="Scale the width about the anchor. 2 doubles it, 0.5 halves it, and 1 is its width when selected"
          testid="sel-scale-x"
          onchange={(v, live) => scale('x', v, live)}
        />
        <NumberField
          compact
          label="H×"
          decimals={3}
          step={0.1}
          min={0.001}
          max={100}
          value={factors.y}
          disabled={!has}
          hint="Scale the height about the anchor. 2 doubles it, 0.5 halves it, and 1 is its height when selected"
          testid="sel-scale-y"
          onchange={(v, live) => scale('y', v, live)}
        />
      {/if}
    </div>
  </div>
</div>

<style>
  .bar {
    height: var(--ol-selectionbar-h);
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 0 16px;
    border-bottom: 1px solid var(--ol-border);
    font-size: var(--ol-fs-sm);
    overflow-x: auto;
    overflow-y: hidden;
  }

  .fields {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .fields.off {
    opacity: 0.5;
  }

  .fields :global(.nf) {
    flex-direction: row;
    align-items: center;
    gap: 6px;
    width: 134px;
  }

  .angle :global(.nf) {
    width: 104px;
  }

  .scale {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-left: 8px;
  }

  .scale :global(.nf) {
    width: 118px;
  }

  .fields :global(.nf-label) {
    font-family: var(--ol-font-mono);
    color: var(--ol-text-muted);
    min-width: 10px;
  }

  .lock {
    margin: 0 -2px;
  }

  /* Narrow windows: slimmer fields, so X, Y, W and H fit before the bar scrolls. */
  @media (max-width: 1100px) {
    .bar {
      gap: 10px;
      padding: 0 10px;
    }

    .fields :global(.nf) {
      width: 112px;
    }

    .angle :global(.nf) {
      width: 88px;
    }

    .scale {
      margin-left: 4px;
    }

    .scale :global(.nf) {
      width: 110px;
    }
  }
</style>
