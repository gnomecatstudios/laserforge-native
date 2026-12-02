<script lang="ts">
  /**
   * Material test: a grid of squares, each burned at its own power, speed, passes or line interval,
   * labelled so the best square can be read off the burned sample.
   */
  import Grid3x3 from '@lucide/svelte/icons/grid-3x3';
  import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
  import Dialog from '$lib/ui/Dialog.svelte';
  import NumberField from '$lib/ui/NumberField.svelte';
  import Toggle from '$lib/ui/Toggle.svelte';
  import { transformRect } from 'libopenlaser/geometry';
  import { laserSources, textPlaceholderSize } from 'libopenlaser/project';
  import type { TextObject, VectorObject } from 'libopenlaser/project';
  import LengthField from '../lib/LengthField.svelte';
  import {
    buildMaterialTest,
    materialTestIssue,
    MAX_TEST_STEPS,
    type MaterialTest,
    type TestParameter,
  } from '../lib/material-test';
  import { CO2_MIN_FIRING_PERCENT, lengthStep, sizeText, speedStep } from '../lib/units';
  import { machine } from '../state/machine.svelte';
  import {
    formSpec,
    materialTest,
    testContext,
    testParameters,
    TestUnits,
    withAxisParameter,
    withMode,
    type AxisForm,
    type TestForm,
  } from '../state/material-test.svelte';
  import { currentBed } from '../state/work-area';

  const context = $derived(testContext());
  const units = $derived(new TestUnits(context.profile.speedUnit, context.system));
  const form = $derived(materialTest.form);
  const parameters = $derived(form ? testParameters(form.mode, context.scan) : []);
  const sources = $derived(laserSources(context.profile));
  const bed = $derived(currentBed());

  const maxRate = $derived(
    machine.limits?.maxRateX && machine.limits?.maxRateY
      ? Math.min(machine.limits.maxRateX, machine.limits.maxRateY)
      : null,
  );

  function update(patch: Partial<TestForm>) {
    if (materialTest.form) materialTest.form = { ...materialTest.form, ...patch };
  }

  function updateAxis(which: 'columns' | 'rows', patch: Partial<AxisForm>) {
    if (materialTest.form)
      materialTest.form = { ...materialTest.form, [which]: { ...materialTest.form[which], ...patch } };
  }

  /** Display limits of a setting, low to high (depth runs the other way round to speed). */
  function limits(parameter: TestParameter): [number, number] {
    if (parameter === 'power') return [0, 100];
    if (parameter === 'passes') return [1, 100];
    if (parameter === 'interval') return [units.toDisplay('interval', 0.01), units.toDisplay('interval', 10)];
    const a = units.toDisplay('speed', 1);
    const b = units.toDisplay('speed', maxRate ?? 60000);
    return [Math.min(a, b), Math.max(a, b)];
  }

  function step(parameter: TestParameter): number {
    if (parameter === 'speed') return speedStep(context.profile.speedUnit, context.system);
    if (parameter === 'interval') return lengthStep(0.01, context.system);
    return parameter === 'power' ? 5 : 1;
  }

  /** A stored value as its field shows it, rounded like the field. */
  const shown = (parameter: TestParameter, value: number) =>
    Number(units.toDisplay(parameter, value).toFixed(units.decimals(parameter)));

  const spec = $derived(form ? formSpec(form, units) : null);
  const issue = $derived(spec ? materialTestIssue(spec) : null);
  /** What the user will make, laid out from estimated label sizes; null when it cannot be built. */
  const built = $derived.by((): MaterialTest | null => {
    if (!spec || issue) return null;
    let n = 0;
    return buildMaterialTest(spec, units.format, { makeId: () => `preview-${n++}` });
  });
  const size = $derived.by(() => {
    const b = built?.bounds;
    return b ? { width: b.maxX - b.minX, height: b.maxY - b.minY } : null;
  });
  const tooBig = $derived(!!size && (size.width > bed.width + 1e-6 || size.height > bed.height + 1e-6));
  const squares = $derived(spec ? spec.columns.values.length * spec.rows.values.length : 0);

  /** Every speed and power the test burns at, labels included. */
  const burns = $derived.by(() => {
    if (!built) return [];
    return built.layers.filter((l) => built.objects.some((o) => o.layerId === l.id));
  });
  const fastest = $derived(Math.max(0, ...burns.map((l) => l.speed)));
  const weakest = $derived(Math.min(100, ...burns.map((l) => l.power)));
  const tooFast = $derived(maxRate !== null && fastest > maxRate + 1e-6);
  const weakForTube = $derived(context.profile.laserType === 'co2' && weakest < CO2_MIN_FIRING_PERCENT);

  // The miniature: squares shaded by how hard they burn, labels where they will go. Y-up to SVG.
  const view = $derived.by(() => {
    const b = built?.bounds;
    if (!b) return null;
    const pad = Math.max(b.maxX - b.minX, b.maxY - b.minY) * 0.04;
    return {
      b,
      box: `${b.minX - pad} ${-b.maxY - pad} ${b.maxX - b.minX + 2 * pad} ${b.maxY - b.minY + 2 * pad}`,
    };
  });
  const cells = $derived(
    (built?.objects.filter((o): o is VectorObject => o.kind === 'vector') ?? []).map((o) => ({
      id: o.id,
      x: o.transform[4],
      y: -(o.transform[5] + (form?.cellHeight ?? 0)),
      color: built!.layers.find((l) => l.id === o.layerId)?.color ?? 'currentColor',
    })),
  );
  const labels = $derived(
    (built?.objects.filter((o): o is TextObject => o.kind === 'text') ?? []).map((t) => {
      // Centre of the estimated text block, after the label's transform.
      const { width, height } = textPlaceholderSize(t);
      const r = transformRect(t.transform, { minX: 0, minY: 0, maxX: width, maxY: height });
      const x = (r.minX + r.maxX) / 2;
      const y = -(r.minY + r.maxY) / 2;
      return { id: t.id, text: t.text, x, y, size: t.fontSize, turned: Math.abs(t.transform[1]) > 0.5 };
    }),
  );
