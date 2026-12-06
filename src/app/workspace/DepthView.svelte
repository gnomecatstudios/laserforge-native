<script lang="ts">
  /**
   * Depth mode: depth maps for relief ("3D") engraving. Shows the original beside its depth map
   * (what burns: white stays untouched, black goes deepest) or the lit relief the map carves. The
   * settings, and Add to design, are in the side panel. The map is made at the image's placed size,
   * so slopes and smoothing measured in mm come out as previewed.
   */
  import ImagePlus from '@lucide/svelte/icons/image-plus';
  import PenLine from '@lucide/svelte/icons/pen-line';
  import Check from '@lucide/svelte/icons/check';
  import LoaderCircle from '@lucide/svelte/icons/loader-circle';
  import type { ImageObject } from 'libopenlaser/project';
  import { editor } from '../state/editor.svelte';
  import * as actions from '../actions';
  import { preferences } from '../state/preferences.svelte';
  import { sizeText } from '../lib/units';
  import DepthPanel from './DepthPanel.svelte';
  import { depth, type DepthCompare } from './depth.svelte';

  const system = $derived(preferences.value.units);

  const COMPARE: Array<[DepthCompare, string, string]> = [
    ['depth', 'Depth map', 'The map the laser follows: white stays untouched, black burns deepest'],
    ['relief', 'Relief', 'The relief the map carves, lit from the top left'],
  ];

  const images = $derived((editor.project?.objects.filter((o) => o.kind === 'image') ?? []) as ImageObject[]);
  let pickedId = $state<string | null>(null);
  /** The selected image wins, then the last one picked here, then the first. */
  const current = $derived(
    images.find((o) => editor.selection.has(o.id)) ??
      images.find((o) => o.id === pickedId) ??
      images[0] ??
      null,
  );
  const asset = $derived(current ? editor.project?.assets[current.assetId] : undefined);

  /** Placed size in mm, transform included. */
  const sizeMm = $derived.by(() => {
    if (!current) return { w: 0, h: 0 };
    const t = current.transform;
    return {
      w: Math.abs(current.width * Math.hypot(t[0], t[1])),
      h: Math.abs(current.height * Math.hypot(t[2], t[3])),
    };
  });

  // The original, straight from its file.
  let originalUrl = $state<string | null>(null);
  $effect(() => {
    if (!asset) {
      originalUrl = null;
      return;
    }
    const url = URL.createObjectURL(asset.data);
    originalUrl = url;
    return () => URL.revokeObjectURL(url);
  });

  // A fresh preview follows every change to the settings, the image or its size.
  $effect(() => {
    if (!asset) return;
    depth.schedule({
      assetId: asset.id,
      blob: asset.data,
      settings: $state.snapshot(depth.mapSettings),
      widthMm: sizeMm.w,
      heightMm: sizeMm.h,
    });
  });
  $effect(() => () => depth.stop());

  /** The preview, when it is of the image shown. */
  const shown = $derived(asset && depth.previewAsset === asset.id ? depth.preview : null);
  const sizeLine = $derived(
    sizeText(sizeMm.w, sizeMm.h, system) + (shown ? ` · map ${shown.width} × ${shown.height} px` : ''),
  );

  let mapCanvas = $state<HTMLCanvasElement | null>(null);
  let reliefCanvas = $state<HTMLCanvasElement | null>(null);

  function draw(target: HTMLCanvasElement | null, pixels: Uint8ClampedArray | null | undefined) {
    if (!target || !pixels || !shown) return;
    target.width = shown.width;
    target.height = shown.height;
    // Transferred from the worker, so the buffer is an ArrayBuffer of its own.
    const data = new ImageData(pixels as Uint8ClampedArray<ArrayBuffer>, shown.width, shown.height);
    target.getContext('2d')?.putImageData(data, 0, 0);
  }
  $effect(() => draw(mapCanvas, shown?.rgba));
  $effect(() => draw(reliefCanvas, shown?.relief));

  // The image shown is the selected one, so the Layers panel shows its layer and Done returns to
  // Design with it selected. Arriving from the tab with no image selected selects the first.
  $effect(() => {
    const id = current?.id;
    if (id && !images.some((o) => editor.selection.has(o.id))) editor.select([id]);
  });

  function pick(object: ImageObject) {
    pickedId = object.id;
    editor.select([object.id]);
  }
</script>

