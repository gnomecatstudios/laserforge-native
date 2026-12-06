<script lang="ts">
  /**
   * The Shadow Box view's side panel, top to bottom: the depth split (with the model's download or
   * the paint-by-hand fallback), the stack of layers, the hand tools, how sheets are cut, the box
   * itself, and Make layers and Export, which stay in view below the scrolling settings.
   */
  import Wand from '@lucide/svelte/icons/wand-sparkles';
  import Lasso from '@lucide/svelte/icons/lasso';
  import Brush from '@lucide/svelte/icons/brush';
  import Eraser from '@lucide/svelte/icons/eraser';
  import Hand from '@lucide/svelte/icons/hand';
  import Download from '@lucide/svelte/icons/download';
  import FileUp from '@lucide/svelte/icons/file-up';
  import Paintbrush from '@lucide/svelte/icons/paintbrush';
  import LoaderCircle from '@lucide/svelte/icons/loader-circle';
  import Layers from '@lucide/svelte/icons/layers';
  import Sparkles from '@lucide/svelte/icons/sparkles';
  import NumberField from '$lib/ui/NumberField.svelte';
  import Toggle from '$lib/ui/Toggle.svelte';
  import { boxIssues, stackDepth, type BoxSettings } from 'libopenlaser/shadowbox';
  import { editor } from '../state/editor.svelte';
  import { preferences } from '../state/preferences.svelte';
  import { fromLength, lengthDecimals, lengthLabel, lengthStep, lengthUnit, toLength } from '../lib/units';
  import { DEPTH_MODEL } from './depth-model';
  import { makeLayers, making } from './actions.svelte';
  import { bedPlan, exportBedLayout, exportSheetJobs, liveSheets } from './export';
  import { autoBridges } from './build';
  import { workingCrop } from './render';
  import { MANUAL, shadowSession as s, type Tool } from './session.svelte';
  import DepthTrack from './DepthTrack.svelte';
  import StackList from './StackList.svelte';

  const system = $derived(preferences.value.units);
  const TOOLS: Array<{ id: Tool; label: string; hint: string; icon: typeof Wand }> = [
    {
      id: 'wand',
      label: 'Wand',
      hint: 'Click a subject to select it by color and depth (Shift adds, Alt takes away)',
      icon: Wand,
    },
    {
      id: 'lasso',
      label: 'Lasso',
      hint: 'Draw around an area to select it (Shift adds, Alt takes away)',
      icon: Lasso,
    },
    {
      id: 'brush',
      label: 'Brush',
      hint: 'Paint the selection, or with none, paint the chosen layer',
      icon: Brush,
    },
    { id: 'erase', label: 'Eraser', hint: 'Take paint off the selection or the chosen layer', icon: Eraser },
    { id: 'pan', label: 'Hand', hint: 'Drag to move around; scroll to zoom', icon: Hand },
  ];

  let modelInput = $state<HTMLInputElement | null>(null);
  let focalName = $state('');
  let bridging = $state(false);

  const pendingCount = $derived.by(() => {
    void s.version;
    return s.pendingCount();
  });
  const target = $derived(s.piece(s.target));
  const issues = $derived(boxIssues(s.box));
  const sheetsInBox = $derived(s.pieces.length + (s.box.backPanel ? 1 : 0));
  const depthMm = $derived(stackDepth(s.box, sheetsInBox));
  const made = $derived(
    !!editor.project?.shadowBox &&
      editor.project.shadowBox.photoAssetId === s.assetId &&
      liveSheets(editor.project).length > 0,
  );
  const plan = $derived(made && editor.project ? bedPlan(editor.project) : null);

  function setLength(key: keyof BoxSettings, value: number) {
    s.setBox({ [key]: fromLength(value, system) } as Partial<BoxSettings>);
  }

  async function bridgeChosen() {
    if (!s.target) return;
    bridging = true;
    try {
      const crop = workingCrop(s);
      const { bridges } = await autoBridges(s, s.target, crop);
      s.setBridges(s.target, [...s.bridges.filter((b) => b.pieceId === s.target), ...bridges]);
    } finally {
      bridging = false;
    }
  }

  function makeFocal() {
    s.addFocal(focalName);
    focalName = '';
  }

  const mb = (bytes: number) => `${Math.round(bytes / 1_000_000)} MB`;
</script>

