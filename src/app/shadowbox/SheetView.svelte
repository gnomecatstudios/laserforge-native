<script lang="ts">
  /**
   * One sheet as it will be cut (Layer), or the whole box seen from the front (Flattened): the
   * photo where there is material, the cut-away dark, inside the frame. A single sheet also shows
   * the parts that would fall out (red), spots too thin to survive cutting (amber) and its bridges.
   */
  import type { Vec2 } from 'libopenlaser/geometry';
  import { holeCenters, NO_OWNER, windowRect } from 'libopenlaser/shadowbox';
  import { reportError } from '$lib/ui/errors';
  import { analyzeSheet } from './worker-client';
  import { bridgeWidthPx, windowMaterial, workingPxPerMm } from './build';
  import { drawKept, workingCrop } from './render';
  import { shadowSession as s } from './session.svelte';

  interface Props {
    mode: 'layer' | 'flat';
    /** Problems found on the shown sheet, for the caption. */
    onissues?: (issues: { islands: number; thin: number }) => void;
  }

  let { mode, onissues }: Props = $props();

  let canvas = $state<HTMLCanvasElement | null>(null);
  let marks = $state<{ islands: Array<{ center: Vec2; pixels: number }>; thin: Array<{ center: Vec2 }> }>({
    islands: [],
    thin: [],
  });

  const crop = $derived.by(() => {
    void s.box;
    void s.version;
    return s.ready ? workingCrop(s) : null;
  });
  const cw = $derived(crop ? crop.x1 - crop.x0 : 1);
  const ch = $derived(crop ? crop.y1 - crop.y0 : 1);
  /** Working pixels per mm, and the frame in those pixels. */
  const k = $derived(cw / Math.max(1e-6, windowRect(s.box).width));
  const f = $derived(Math.round(s.box.frameWidth * k));
  const sheetW = $derived(cw + 2 * f);
  const sheetH = $derived(ch + 2 * f);
  const bridges = $derived(mode === 'layer' ? s.bridges.filter((b) => b.pieceId === s.target) : []);

  /** The sheet: frame, holes, and the window from `kept`. */
  function paint(target: HTMLCanvasElement, kept: ImageData) {
    target.width = kept.width + 2 * f;
    target.height = kept.height + 2 * f;
    const ctx = target.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#d8c3a0';
    ctx.fillRect(0, 0, target.width, target.height);
    ctx.putImageData(kept, f, f);
    if (s.box.holes) {
      ctx.fillStyle = '#1b1d22';
      for (const c of holeCenters(s.box)) {
        ctx.beginPath();
        ctx.arc(c.x * k, target.height - c.y * k, (s.box.holeDiameter / 2) * k, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  let ticket = 0;
  $effect(() => {
    void s.version;
    void s.hidden;
    void s.target;
    void s.bridges;
    void s.stack;
    void s.cut;
    const box = s.box;
    const c = crop;
    const target = canvas;
    if (!c || !target || !s.source) return;
    const mine = ++ticket;
    const timer = setTimeout(() => {
      if (mode === 'flat') {
        const hidden = new Set(s.hidden.map((key) => s.ownerOf(key)));
        const keep = (i: number) => s.owners[i] !== NO_OWNER && !hidden.has(s.owners[i]);
        paint(target, drawKept(s, keep, c));
        marks = { islands: [], thin: [] };
        return;
      }
      const key = s.target;
      if (!key || !s.piece(key)) return;
      const material = windowMaterial(s, key, c);
      const w = c.x1 - c.x0;
      // The material is window-cropped; drawKept reads the whole working copy, so map back.
      const keep = (i: number) => {
        const x = (i % s.width) - c.x0;
        const y = Math.floor(i / s.width) - c.y0;
        return material[y * w + x] === 1;
      };
      paint(target, drawKept(s, keep, c));
      const px = workingPxPerMm(s, c);
      analyzeSheet({
        material,
        width: w,
        height: c.y1 - c.y0,
        minPixels: Math.max(1, s.cut.minShape * px * px),
        minFeaturePx: box.minFeature * px,
        bridgeWidthPx: bridgeWidthPx(s, c),
        bridges: false,
      })
        .then((result) => {
          if (mine !== ticket) return;
          marks = { islands: result.islands, thin: result.thin };
          onissues?.({ islands: result.islands.length, thin: result.thin.length });
        })
        .catch((error: unknown) => reportError(error, 'Shadow box check'));
    }, 120);
    return () => clearTimeout(timer);
  });
</script>

<div class="sheet-wrap" data-testid="shadowbox-sheet">
  <canvas bind:this={canvas} aria-label={mode === 'flat' ? 'All layers, flattened' : 'The chosen layer'}
  ></canvas>
  <svg viewBox="0 0 {sheetW} {sheetH}" aria-hidden="true">
    <g transform="translate({f} {f})">
      {#each bridges as b, i (i)}
        <line
          class="bridge"
          x1={b.a.x * cw}
          y1={b.a.y * ch}
          x2={b.b.x * cw}
          y2={b.b.y * ch}
          stroke-width={Math.max(2, s.box.bridgeWidth * k)}
        />
      {/each}
      {#each marks.islands as island, i (i)}
        <circle class="island" cx={island.center.x} cy={island.center.y} r={Math.max(6, cw / 60)} />
      {/each}
      {#each marks.thin as spot, i (i)}
        <circle class="thin" cx={spot.center.x} cy={spot.center.y} r={Math.max(4, cw / 90)} />
      {/each}
    </g>
  </svg>
</div>

<style>
  .sheet-wrap {
    position: relative;
    flex: 1;
    min-height: 0;
    padding: 12px;
    border-radius: var(--ol-radius-md);
    background: var(--ol-surface-2);
  }

  canvas,
  svg {
    position: absolute;
    inset: 12px;
    width: calc(100% - 24px);
    height: calc(100% - 24px);
  }

  canvas {
    object-fit: contain;
    filter: drop-shadow(0 2px 8px rgb(0 0 0 / 0.35));
  }

  .bridge {
    stroke: #d8c3a0;
    stroke-linecap: butt;
  }

  .island {
    fill: none;
    stroke: #ff4d4d;
    stroke-width: 3;
    vector-effect: non-scaling-stroke;
  }

  .thin {
    fill: none;
    stroke: #f2b33d;
    stroke-width: 2;
    stroke-dasharray: 3 2;
    vector-effect: non-scaling-stroke;
  }
</style>