</script>

<Dialog
  bind:open={materialTest.open}
  title="Material test"
  description="Burn a grid of squares at different settings, then pick the best one."
  width={860}
  testid="material-test-dialog"
>
  {#if form}
    <div class="layout">
      <div class="body">
        <div class="segmented" role="group" aria-label="Test">
          <button
            type="button"
            aria-pressed={form.mode === 'fill'}
            onclick={() => (materialTest.form = withMode(form, 'fill', context))}
            data-testid="test-mode-fill">Engrave (fill)</button
          >
          <button
            type="button"
            aria-pressed={form.mode === 'line'}
            onclick={() => (materialTest.form = withMode(form, 'line', context))}
            data-testid="test-mode-line">Cut or score (line)</button
          >
        </div>

        <div class="axes">
          {#each [{ key: 'columns', title: 'Across the top' }, { key: 'rows', title: 'Down the side' }] as const as { key, title } (key)}
            {@const axis = form[key]}
            {@const [lo, hi] = limits(axis.parameter)}
            <fieldset class="axis" data-testid="test-axis-{key}">
              <legend>{title}</legend>
              <div class="axis-row">
                <label class="field">
                  Setting
                  <select
                    class="input"
                    value={axis.parameter}
                    onchange={(e) =>
                      (materialTest.form = withAxisParameter(
                        form,
                        key,
                        (e.currentTarget as HTMLSelectElement).value as TestParameter,
                        context,
                      ))}
                    data-testid="test-{key}-parameter"
                  >
                    {#each parameters as p (p)}<option value={p}>{units.label(p)}</option>{/each}
                  </select>
                </label>
                <NumberField
                  label="From"
                  unit={units.unit(axis.parameter)}
                  decimals={units.decimals(axis.parameter)}
                  min={lo}
                  max={hi}
                  step={step(axis.parameter)}
                  value={shown(axis.parameter, axis.from)}
                  onchange={(v) => updateAxis(key, { from: units.fromDisplay(axis.parameter, v) })}
                  testid="test-{key}-from"
                />
                <NumberField
                  label="To"
                  unit={units.unit(axis.parameter)}
                  decimals={units.decimals(axis.parameter)}
                  min={lo}
                  max={hi}
                  step={step(axis.parameter)}
                  value={shown(axis.parameter, axis.to)}
                  onchange={(v) => updateAxis(key, { to: units.fromDisplay(axis.parameter, v) })}
                  testid="test-{key}-to"
                />
                <NumberField
                  label="Steps"
                  min={1}
                  max={MAX_TEST_STEPS}
                  value={axis.steps}
                  onchange={(v) => updateAxis(key, { steps: v })}
                  testid="test-{key}-steps"
                />
              </div>
            </fieldset>
          {/each}
        </div>

        {#if parameters.some((p) => p !== form.columns.parameter && p !== form.rows.parameter)}
          <fieldset class="group">
            <legend>Every square</legend>
            <div class="grid">
              {#each parameters.filter((p) => p !== form.columns.parameter && p !== form.rows.parameter) as p (p)}
                {@const [lo, hi] = limits(p)}
                <NumberField
                  label={units.label(p)}
                  unit={units.unit(p)}
                  decimals={units.decimals(p)}
                  min={lo}
                  max={hi}
                  step={step(p)}
                  value={shown(p, form.base[p])}
                  onchange={(v) => update({ base: { ...form.base, [p]: units.fromDisplay(p, v) } })}
                  testid="test-base-{p}"
                />
              {/each}
            </div>
            {#if sources.length > 1}
              <div class="field">
                Laser
                <div class="segmented" role="group" aria-label="Laser">
                  {#each sources as source (source.id)}
                    <button
                      type="button"
                      aria-pressed={(form.laserSourceId ?? sources[0].id) === source.id}
                      title="{source.wavelength} nm"
                      onclick={() => update({ laserSourceId: source.id })}>{source.label}</button
                    >
                  {/each}
                </div>
              </div>
            {/if}
            {#if context.profile.supportsAirAssist}
              <Toggle
                label="Air assist"
                checked={form.airAssist}
                onchange={(v) => update({ airAssist: v })}
              />
            {/if}
          </fieldset>
        {/if}

        <fieldset class="group">
          <legend>Squares</legend>
          <div class="row3">
            <LengthField
              label="Width"
              min={1}
              max={200}
              decimals={1}
              value={form.cellWidth}
              onchange={(v) => update({ cellWidth: v })}
              testid="test-cell-width"
            />
            <LengthField
              label="Height"
              min={1}
              max={200}
              decimals={1}
              value={form.cellHeight}
              onchange={(v) => update({ cellHeight: v })}
              testid="test-cell-height"
            />
            <LengthField
              label="Gap"
              min={0}
              max={50}
              decimals={1}
              value={form.gap}
              onchange={(v) => update({ gap: v })}
              testid="test-cell-gap"
            />
          </div>
        </fieldset>

        <fieldset class="group">
          <legend>
            <Toggle
              label="Labels"
              checked={form.labels}
              onchange={(v) => update({ labels: v })}
              testid="test-labels"
              hint="Engrave each square's settings along the top and left"
            />
          </legend>
          {#if form.labels}
            {@const [lo, hi] = limits('speed')}
            <div class="row3">
              <LengthField
                label="Text size"
                min={1}
                max={20}
                decimals={1}
                value={form.labelSize}
                onchange={(v) => update({ labelSize: v })}
                testid="test-label-size"
              />
              <NumberField
                label={units.label('speed')}
                unit={units.unit('speed')}
                decimals={units.decimals('speed')}
                min={lo}
                max={hi}
                step={step('speed')}
                value={shown('speed', form.labelSpeed)}
                onchange={(v) => update({ labelSpeed: units.fromDisplay('speed', v) })}
                testid="test-label-speed"
              />
              <NumberField
                label="Power"
                unit="%"
                min={0}
                max={100}
                step={5}
                value={form.labelPower}
                onchange={(v) => update({ labelPower: v })}
                testid="test-label-power"
              />
            </div>
          {/if}
        </fieldset>
      </div>
      <aside class="summary">
        {#if view}
          <svg class="mini" viewBox={view.box} aria-hidden="true" data-testid="test-preview">
            {#each cells as cell (cell.id)}
              <rect
                x={cell.x}
                y={cell.y}
                width={form.cellWidth}
                height={form.cellHeight}
                fill={form.mode === 'fill' ? cell.color : 'none'}
                stroke={cell.color}
                stroke-width={Math.max(form.cellWidth, form.cellHeight) * 0.06}
              />
            {/each}
            {#each labels as label (label.id)}
              <text
                x={label.x}
                y={label.y}
                font-size={label.size}
                text-anchor="middle"
                dominant-baseline="central"
                transform={label.turned ? `rotate(-90 ${label.x} ${label.y})` : undefined}>{label.text}</text
              >
            {/each}
          </svg>
        {/if}
        <div class="facts">
          <p class="headline" data-testid="test-summary">
            {squares}
            {squares === 1 ? 'square' : 'squares'}, each on its own layer{form.labels
              ? ', plus a label layer'
              : ''}
          </p>
          {#if size}
            <p class="muted mono" data-testid="test-size">
              {sizeText(size.width, size.height, context.system)}
            </p>
          {/if}
          {#if issue}
            <p class="warn" role="alert">{issue}</p>
          {:else if tooBig}
            <p class="warn" role="alert" data-testid="test-too-big">
              Larger than the {sizeText(bed.width, bed.height, context.system, 0)} work area. Use fewer or smaller
              squares.
            </p>
          {/if}
          {#if tooFast && maxRate}
            <p class="note">
              Some speeds are above the machine's max rate of {units.text('speed', maxRate)}
              {units.unit('speed')}; it will run those slower.
            </p>
          {/if}
          {#if weakForTube}
            <p class="note">CO₂ tubes rarely fire below {CO2_MIN_FIRING_PERCENT}%.</p>
          {/if}
          <p class="muted">
            It lands in the middle of the bed as one group. Move it onto scrap, then frame and run it.
          </p>
        </div>
      </aside>
    </div>
  {/if}
  {#snippet footer()}
    <button
      type="button"
      class="btn ghost"
      onclick={() => materialTest.reset(context)}
      title="Back to the starting settings for this machine"
    >
      <RotateCcw size={16} />Reset
    </button>
    <span class="spacer"></span>
    <button type="button" class="btn" onclick={() => (materialTest.open = false)}>Cancel</button>
    <button
      type="button"
      class="btn start"
      disabled={!built || !!issue || tooBig || materialTest.busy}
      onclick={() => void materialTest.create(units)}
      data-testid="test-create"
    >
      <Grid3x3 size={16} />Add test grid
    </button>
  {/snippet}
</Dialog>

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .axes {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .axis-row {
    display: grid;
    grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr) minmax(0, 1fr) minmax(0, 0.7fr);
    gap: 10px;
    align-items: end;
  }

  fieldset {
    margin: 0;
    padding: 10px 12px 12px;
    border: 1px solid var(--ol-border);
    border-radius: var(--ol-radius-md);
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
  }

  legend {
    padding: 0 4px;
    font-size: var(--ol-fs-xs);
    color: var(--ol-text-muted);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .row3 {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
  }

  .layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 230px;
    gap: 16px;
    align-items: start;
  }

  .summary {
    position: sticky;
    top: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .mini {
    width: 100%;
    aspect-ratio: 1;
    flex-shrink: 0;
    border-radius: var(--ol-radius-md);
    border: 1px solid var(--ol-border);
    background: var(--ol-bed);
    fill: var(--ol-text-muted);
    font-family: var(--ol-font);
  }

  .facts {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  p {
    margin: 0;
    font-size: var(--ol-fs-sm);
  }

  .headline {
    font-weight: 500;
  }

  .muted {
    color: var(--ol-text-muted);
  }

  .warn {
    color: var(--ol-signal-text);
  }

  .note {
    color: var(--ol-hold);
  }

  .spacer {
    flex: 1;
  }
</style>