{#snippet length(label: string, key: keyof BoxSettings, min: number, testid: string, hint?: string)}
  <NumberField
    {label}
    value={toLength(s.box[key] as number, system)}
    unit={lengthUnit(system)}
    min={toLength(min, system)}
    step={lengthStep(1, system)}
    decimals={lengthDecimals(1, system)}
    compact
    {hint}
    {testid}
    onchange={(v) => setLength(key, v)}
  />
{/snippet}

<aside class="panel" aria-label="Shadow box settings" data-testid="shadowbox-panel">
  <div class="scroll">
    <section class="first" aria-labelledby="sb-depth">
      <h3 id="sb-depth"><span class="num">1</span>Depth zones</h3>
      {#if s.status === 'loading'}
        <p class="lead status"><LoaderCircle size={14} class="spin" />Reading the photo…</p>
      {:else if s.status === 'model'}
        <p class="lead">
          To split the photo by depth, Laser Forge estimates depth on this computer with
          {DEPTH_MODEL.label} ({mb(DEPTH_MODEL.bytes)}, {DEPTH_MODEL.license}). It downloads once and then
          works offline. Your photo never leaves this computer.
        </p>
        <button
          type="button"
          class="btn start"
          onclick={() => void s.download()}
          data-testid="shadowbox-download-model"
        >
          <Download size={15} />Download the model
        </button>
        <button
          type="button"
          class="btn"
          onclick={() => modelInput?.click()}
          data-testid="shadowbox-load-model"
        >
          <FileUp size={15} />Load model file…
        </button>
        <button
          type="button"
          class="btn ghost"
          onclick={() => s.paintByHand()}
          data-testid="shadowbox-paint-by-hand"
        >
          <Paintbrush size={15} />Paint the zones by hand
        </button>
      {:else if s.status === 'downloading'}
        <p class="lead status"><LoaderCircle size={14} class="spin" />Downloading the depth model…</p>
        <progress max="1" value={s.progress} aria-label="Model download"></progress>
      {:else if s.status === 'estimating'}
        <p class="lead status" data-testid="shadowbox-estimating">
          <LoaderCircle size={14} class="spin" />Estimating depth (a few seconds)…
        </p>
      {:else if s.status === 'error'}
        <p class="lead warn">{s.error}</p>
      {:else if s.ready}
        {#if s.model === MANUAL}
          <p class="lead">
            Every area starts in the Background. Paint the Midground and Foreground with the brush.
          </p>
          <button
            type="button"
            class="btn small"
            onclick={() => void s.addDepth()}
            data-testid="shadowbox-add-depth"
          >
            <Sparkles size={14} />Split by depth instead
          </button>
        {:else}
          <DepthTrack />
          <button type="button" class="btn small ghost align-start" onclick={() => s.autoCutoffs()}
            >Auto split</button
          >
        {/if}
        {#if s.note}<p class="hint" data-testid="shadowbox-note">{s.note}</p>{/if}
      {/if}
      {#if s.error && s.status !== 'error'}<p class="lead warn" role="alert">{s.error}</p>{/if}
      <input
        bind:this={modelInput}
        type="file"
        accept=".onnx"
        hidden
        onchange={(e) => {
          const file = (e.currentTarget as HTMLInputElement).files?.[0];
          if (file) void s.loadModel(file);
          (e.currentTarget as HTMLInputElement).value = '';
        }}
        data-testid="shadowbox-model-file"
      />
    </section>

    {#if s.ready}
      <section class="step" aria-labelledby="sb-layers">
        <h3 id="sb-layers"><span class="num">2</span>Layers</h3>
        <StackList />
        <p class="hint">
          Click a layer to paint it and see it in Layer view. Double-click a name to rename it.
        </p>
      </section>

      <section class="step" aria-labelledby="sb-tools">
        <h3 id="sb-tools"><span class="num">3</span>Focal points and fixes</h3>
        <div class="segmented fill" role="radiogroup" aria-label="Tool">
          {#each TOOLS as tool (tool.id)}
            <button
              type="button"
              role="radio"
              aria-checked={s.tool === tool.id}
              aria-label={tool.label}
              title={tool.hint}
              onclick={() => {
                s.tool = tool.id;
                if (s.stage !== 'zones') s.stage = 'zones';
              }}
              data-testid="shadowbox-tool-{tool.id}"><tool.icon size={15} /></button
            >
          {/each}
        </div>
        <p class="hint">{TOOLS.find((t) => t.id === s.tool)?.hint}.</p>
        {#if s.tool === 'wand'}
          <NumberField
            label="Tolerance"
            value={s.wand.tolerance}
            min={1}
            max={100}
            compact
            onchange={(v) => (s.wand = { ...s.wand, tolerance: v })}
            testid="shadowbox-wand-tolerance"
          />
          <NumberField
            label="Depth counts"
            value={Math.round(s.wand.depthWeight * 100)}
            unit="%"
            min={0}
            max={100}
            compact
            hint="How much depth counts against color: high picks out a subject standing in front of a similar background"
            onchange={(v) => (s.wand = { ...s.wand, depthWeight: v / 100 })}
            testid="shadowbox-wand-depth"
          />
          <Toggle
            label="Connected area only"
            checked={s.wand.contiguous}
            onchange={(on) => (s.wand = { ...s.wand, contiguous: on })}
          />
        {:else if s.tool === 'brush' || s.tool === 'erase'}
          <NumberField
            label="Brush size"
            value={s.brush}
            unit="px"
            min={1}
            max={400}
            compact
            onchange={(v) => (s.brush = Math.round(v))}
            testid="shadowbox-brush-size"
          />
          <p class="hint">Painting: <strong>{s.brushTarget}</strong></p>
        {/if}
        {#if s.pending}
          <div class="pending" data-testid="shadowbox-pending">
            <p class="lead">{pendingCount.toLocaleString('en-US')} pixels selected.</p>
            <div class="row">
              <input
                class="text"
                placeholder="Name, e.g. Deer"
                bind:value={focalName}
                onkeydown={(e) => e.key === 'Enter' && makeFocal()}
                aria-label="Focal point name"
                data-testid="shadowbox-focal-name"
              />
              <button
                type="button"
                class="btn small start"
                onclick={makeFocal}
                data-testid="shadowbox-make-focal"
              >
                Make focal point
              </button>
            </div>
            <div class="row">
              {#if target}
                <button
                  type="button"
                  class="btn small"
                  onclick={() => s.applyPending(target.key)}
                  data-testid="shadowbox-move-to-target">Move to {target.name}</button
                >
              {/if}
              <button type="button" class="btn small ghost" onclick={() => s.clearPending()}>Clear</button>
            </div>
          </div>
        {/if}
      </section>

      <section class="step" aria-labelledby="sb-cut">
        <h3 id="sb-cut"><span class="num">4</span>Cut outlines</h3>
        <NumberField
          label="Threshold"
          value={s.cut.threshold}
          min={1}
          max={254}
          compact
          hint="Where a soft edge is cut: higher keeps more material"
          onchange={(v, live) => s.setCut({ threshold: Math.round(v) }, live)}
          testid="shadowbox-threshold"
        />
        <NumberField
          label="Smoothing"
          value={s.cut.smoothing}
          min={0}
          max={100}
          compact
          onchange={(v, live) => s.setCut({ smoothing: Math.round(v) }, live)}
          testid="shadowbox-smoothing"
        />
        <NumberField
          label="Smallest shape"
          value={s.cut.minShape}
          unit="mm²"
          min={0}
          max={500}
          decimals={1}
          compact
          hint="Shapes and holes smaller than this are not cut"
          onchange={(v, live) => s.setCut({ minShape: v }, live)}
          testid="shadowbox-min-shape"
        />
        <Toggle
          label="Bridge floating parts"
          checked={s.cut.autoBridge}
          hint="Tie parts that would fall out to the rest of their sheet when the layers are made. Off: they are only flagged."
          onchange={(on) => s.setCut({ autoBridge: on })}
          testid="shadowbox-auto-bridge"
        />
        {@render length('Bridge width', 'bridgeWidth', 0.5, 'shadowbox-bridge-width')}
        {@render length(
          'Thinnest part',
          'minFeature',
          0.2,
          'shadowbox-min-feature',
          'Narrower parts are flagged as fragile in Layer view',
        )}
        <Toggle
          label="Fill behind"
          checked={s.box.fillBehind}
          hint="Each sheet also continues under the sheets in front of it: sturdier sheets, no gaps showing between layers. Off: each sheet holds only its own part."
          onchange={(on) => s.setBox({ fillBehind: on })}
          testid="shadowbox-fill-behind"
        />
        {#if target}
          <div class="row">
            <button
              type="button"
              class="btn small"
              disabled={bridging}
              onclick={() => void bridgeChosen()}
              data-testid="shadowbox-bridge-now">Bridge {target.name} now</button
            >
            {#if s.bridges.some((b) => b.pieceId === target.key)}
              <button type="button" class="btn small ghost" onclick={() => s.setBridges(target.key, [])}
                >Clear bridges</button
              >
            {/if}
          </div>
        {/if}
      </section>

      <section class="step" aria-labelledby="sb-box">
        <h3 id="sb-box"><span class="num">5</span>Box</h3>
        {@render length('Width', 'width', 30, 'shadowbox-width', 'Finished outer size')}
        {#if s.box.lockAspect}
          <p class="hint">Height {lengthLabel(s.box.height, system)}, following the photo.</p>
        {:else}
          {@render length('Height', 'height', 30, 'shadowbox-height')}
        {/if}
        <Toggle
          label="Height follows the photo"
          checked={s.box.lockAspect}
          hint="Off: the photo is cropped to fill the window"
          onchange={(on) => s.setBox({ lockAspect: on })}
        />
        {@render length(
          'Frame width',
          'frameWidth',
          0,
          'shadowbox-frame',
          'The border every sheet shares, so they line up',
        )}
        {@render length('Material thickness', 'thickness', 0.5, 'shadowbox-thickness')}
        <Toggle
          label="Corner alignment holes"
          checked={s.box.holes}
          onchange={(on) => s.setBox({ holes: on })}
          testid="shadowbox-holes"
        />
        {#if s.box.holes}{@render length('Hole diameter', 'holeDiameter', 1, 'shadowbox-hole')}{/if}
        <Toggle
          label="Solid back panel"
          checked={s.box.backPanel}
          onchange={(on) => s.setBox({ backPanel: on })}
          testid="shadowbox-back"
        />
        <Toggle
          label="Spacer frames"
          checked={s.box.spacers}
          hint="Frame-only sheets between the layers, to space them apart"
          onchange={(on) => s.setBox({ spacers: on })}
          testid="shadowbox-spacers"
        />
        <Toggle
          label="Engrave layer numbers"
          checked={s.box.numbers}
          hint="A small number in the frame of each sheet, engraved before it is cut"
          onchange={(on) => s.setBox({ numbers: on })}
          testid="shadowbox-numbers"
        />
        {#if s.box.numbers}{@render length(
            'Number height',
            'numberHeight',
            1,
            'shadowbox-number-height',
          )}{/if}
        <p class="hint">
          {sheetsInBox} sheets{s.box.spacers && sheetsInBox > 1 ? ` and ${sheetsInBox - 1} spacers` : ''},
          about
          {lengthLabel(depthMm, system)} deep.
        </p>
        {#each issues as issue (issue)}<p class="lead warn">{issue}</p>{/each}
      </section>
    {/if}
  </div>

  {#if s.ready}
    <div class="foot">
      {#if making.busy}
        <p class="lead status" data-testid="shadowbox-making">
          <LoaderCircle size={14} class="spin" />Tracing {making.name} ({making.done + 1} of {making.total})…
        </p>
      {/if}
      <button
        type="button"
        class="btn start go"
        disabled={making.busy || issues.length > 0}
        onclick={() => void makeLayers()}
        data-testid="shadowbox-make-layers"
      >
        <Layers size={15} />{made ? 'Update layers' : 'Make layers'}
      </button>
      {#if made && editor.project}
        <div class="row">
          <button
            type="button"
            class="btn small"
            onclick={() => editor.project && void exportSheetJobs(editor.project)}
            title="One job per sheet, numbered back to front, in a ZIP"
            data-testid="shadowbox-export-jobs"
          >
            Export each sheet
          </button>
          <button
            type="button"
            class="btn small"
            onclick={() => editor.project && void exportBedLayout(editor.project)}
            title="Every sheet laid out on the bed to save material, one job per bed"
            data-testid="shadowbox-export-bed"
          >
            Export on the bed
          </button>
        </div>
        {#if plan}
          <p class="hint" data-testid="shadowbox-bed-plan">
            {#if plan.layout.perBed === 0}
              A sheet is bigger than the bed.
            {:else}
              {plan.order.length} sheets, {plan.layout.perBed} per bed{plan.layout.rotated ? ', turned' : ''}:
              {plan.layout.beds.length}
              {plan.layout.beds.length === 1 ? 'bed' : 'beds'} of material.
            {/if}
          </p>
        {/if}
      {/if}
    </div>
  {/if}
</aside>

<style>
  .panel {
    width: 280px;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    min-height: 0;
    border-left: 1px solid var(--ol-border);
    background: var(--ol-surface);
  }

  .scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 14px;
  }

  section {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .step {
    padding-top: 14px;
    border-top: 1px solid var(--ol-border);
  }

  h3 {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0;
    font-size: var(--ol-fs-md);
  }

  .num {
    display: inline-grid;
    place-items: center;
    width: 18px;
    height: 18px;
    flex-shrink: 0;
    border-radius: 50%;
    background: var(--ol-surface-2);
    border: 1px solid var(--ol-border);
    font-size: var(--ol-fs-xs);
    font-weight: 600;
    color: var(--ol-text-2);
  }

  .lead {
    margin: 0;
    font-size: var(--ol-fs-sm);
    color: var(--ol-text-2);
  }

  .hint {
    margin: 0;
    font-size: var(--ol-fs-xs);
    color: var(--ol-text-muted);
  }

  .status {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .warn {
    color: var(--ol-hold);
  }

  progress {
    width: 100%;
  }

  .segmented.fill {
    display: flex;
  }

  .segmented.fill button {
    flex: 1;
    justify-content: center;
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .align-start {
    align-self: flex-start;
  }

  .pending {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px;
    border-radius: var(--ol-radius-sm);
    border: 1px solid var(--ol-border);
    background: var(--ol-bg);
  }

  .text {
    flex: 1;
    min-width: 0;
  }

  .foot {
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 14px 14px;
    border-top: 1px solid var(--ol-border);
    background: var(--ol-surface);
  }

  .go {
    justify-content: center;
  }
</style>
