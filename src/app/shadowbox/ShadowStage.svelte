<script lang="ts">
  /**
   * The split, tinted by zone over the photo, and where the hand tools work: the wand and lasso
   * select, the brush and eraser paint the selection or the chosen layer. Scroll to zoom; drag with
   * the Hand tool or the middle button to pan. Shift adds to a selection, Alt takes away.
   */
  import type { Vec2 } from 'libopenlaser/geometry';
  import { drawTint, putOn, workingCrop } from './render';
  import { shadowSession as s, type Combine } from './session.svelte';

  let host = $state<HTMLDivElement | null>(null);
  let photo = $state<HTMLCanvasElement | null>(null);
  let tint = $state<HTMLCanvasElement | null>(null);
  let tintData: ImageData | null = null;

  let zoom = $state(1);
  let pan = $state({ x: 0, y: 0 });
  let hover = $state<Vec2 | null>(null);
  let lassoPoints = $state<Vec2[]>([]);
  let fitted = '';

  const w = $derived(s.width);
  const h = $derived(s.height);
  const crop = $derived.by(() => {
    void s.box;
    return s.ready ? workingCrop(s) : null;
  });

  function fit() {
    if (!host || !w || !h) return;
    const r = host.getBoundingClientRect();
    zoom = Math.min((r.width - 24) / w, (r.height - 24) / h);
    pan = { x: (r.width - w * zoom) / 2, y: (r.height - h * zoom) / 2 };
  }

  // Fit when a new photo arrives.
  $effect(() => {
    const key = `${s.assetId} ${w}x${h}`;
    if (!host || !w || key === fitted) return;
    fitted = key;
    fit();
  });

  $effect(() => {
    const source = s.source;
    if (!photo || !source || source.width !== w) return;
    putOn(photo, new ImageData(new Uint8ClampedArray(source.data), source.width, source.height));
  });

  /** What the tint was last drawn with: a change to any redraws all of it. */
  let drawn: { pending: unknown; target: unknown; hidden: unknown; pieces: unknown } | null = null;
  $effect(() => {
    void s.version;
    const now = { pending: s.pending, target: s.target, hidden: s.hidden, pieces: s.stack };
    const canvas = tint;
    if (!canvas || !w || s.owners.length !== w * h) return;
    const fresh = !tintData || tintData.width !== w || tintData.height !== h;
    if (fresh) tintData = new ImageData(w, h);
    const same =
      !fresh &&
      drawn?.pending === now.pending &&
      drawn?.target === now.target &&
      drawn?.hidden === now.hidden &&
      drawn?.pieces === now.pieces;
    drawn = now;
    const rect = same && s.dirty !== 'all' ? s.dirty : null;
    if (same && !s.dirty) return;
    drawTint(s, tintData!, rect);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (rect) ctx.putImageData(tintData!, 0, 0, rect.x0, rect.y0, rect.x1 - rect.x0, rect.y1 - rect.y0);
    else ctx.putImageData(tintData!, 0, 0);
    s.dirty = null;
  });

  function toImage(event: { clientX: number; clientY: number }): Vec2 {
    const r = host!.getBoundingClientRect();
    return { x: (event.clientX - r.left - pan.x) / zoom, y: (event.clientY - r.top - pan.y) / zoom };
  }

  function combine(event: PointerEvent | MouseEvent): Combine {
    return event.shiftKey ? 'add' : event.altKey ? 'subtract' : 'replace';
  }

  type Drag = {
    kind: 'pan' | 'lasso' | 'brush';
    last: Vec2;
    origin: { x: number; y: number };
    erase: boolean;
  };
  let drag = $state.raw<Drag | null>(null);

  function down(event: PointerEvent) {
    if (!s.ready || !host) return;
    const p = toImage(event);
    const panning = s.tool === 'pan' || event.button === 1;
    if (event.button !== 0 && !panning) return;
    host.setPointerCapture(event.pointerId);
    event.preventDefault();
    if (panning) {
      drag = { kind: 'pan', last: { x: event.clientX, y: event.clientY }, origin: { ...pan }, erase: false };
    } else if (s.tool === 'wand') {
      s.wandAt(p, combine(event));
    } else if (s.tool === 'lasso') {
      drag = { kind: 'lasso', last: p, origin: pan, erase: false };
      lassoPoints = [p];
    } else {
      const erase = s.tool === 'erase' || event.altKey;
      drag = { kind: 'brush', last: p, origin: pan, erase };
      s.beginStroke();
      s.strokeTo(p, p, erase);
    }
  }

  function move(event: PointerEvent) {
    const p = toImage(event);
    hover = p;
    if (!drag) return;
    if (drag.kind === 'pan') {
      pan = {
        x: drag.origin.x + event.clientX - drag.last.x,
        y: drag.origin.y + event.clientY - drag.last.y,
      };
    } else if (drag.kind === 'lasso') {
      const last = lassoPoints.at(-1)!;
      if (Math.hypot(p.x - last.x, p.y - last.y) * zoom > 3) lassoPoints = [...lassoPoints, p];
    } else {
      s.strokeTo(drag.last, p, drag.erase);
      drag = { ...drag, last: p };
    }
  }

  function up(event: PointerEvent) {
    const was = drag;
    drag = null;
    if (host?.hasPointerCapture(event.pointerId)) host.releasePointerCapture(event.pointerId);
    if (!was) return;
    if (was.kind === 'lasso') {
      s.lasso(lassoPoints, combine(event));
      lassoPoints = [];
    } else if (was.kind === 'brush') s.endStroke();
  }

  function wheel(event: WheelEvent) {
    if (!host || !w) return;
    event.preventDefault();
    const r = host.getBoundingClientRect();
    const cx = event.clientX - r.left;
    const cy = event.clientY - r.top;
    const next = Math.min(32, Math.max(0.05, zoom * Math.exp(-event.deltaY * 0.0015)));
    pan = { x: cx - ((cx - pan.x) * next) / zoom, y: cy - ((cy - pan.y) * next) / zoom };
    zoom = next;
  }

  const cursor = $derived(
    s.tool === 'pan'
      ? drag?.kind === 'pan'
        ? 'grabbing'
        : 'grab'
      : s.tool === 'brush' || s.tool === 'erase'
        ? 'none'
        : 'crosshair',
  );
  const lassoPath = $derived(lassoPoints.map((p) => `${p.x},${p.y}`).join(' '));
