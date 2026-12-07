<script lang="ts">
  import { editor } from '../state/editor.svelte';
  import { canvas } from '../state/canvas.svelte';
  import { pen } from '../state/pen.svelte';
  import { incoming, penPreviewD } from './pen-path';
  import { bedToScreen, type BedFrame } from './viewport';
  import type { Vec2 } from 'libopenlaser/geometry';
  let { bed }: { bed: BedFrame } = $props();
  const toScreen = (p: Vec2) => bedToScreen(canvas.view, bed, p);
  // With Snap to grid, the rubber band runs to the grid point the next click places a node on.
  const d = $derived(
    penPreviewD(pen.nodes, pen.shaping ? null : (canvas.snapCursor ?? canvas.cursor), toScreen),
  );
  const nodes = $derived(pen.nodes.map((n) => toScreen(n.point)));
  /** Handles of smooth nodes, drawn as a bar through the node with a dot at each end. */
  const handles = $derived(
    pen.nodes.flatMap((n) => {
      const back = incoming(n);
      return n.out && back ? [{ at: toScreen(n.point), out: toScreen(n.out), back: toScreen(back) }] : [];
    }),
  );
  const tracing = $derived(pen.tracingName);
  $effect(() => {
    if (editor.tool !== 'pen' || editor.view !== 'design' || !editor.project) {
      pen.cancel();
      pen.stopTracing();
    }
  });
</script>

{#if editor.tool === 'pen' && editor.view === 'design'}
  <svg aria-hidden="true" data-testid="pen-overlay">
    <path class="line" {d} />
    {#each handles as h, i (i)}
      <line x1={h.back.x} y1={h.back.y} x2={h.out.x} y2={h.out.y} />
      <circle class="handle" cx={h.back.x} cy={h.back.y} r="3" />
      <circle class="handle" cx={h.out.x} cy={h.out.y} r="3" />
    {/each}
    {#each nodes as point, i (i)}<circle
        class="node"
        class:first={i === 0 && nodes.length > 1}
        cx={point.x}
        cy={point.y}
        r="4"
      />{/each}
  </svg>
  <p data-testid="pen-hint">
    {#if tracing}<strong>Tracing {tracing}.</strong>{/if}
    Click for a corner, drag for a curve, click the first node to close. Enter or a double-click ends an open path,
    Backspace takes back a node, Esc cancels{tracing ? '; Esc again stops tracing' : ''}.
  </p>
{/if}

<style>
  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
  .line {
    fill: none;
    stroke: var(--ol-signal);
    stroke-width: 1.5;
  }
  line {
    stroke: var(--ol-beam);
    stroke-width: 1;
  }
  .node {
    fill: var(--ol-surface);
    stroke: var(--ol-signal);
    stroke-width: 2;
  }
  .node.first {
    fill: var(--ol-signal);
  }
  .handle {
    fill: var(--ol-beam);
  }
  p {
    position: absolute;
    /* Clear of the grid and zoom controls in the bottom right corner. */
    max-width: max(220px, min(560px, calc(100% - 490px)));
    bottom: 12px;
    left: 16px;
    pointer-events: none;
    color: var(--ol-text-dim);
    background: var(--ol-surface);
    padding: 6px 10px;
  }
  strong {
    color: var(--ol-text);
    font-weight: 500;
  }
</style>
