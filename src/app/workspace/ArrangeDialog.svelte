<script lang="ts">
  import { onDestroy } from 'svelte';
  import Dialog from '$lib/ui/Dialog.svelte';
  import NumberField from '$lib/ui/NumberField.svelte';
  import LengthField from '../lib/LengthField.svelte';
  import { isReference, outsideBed, setObjectTransforms } from 'libopenlaser/project';
  import type { Project } from 'libopenlaser/project';
  import { arrangement } from '../state/arrange.svelte';
  import { editor } from '../state/editor.svelte';
  import { canvas } from '../state/canvas.svelte';
  import { currentBed } from '../state/work-area';
  import { yGrowsDown } from '../canvas/viewport';
  import type { ArrangeSettings, ArrangeResult, ArrangeMode } from '../lib/arrange';

  const bed = currentBed();
  let settings = $state<ArrangeSettings>({
    mode: arrangement.mode,
    width: bed.width,
    height: bed.height,
    gap: 2,
    margin: 2,
    rotate: true,
    increment: 90,
    grain: 'unrestricted',
    angles: [0, 90, 180, 270],
    preserveGroups: true,
    respectLocked: true,
    holeNesting: false,
    rows: 0,
    columns: 0,
    radius: Math.min(bed.width, bed.height) / 3,
    startAngle: 0,
    sweep: 360,
    rotateAlongCircle: false,
  });
  let worker: Worker | null = null;
  let result = $state<ArrangeResult | null>(null);
  let busy = $state(false),
    progress = $state(0),
    error = $state(''),
    acceptPartial = $state(false);
  let baseline: Project | null = null;
  let signature = '';
  /**
   * The finished preview is being looked at on the canvas. The dialog steps aside for a small bar
   * over the bed, because its overlay and body would otherwise hide the very layout it previews.
   */
  let reviewing = $state(false);
  const title = $derived(arrangement.nesting ? 'Auto Nest' : 'Smart Arrange');
  /** Layouts pack from the origin corner, so the bar takes the far edge of the bed. */
  const reviewAtBottom = yGrowsDown(bed);
  /** At the top it sits below the canvas's "outside the work area" warning when that shows. */
  const belowWarning = $derived(
    reviewing &&
      !reviewAtBottom &&
      !!editor.project &&
      outsideBed(
        editor.project.objects.filter((o) => !isReference(o)),
        bed,
      ).length > 0,
  );
  let angleInput = $state('0, 90, 180, 270');
  const holeEligible = $derived(
    !!editor.project?.jobSettings.optimizeOrder &&
      new Set(editor.project?.objects.filter((o) => editor.selection.has(o.id)).map((o) => o.layerId))
        .size === 1 &&
      editor.project?.objects
        .filter((o) => editor.selection.has(o.id))
        .every(
          (o) =>
            o.kind !== 'image' && editor.project?.layers.find((l) => l.id === o.layerId)?.mode === 'line',
        ),
  );
  const validPreview = $derived(
    result && signature === JSON.stringify(settings) && editor.project === baseline,
  );
  $effect(() => {
    if (!validPreview) canvas.layoutPreview = [];
  });
  function cancelWork() {
    worker?.terminate();
    worker = null;
    busy = false;
  }
  function close() {
    cancelWork();
    canvas.layoutPreview = [];
    reviewing = false;
    arrangement.open = false;
  }
  /** Keyboard focus follows the preview out of the dialog, once the dialog has handed it back. */
  function focusOnShow(node: HTMLElement) {
    const frame = requestAnimationFrame(() => node.focus());
    return { destroy: () => cancelAnimationFrame(frame) };
  }
  /** Back to the settings, keeping the preview so it can still be applied. */
  function adjust() {
    cancelWork();
    reviewing = false;
  }
  function onkeydown(event: KeyboardEvent) {
    // Escape steps back to the settings; one more closes the dialog as usual.
    if (!reviewing || event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault();
    adjust();
  }
  onDestroy(() => {
    cancelWork();
    canvas.layoutPreview = [];
  });
  function preview() {
    cancelWork();
    result = null;
    error = '';
    acceptPartial = false;
    canvas.layoutPreview = [];
    // Run from the canvas bar, a check that fails sends its message back to the dialog.
    if (!editor.project) {
      reviewing = false;
      return;
    }
    if (settings.width > bed.width || settings.height > bed.height) {
      error = 'Material dimensions exceed the active machine work area.';
      reviewing = false;
      return;
    }
    if (settings.holeNesting && !holeEligible) {
      error = 'Hole nesting requires one line layer and enabled inner-before-outer job optimization.';
      reviewing = false;
      return;
    }
    baseline = editor.project;
    signature = JSON.stringify(settings);
    busy = true;
    progress = 0;
    worker = new Worker(new URL('../../lib/workers/arrange.worker.ts', import.meta.url), { type: 'module' });
    worker.onerror = () => {
      error = 'The arrangement worker failed. The original design is unchanged.';
      reviewing = false;
      cancelWork();
    };
    worker.onmessage = (event) => {
      if ('progress' in event.data) {
        progress = event.data.progress;
        return;
      }
      if (event.data.error) error = event.data.error;
      else {
        result = event.data.result;
        const transforms = new Map(result!.transforms);
        canvas.layoutPreview = baseline!.objects
          .filter((o) => transforms.has(o.id))
          .map((o) => ({ ...o, transform: transforms.get(o.id)! }));
      }
      // A layout to look at moves the dialog out of its way; an error or nothing placed stays in it.
      reviewing = !error && !!result?.transforms.length;
      cancelWork();
    };
    worker.postMessage({
      project: $state.snapshot(baseline),
      ids: [...editor.selection],
      settings: $state.snapshot(settings),
      scope: editor.groupScope,
    });
  }
  const applicable = $derived(
    !busy && !!validPreview && !!result?.transforms.length && (!result.unplaced.length || acceptPartial),
  );
  function summary(r: ArrangeResult): string {
    return `${r.placed.length} placed · ${r.unplaced.length} unplaced · ${r.utilization.toFixed(1)}% utilization`;
  }
  function apply() {
    if (!applicable || !result) return;
    editor.sealHistory();
    editor.commit((p) => setObjectTransforms(p, new Map(result!.transforms)));
    close();
  }
</script>

<svelte:window {onkeydown} />

<Dialog open={!reviewing} {title} onclose={close} width={600}>
  <div class="settings">
    <label
      >Arrangement mode<select class="input" aria-label="Arrangement mode" bind:value={settings.mode}>
        {#each [{ id: 'automatic', label: 'Automatic contextual arrangement' }, { id: 'horizontal', label: 'Horizontal' }, { id: 'vertical', label: 'Vertical' }, { id: 'grid', label: 'Grid' }, { id: 'circle', label: 'Circular' }, { id: 'staggered', label: 'Staggered packing' }, { id: 'contour', label: 'Contour nesting' }] as mode (mode.id)}<option
            value={mode.id as ArrangeMode}>{mode.label}</option
          >{/each}
      </select></label
    >
    <div class="fields">
      <LengthField
        label="Material width"
        min={1}
        max={bed.width}
        value={settings.width}
        onchange={(v) => (settings.width = v)}
      />
      <LengthField
        label="Material height"
        min={1}
        max={bed.height}
        value={settings.height}
        onchange={(v) => (settings.height = v)}
      />
      <LengthField
        label="Minimum spacing"
        min={0}
        decimals={2}
        value={settings.gap}
        onchange={(v) => (settings.gap = v)}
      />
      <LengthField
        label="Edge margin"
        min={0}
        decimals={2}
        value={settings.margin}
        onchange={(v) => (settings.margin = v)}
      />
      {#if settings.mode === 'grid' || settings.mode === 'staggered'}
        <NumberField
          label="Rows (0 = auto)"
          min={0}
          value={settings.rows}
          onchange={(v) => (settings.rows = v)}
        />
        <NumberField
          label="Columns (0 = auto)"
          min={0}
          value={settings.columns}
          onchange={(v) => (settings.columns = v)}
        />
      {/if}
      {#if settings.mode === 'circle'}
        <LengthField
          label="Circle radius"
          min={0}
          value={settings.radius}
          onchange={(v) => (settings.radius = v)}
        />
        <NumberField
          label="Starting angle"
          unit="°"
          value={settings.startAngle}
          onchange={(v) => (settings.startAngle = v)}
        />
        <NumberField
          label="Total arc angle"
          unit="°"
          min={-360}
          max={360}
          value={settings.sweep}
          onchange={(v) => (settings.sweep = v)}
        />
      {/if}
    </div>
    {#if settings.mode === 'circle'}<label
        ><input type="checkbox" bind:checked={settings.rotateAlongCircle} /> Rotate along circle</label
      >{/if}
    <label><input type="checkbox" bind:checked={settings.rotate} /> Allow automatic rotation</label>
    {#if settings.rotate}
      <label
        >Grain direction<select class="input" aria-label="Grain direction" bind:value={settings.grain}>
          <option value="unrestricted">Unrestricted</option><option value="horizontal">Horizontal</option
          ><option value="vertical">Vertical</option><option value="fixed">Fixed orientation</option><option
            value="custom">User-defined angles</option
          >
        </select></label
      >
      {#if settings.grain === 'custom'}<label
          >Allowed angles<input
            class="input"
            aria-label="Allowed angles"
            bind:value={angleInput}
            oninput={() => (settings.angles = angleInput.split(',').map((v) => Number(v.trim())))}
          /></label
        >
      {:else if settings.grain === 'unrestricted'}<NumberField
          label="Rotation increment"
          unit="°"
          min={5}
          max={360}
          value={settings.increment}
          onchange={(v) => (settings.increment = v)}
        />{/if}
    {/if}
    <label><input type="checkbox" bind:checked={settings.preserveGroups} /> Preserve group layouts</label>
    <label><input type="checkbox" bind:checked={settings.respectLocked} /> Respect locked objects</label>
    {#if arrangement.nesting}
      <label
        ><input type="checkbox" disabled={!holeEligible} bind:checked={settings.holeNesting} /> Nest in verified
        cutouts</label
      >
      {#if !holeEligible}<p>
          Cutout nesting requires one line layer with optimized inner-before-outer cutting enabled.
        </p>{/if}
    {/if}
    {#if busy}<p role="status">Finding valid placements… {Math.round(progress * 100)}%</p>
      <button type="button" class="btn" onclick={cancelWork}>Stop optimization</button>{/if}
    {#if error}<p role="alert">{error}</p>{/if}
    {#if result}
      <p role="status">{summary(result)}</p>
      <p>
        Material: {result.materialArea.toFixed(1)} mm² · Occupied: {result.occupiedArea.toFixed(1)} mm² · Remaining:
        {result.remainingArea.toFixed(1)} mm². Occupied area uses the union of placed manufacturing footprints;
        overlapping artwork in a group is counted once. Stationary obstacles are excluded from this figure.
      </p>
      {#each result.warnings as warning (warning)}<p>{warning}</p>{/each}
      {#if result.unplaced.length}
        <p role="alert">
          Insufficient space or optimization limit. Unplaced objects remain at their original positions: {result.unplaced
            .map(
              (id) =>
                editor.project?.groups?.find((g) => g.id === id)?.name ??
                editor.project?.objects.find((o) => o.id === id)?.name ??
                id,
            )
            .join(', ')}.
        </p>
        <label><input type="checkbox" bind:checked={acceptPartial} /> Accept partial placement</label>
      {/if}
      {#if !validPreview}<p role="alert">The design or settings changed. Regenerate the preview.</p>{/if}
    {/if}
    <p>
      Preview leaves the original design unchanged. This bounded heuristic does not guarantee an optimal
      layout.
    </p>
  </div>
  {#snippet footer()}
    <button type="button" class="btn" onclick={close}>Cancel</button>
    {#if validPreview && result?.transforms.length}
      <button type="button" class="btn" onclick={() => (reviewing = true)}>Show on canvas</button>
    {/if}
    <button type="button" class="btn" onclick={preview} disabled={busy}>Preview</button>
    <button type="button" class="btn start" onclick={apply} disabled={!applicable}>Apply</button>
  {/snippet}
</Dialog>

{#if reviewing}
  <div
    class="review"
    class:bottom={reviewAtBottom}
    class:below-warning={belowWarning}
    role="dialog"
    aria-modal="false"
    aria-label="{title} preview"
    tabindex="-1"
    data-testid="arrange-review"
    use:focusOnShow
  >
    <div class="review-text">
      {#if busy}
        <p role="status">Finding valid placements… {Math.round(progress * 100)}%</p>
      {:else if result}
        <p role="status" class="review-title"><strong>{title} preview</strong> · {summary(result)}</p>
        {#each result.warnings as warning (warning)}<p>{warning}</p>{/each}
        {#if result.unplaced.length}
          <p role="alert">
            {result.unplaced.length === 1 ? '1 object does' : `${result.unplaced.length} objects do`} not fit and
            would stay where {result.unplaced.length === 1 ? 'it is' : 'they are'}.
          </p>
          <label><input type="checkbox" bind:checked={acceptPartial} /> Accept partial placement</label>
        {/if}
        {#if !validPreview}<p role="alert">The design changed. Preview again to see the new layout.</p>{/if}
      {/if}
    </div>
    <div class="review-actions">
      {#if busy}
        <button type="button" class="btn small" onclick={adjust}>Stop optimization</button>
      {:else}
        <button type="button" class="btn small" onclick={adjust}>Adjust settings</button>
        {#if !validPreview}
          <button type="button" class="btn small" onclick={preview}>Preview again</button>
        {/if}
        <button type="button" class="btn small" onclick={close}>Cancel</button>
        <button type="button" class="btn small start" onclick={apply} disabled={!applicable}>Apply</button>
      {/if}
    </div>
  </div>
{/if}

<style>
  .settings {
    display: grid;
    gap: 12px;
  }
  .fields {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
  }
  p {
    margin: 0;
    color: var(--ol-text-muted);
    font-size: var(--ol-fs-sm);
  }
  label {
    display: grid;
    gap: 4px;
  }
  label:has(input[type='checkbox']) {
    display: flex;
    align-items: center;
  }
  /* Rendered inside the canvas host: a slim bar over the bed, clear of the zoom controls. */
  .review {
    position: absolute;
    left: 50%;
    top: 12px;
    transform: translateX(-50%);
    z-index: 4;
    width: max-content;
    max-width: min(720px, calc(100% - 24px));
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 16px;
    padding: 8px 8px 8px 14px;
    border: 1px solid var(--ol-border);
    border-radius: var(--ol-radius-md);
    background: var(--ol-surface);
    color: var(--ol-text);
    box-shadow: var(--ol-shadow-pop);
    outline: none;
  }
  .review.below-warning {
    top: 60px;
  }
  /* Above the zoom controls, which hold the bottom-right corner. */
  .review.bottom {
    top: auto;
    bottom: 72px;
  }
  .review-text {
    flex: 1 1 260px;
    display: grid;
    gap: 4px;
    min-width: 0;
  }
  .review-title {
    color: var(--ol-text);
  }
  .review-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-left: auto;
  }
</style>