</script>

<div
  class="stage"
  bind:this={host}
  style:cursor
  onpointerdown={down}
  onpointermove={move}
  onpointerup={up}
  onpointercancel={up}
  onpointerleave={() => (hover = null)}
  onwheel={wheel}
  ondblclick={() => s.tool === 'pan' && fit()}
  role="application"
  aria-label="Shadow box zones. Click with the wand to select a subject, or paint with the brush."
  data-testid="shadowbox-stage"
>
  <div
    class="art"
    style:transform="translate({pan.x}px, {pan.y}px) scale({zoom})"
    style:width="{w}px"
    style:height="{h}px"
  >
    <canvas bind:this={photo} class="layer"></canvas>
    <canvas bind:this={tint} class="layer" data-testid="shadowbox-tint"></canvas>
    <svg class="layer overlay" viewBox="0 0 {w} {h}" width={w} height={h} aria-hidden="true">
      {#if crop && (crop.x0 > 0 || crop.y0 > 0 || crop.x1 < w || crop.y1 < h)}
        <path
          class="outside"
          fill-rule="evenodd"
          d="M0 0H{w}V{h}H0Z M{crop.x0} {crop.y0}V{crop.y1}H{crop.x1}V{crop.y0}Z"
        />
        <rect
          class="window"
          x={crop.x0}
          y={crop.y0}
          width={crop.x1 - crop.x0}
          height={crop.y1 - crop.y0}
          vector-effect="non-scaling-stroke"
        />
      {/if}
      {#if lassoPoints.length > 1}
        <polygon class="lasso" points={lassoPath} vector-effect="non-scaling-stroke" />
      {/if}
      {#if hover && (s.tool === 'brush' || s.tool === 'erase')}
        <circle
          class="brush"
          class:erase={s.tool === 'erase'}
          cx={hover.x}
          cy={hover.y}
          r={s.brush / 2}
          vector-effect="non-scaling-stroke"
        />
      {/if}
    </svg>
  </div>
  <button type="button" class="fit btn small" onclick={fit} title="Fit the photo in view">Fit</button>
</div>

<style>
  .stage {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow: hidden;
    border-radius: var(--ol-radius-md);
    background: repeating-conic-gradient(var(--ol-surface-2) 0 25%, var(--ol-surface) 0 50%) 0 0 / 16px 16px;
    touch-action: none;
    user-select: none;
  }

  .art {
    position: absolute;
    left: 0;
    top: 0;
    transform-origin: 0 0;
  }

  .layer {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    image-rendering: pixelated;
  }

  .overlay {
    overflow: visible;
    pointer-events: none;
  }

  .outside {
    fill: rgb(0 0 0 / 0.55);
  }

  .window {
    fill: none;
    stroke: #fff;
    stroke-width: 1.5;
    stroke-dasharray: 6 4;
  }

  .lasso {
    fill: rgb(255 255 255 / 0.15);
    stroke: #fff;
    stroke-width: 1.5;
    stroke-dasharray: 5 4;
  }

  .brush {
    fill: rgb(255 255 255 / 0.12);
    stroke: #fff;
    stroke-width: 1.5;
  }

  .brush.erase {
    stroke-dasharray: 4 3;
  }

  .fit {
    position: absolute;
    right: 8px;
    bottom: 8px;
  }
</style>