<div class="depth" data-testid="depth-view">
  {#if !current}
    <div class="empty">
      <ImagePlus size={32} />
      <p>No images in this project yet.</p>
      <p class="muted">Import a photo or a logo to make a depth map for 3D relief engraving.</p>
      <div class="empty-actions">
        <button
          type="button"
          class="btn start"
          onclick={() => actions.importArt()}
          data-testid="depth-import"
        >
          <ImagePlus size={15} />Import image
        </button>
        <button
          type="button"
          class="btn"
          onclick={() => actions.importDrawing()}
          title="For a photo of a pen or marker drawing: imports it in ink only mode, just the ink without the paper and shadows"
        >
          <PenLine size={15} />Import a drawing
        </button>
      </div>
    </div>
  {:else}
    {#if images.length > 1}
      <nav class="list" aria-label="Images">
        {#each images as object (object.id)}
          <button
            type="button"
            class="item"
            class:hidden-object={!object.visible}
            aria-pressed={object.id === current.id}
            onclick={() => pick(object)}
            title={object.visible ? object.name : `${object.name} (hidden)`}
          >
            {object.name}
          </button>
        {/each}
      </nav>
    {/if}

    <section class="stage" aria-label="Depth preview">
      <div class="stage-head">
        <span class="name" title={current.name}>{current.name}</span>
        <span class="mono muted small" data-testid="depth-grid">{sizeLine}</span>
        <div class="segmented small" role="group" aria-label="Compare">
          {#each COMPARE as [id, label, hint] (id)}
            <button
              type="button"
              aria-pressed={depth.compare === id}
              title={hint}
              onclick={() => (depth.compare = id)}
              data-testid="depth-compare-{id}">{label}</button
            >
          {/each}
        </div>
        <button
          type="button"
          class="btn small"
          onclick={() => (editor.view = 'design')}
          title="Back to Design, with this image selected"
          data-testid="depth-done"
        >
          <Check size={14} />Done
        </button>
      </div>
      <div class="panes">
        <figure class="pane">
          <div class="art">
            {#if originalUrl}
              <img src={originalUrl} alt="Original {current.name}" data-testid="depth-original" />
            {/if}
          </div>
          <figcaption><span class="caption">Original</span></figcaption>
        </figure>
        <figure class="pane" class:material={depth.compare === 'depth'}>
          <div class="art">
            {#if depth.compare === 'depth'}
              <canvas
                bind:this={mapCanvas}
                class:pending={!shown}
                aria-label="Depth map of {current.name}"
                data-testid="depth-map"
              ></canvas>
            {:else}
              <canvas
                bind:this={reliefCanvas}
                class:pending={!shown}
                aria-label="Relief of {current.name}"
                data-testid="depth-relief"
              ></canvas>
            {/if}
            {#if depth.busy}
              <span class="busy" data-testid="depth-busy"
                ><LoaderCircle size={13} class="spin" />Updating…</span
              >
            {/if}
          </div>
          <figcaption>
            <span class="caption">
              {#if depth.compare === 'depth'}
                Depth map · black burns deepest
              {:else}
                Relief · as carved, lit from the top left
              {/if}
            </span>
          </figcaption>
        </figure>
      </div>
    </section>

    <DepthPanel
      image={current}
      transparent={shown?.transparent ?? false}
      widthMm={sizeMm.w}
      heightMm={sizeMm.h}
    />
  {/if}
</div>

<style>
  .depth {
    flex: 1;
    min-height: 0;
    display: flex;
    background: var(--ol-bg);
  }

  .empty {
    margin: auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    text-align: center;
    color: var(--ol-text-muted);
  }

  .empty p {
    margin: 0;
  }

  .empty-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px;
  }

  .list {
    width: 160px;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 10px 8px;
    overflow-y: auto;
    border-right: 1px solid var(--ol-border);
  }

  .item {
    text-align: left;
    padding: 6px 8px;
    border: 0;
    border-radius: var(--ol-radius-sm);
    background: none;
    color: var(--ol-text);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .item.hidden-object {
    color: var(--ol-text-muted);
  }

  .item[aria-pressed='true'] {
    background: var(--ol-surface-2);
  }

  .stage {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    padding: 12px;
    gap: 10px;
  }

  .stage-head {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .name {
    font-weight: 500;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .stage-head .segmented {
    margin-left: auto;
  }

  .stage-head .segmented button {
    white-space: nowrap;
  }

  .panes {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }

  .pane {
    position: relative;
    margin: 0;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px 12px 8px;
    border: 1px solid var(--ol-border);
    border-radius: var(--ol-radius-md);
    background: var(--ol-surface);
  }

  .art {
    flex: 1;
    min-height: 0;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  /* White is the untouched surface, as on the material. */
  .pane.material {
    background: #fff;
  }

  .pane img,
  .pane canvas {
    max-width: 100%;
    max-height: 100%;
    width: 100%;
    height: 100%;
    object-fit: contain;
  }

  .pane canvas.pending {
    visibility: hidden;
  }

  figcaption {
    display: flex;
    align-items: center;
    min-height: 26px;
    font-size: var(--ol-fs-sm);
    color: var(--ol-text-muted);
  }

  .caption {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .material figcaption,
  .material .busy {
    color: #555;
  }

  .busy {
    position: absolute;
    top: 8px;
    right: 10px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: var(--ol-fs-sm);
    color: var(--ol-text-muted);
  }

  .small {
    font-size: var(--ol-fs-sm);
  }
</style>
