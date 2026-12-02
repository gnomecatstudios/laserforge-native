/**
 * The Material test dialog: its settings, kept for the session, the units they are shown in, and
 * adding the grid to the project as one undo step.
 *
 * The form holds stored units (mm/min, %, passes, mm) like every layer does. Axis steps are worked
 * out in the units the user sees, so the labels read 100, 200, 300 mm/s rather than 99.99.
 */
import { DEFAULT_TEXT_FONT, outlineText, TEXT_OUTLINE_VERSION } from 'libopenlaser/fonts';
import { multiply } from 'libopenlaser/geometry';
import { addLayer, addObjects, createGroup, makeId, removeLayer } from 'libopenlaser/project';
import type { Id, MachineProfile, Project } from 'libopenlaser/project';
import { toast } from '$lib/ui/toasts.svelte';
import { reportError } from '$lib/ui/errors';
import {
  buildMaterialTest,
  materialTestLabels,
  stepValues,
  TEST_GROUP_NAME,
  type LabelOutline,
  type MaterialTest,
  type MaterialTestSpec,
  type TestFormat,
  type TestMode,
  type TestParameter,
  type TestSettings,
} from '../lib/material-test';
import { placeCentered } from '../lib/placement';
import {
  fromLength,
  lengthDecimals,
  lengthUnit,
  speedDecimals,
  speedFromUnit,
  speedToUnit,
  speedUnitLabel,
  toLength,
  type UnitSystem,
} from '../lib/units';
import { activeAdapter } from '../machines/registry';
import { editor } from './editor.svelte';
import { preferences } from './preferences.svelte';
import { profiles } from './profiles.svelte';
import { currentBed } from './work-area';

export interface AxisForm {
  parameter: TestParameter;
  /** Stored units. */
  from: number;
  to: number;
  steps: number;
}

export interface TestForm {
  mode: TestMode;
  columns: AxisForm;
  rows: AxisForm;
  /** Stored units, for the settings no axis changes. */
  base: TestSettings;
  /** mm. */
  cellWidth: number;
  cellHeight: number;
  gap: number;
  labels: boolean;
  /** mm. */
  labelSize: number;
  /** mm/min. */
  labelSpeed: number;
  labelPower: number;
  airAssist: boolean;
  laserSourceId?: Id;
}

/** What the user's machine and preferences change about the form. */
export interface TestContext {
  profile: MachineProfile;
  system: UnitSystem;
  /** False on machines that draw one bitmap themselves: they have no line interval to test. */
  scan: boolean;
}

/** How each setting is shown, typed and labelled in the user's units. */
export class TestUnits {
  constructor(
    readonly speedUnit: MachineProfile['speedUnit'],
    readonly system: UnitSystem,
  ) {}

  toDisplay(parameter: TestParameter, value: number): number {
    if (parameter === 'speed') return speedToUnit(value, this.speedUnit, this.system);
    if (parameter === 'interval') return toLength(value, this.system);
    return value;
  }

  fromDisplay(parameter: TestParameter, value: number): number {
    if (parameter === 'speed') return speedFromUnit(value, this.speedUnit, this.system);
    if (parameter === 'interval') return fromLength(value, this.system);
    return value;
  }

  decimals(parameter: TestParameter): number {
    if (parameter === 'speed') return speedDecimals(this.speedUnit, this.system);
    if (parameter === 'interval') return lengthDecimals(2, this.system);
    return 0;
  }

  /** The unit a field shows; empty for passes and depth. */
  unit(parameter: TestParameter): string {
    if (parameter === 'speed')
      return this.speedUnit === 'depth' ? '' : speedUnitLabel(this.speedUnit, this.system);
    if (parameter === 'power') return '%';
    if (parameter === 'interval') return lengthUnit(this.system);
    return '';
  }

  label(parameter: TestParameter): string {
    if (parameter === 'speed') return this.speedUnit === 'depth' ? 'Depth' : 'Speed';
    return { power: 'Power', passes: 'Passes', interval: 'Line interval' }[parameter];
  }

  /** A stored value as the user reads it, trailing zeros dropped: "300", "12.5", "0.08". */
  text(parameter: TestParameter, value: number): string {
    return String(Number(this.toDisplay(parameter, value).toFixed(this.decimals(parameter))));
  }

  get format(): TestFormat {
    return {
      value: (p, v) => this.text(p, v),
      named: (p, v) => {
        const text = this.text(p, v);
        if (p === 'power') return `${text}%`;
        if (p === 'passes') return `${text} ${text === '1' ? 'pass' : 'passes'}`;
        if (p === 'speed' && this.speedUnit === 'depth') return `depth ${text}`;
        return `${text} ${this.unit(p)}`;
      },
      title: (p) => (this.unit(p) ? `${this.label(p)} (${this.unit(p)})` : this.label(p)),
    };
  }

  /** The axis values in stored units, evenly spaced in the units the user sees. */
  values(axis: AxisForm): number[] {
    const d = this.decimals(axis.parameter);
    return stepValues(
      this.toDisplay(axis.parameter, axis.from),
      this.toDisplay(axis.parameter, axis.to),
      axis.steps,
      d,
    ).map((v) => this.fromDisplay(axis.parameter, v));
  }
}

type SpeedKey = 'mm/min' | 'mm/s' | 'in/min' | 'in/s' | 'depth';

/** Starting speeds, in the units they are shown in: a range to test, a fixed speed, and for labels. */
const SPEEDS: Record<
  SpeedKey,
  Record<TestMode, { range: [number, number]; base: number }> & { label: number }
> = {
  'mm/min': {
    fill: { range: [1000, 5000], base: 3000 },
    line: { range: [100, 500], base: 300 },
    label: 3000,
  },
  'mm/s': { fill: { range: [100, 500], base: 300 }, line: { range: [5, 25], base: 15 }, label: 300 },
  'in/min': { fill: { range: [40, 200], base: 120 }, line: { range: [4, 20], base: 12 }, label: 120 },
  'in/s': { fill: { range: [4, 20], base: 12 }, line: { range: [0.2, 1], base: 0.6 }, label: 12 },
  depth: { fill: { range: [5, 25], base: 10 }, line: { range: [10, 50], base: 20 }, label: 5 },
};

/** Starting powers in percent. CO₂ tubes are strong and need less; diodes need more. */
const POWERS: Record<
  MachineProfile['laserType'],
  Record<TestMode, { range: [number, number]; base: number }> & { label: number }
> = {
  diode: { fill: { range: [20, 100], base: 50 }, line: { range: [60, 100], base: 100 }, label: 30 },
  co2: { fill: { range: [10, 50], base: 30 }, line: { range: [20, 60], base: 50 }, label: 15 },
};

function speedKey(context: TestContext): SpeedKey {
  const unit = context.profile.speedUnit;
  return unit === 'depth' ? 'depth' : (speedUnitLabel(unit, context.system) as SpeedKey);
}

/** A sensible range for `parameter` in a `mode` test on this machine, in stored units. */
export function defaultAxis(parameter: TestParameter, mode: TestMode, context: TestContext): AxisForm {
  const units = new TestUnits(context.profile.speedUnit, context.system);
  const stored = (from: number, to: number): AxisForm => ({
    parameter,
    from: units.fromDisplay(parameter, from),
    to: units.fromDisplay(parameter, to),
    steps: 5,
  });
  if (parameter === 'speed') return stored(...SPEEDS[speedKey(context)][mode].range);
  if (parameter === 'power') return stored(...POWERS[context.profile.laserType][mode].range);
  if (parameter === 'passes') return stored(1, 5);
  return context.system === 'imperial' ? stored(0.002, 0.01) : stored(0.05, 0.25);
}

/** The settings a new test starts from on this machine. */
export function defaultForm(context: TestContext, mode: TestMode = 'fill'): TestForm {
  const units = new TestUnits(context.profile.speedUnit, context.system);
  const speeds = SPEEDS[speedKey(context)];
  const powers = POWERS[context.profile.laserType];
  const imperial = context.system === 'imperial';
  return {
    mode,
    columns: defaultAxis('power', mode, context),
    rows: defaultAxis('speed', mode, context),
    base: {
      speed: units.fromDisplay('speed', speeds[mode].base),
      power: powers[mode].base,
      passes: 1,
      interval: imperial ? fromLength(0.004, 'imperial') : 0.1,
    },
    // Round inch sizes on imperial: 0.4 in squares, 0.1 in apart, 0.16 in labels.
    cellWidth: imperial ? 10.16 : 10,
    cellHeight: imperial ? 10.16 : 10,
    gap: imperial ? 2.54 : 2,
    labels: true,
    labelSize: imperial ? 4.064 : 4,
    labelSpeed: units.fromDisplay('speed', speeds.label),
    labelPower: powers.label,
    airAssist: context.profile.supportsAirAssist,
  };
}

/** The parameters a test can step through: line interval only for fills on scanning machines. */
export function testParameters(mode: TestMode, scan: boolean): TestParameter[] {
  return mode === 'fill' && scan ? ['power', 'speed', 'passes', 'interval'] : ['power', 'speed', 'passes'];
}

/** The form after switching test mode: ranges suited to the new mode, other choices kept. */
export function withMode(form: TestForm, mode: TestMode, context: TestContext): TestForm {
  if (form.mode === mode) return form;
  const fresh = defaultForm(context, mode);
  const allowed = testParameters(mode, context.scan);
  const pick = (axis: AxisForm, fallback: AxisForm) =>
    allowed.includes(axis.parameter) ? defaultAxis(axis.parameter, mode, context) : fallback;
  let columns = pick(form.columns, fresh.columns);
  let rows = pick(form.rows, fresh.rows);
  if (columns.parameter === rows.parameter) [columns, rows] = [fresh.columns, fresh.rows];
  return {
    ...form,
    mode,
    columns: { ...columns, steps: form.columns.steps },
    rows: { ...rows, steps: form.rows.steps },
    base: fresh.base,
  };
}

/**
 * The form with one axis set to step through `parameter`. If the other axis already does, the two
 * swap, so both axes always change different settings.
 */
export function withAxisParameter(
  form: TestForm,
  which: 'columns' | 'rows',
  parameter: TestParameter,
  context: TestContext,
): TestForm {
  const axis = form[which];
  if (axis.parameter === parameter) return form;
  const otherKey = which === 'columns' ? 'rows' : 'columns';
  const other = form[otherKey];
  const next: AxisForm = { ...defaultAxis(parameter, form.mode, context), steps: axis.steps };
  if (other.parameter !== parameter) return { ...form, [which]: next };
  return { ...form, [which]: { ...other, steps: axis.steps }, [otherKey]: { ...axis, steps: other.steps } };
}

/** The spec the form describes. */
export function formSpec(form: TestForm, units: TestUnits): MaterialTestSpec {
  return {
    mode: form.mode,
    columns: { parameter: form.columns.parameter, values: units.values(form.columns) },
    rows: { parameter: form.rows.parameter, values: units.values(form.rows) },
    base: form.base,
    cell: { width: form.cellWidth, height: form.cellHeight, gap: form.gap },
    labels: form.labels ? { size: form.labelSize, speed: form.labelSpeed, power: form.labelPower } : null,
    ...(form.laserSourceId ? { laserSourceId: form.laserSourceId } : {}),
    airAssist: form.airAssist,
  };
}

/** Outlines for the labels in the default font, made ahead so labels centre on their squares. */
async function labelOutlines(texts: string[], size: number): Promise<Map<string, LabelOutline>> {
  const outlines = new Map<string, LabelOutline>();
  await Promise.all(
    texts.map(async (text) => {
      try {
        const outline = await outlineText({
          text,
          fontFamily: DEFAULT_TEXT_FONT.family,
          fontSize: size,
          fontWeight: DEFAULT_TEXT_FONT.weight,
          italic: false,
          align: 'left',
          lineHeight: 1.2,
          letterSpacing: 0,
        });
        if (outline)
          outlines.set(text, {
            paths: outline.paths,
            blockHeight: outline.height,
            outlineVersion: TEXT_OUTLINE_VERSION,
            ...(outline.missing?.length ? { missingGlyphs: outline.missing } : {}),
          });
      } catch {
        // Laid out from an estimate instead, and outlined once the font loads.
      }
    }),
  );
  return outlines;
}

/** Adds the built test to the project centred on the bed, upright on screen, as one group. */
export function placeMaterialTest(
  project: Project,
  test: MaterialTest,
  bed: ReturnType<typeof currentBed>,
  groupId: Id,
): Project {
  const place = placeCentered(bed, test.bounds);
  const objects = test.objects.map((o) => ({ ...o, transform: multiply(place, o.transform) }));
  const withLayers = test.layers.reduce((p, layer) => addLayer(p, layer), project);
  return createGroup(
    addObjects(withLayers, objects),
    objects.map((o) => o.id),
    groupId,
    TEST_GROUP_NAME,
    null,
  );
}

class MaterialTestDialog {
  open = $state(false);
  /** Kept between openings in this session; null until first opened. */
  form = $state<TestForm | null>(null);
  busy = $state(false);
  /** The machine and units the form was set up for: a different one starts the form afresh. */
  private context = '';

  show(context: TestContext): void {
    const key = JSON.stringify([
      context.profile.speedUnit,
      context.profile.laserType,
      context.system,
      context.scan,
    ]);
    if (!this.form || key !== this.context) this.form = defaultForm(context);
    this.context = key;
    this.open = true;
  }

  reset(context: TestContext): void {
    this.form = defaultForm(context, this.form?.mode);
  }

  /** Builds the grid and adds it to the open project. */
  async create(units: TestUnits): Promise<boolean> {
    const form = this.form;
    if (!form || !editor.project || this.busy) return false;
    this.busy = true;
    try {
      const spec = formSpec(form, units);
      const texts = spec.labels ? materialTestLabels(spec, units.format) : [];
      const outlines = spec.labels
        ? await labelOutlines(texts, spec.labels.size)
        : new Map<string, LabelOutline>();
      if (!editor.project) return false;
      const test = buildMaterialTest(spec, units.format, { makeId, outlines });
      const groupId = makeId();
      const bed = currentBed();
      editor.sealHistory();
      editor.commit((p) => placeMaterialTest(p, test, bed, groupId));
      editor.sealHistory();
      editor.view = 'design';
      editor.tool = 'select';
      editor.select(test.objects.map((o) => o.id));
      editor.activeLayerId = test.layers[0].id;
      this.open = false;
      const squares = spec.columns.values.length * spec.rows.values.length;
      const labelLayer = spec.labels ? test.layers.at(-1) : undefined;
      if (labelLayer && outlines.size < texts.length) {
        // Offline before the font was ever fetched: text that has no outlines blocks the job.
        toast.warning(
          'The label font could not load, so the labels cannot burn yet. Go online once, or remove the labels to run the squares alone.',
          {
            duration: 0,
            action: {
              label: 'Remove labels',
              run: () => {
                editor.sealHistory();
                editor.commit((p) => removeLayer(p, labelLayer.id));
                editor.sealHistory();
              },
            },
          },
        );
      } else toast.info(`Added a ${squares}-square material test. Each square has its own layer.`);
      return true;
    } catch (error) {
      reportError(error, 'Material test');
      return false;
    } finally {
      this.busy = false;
    }
  }
}

export const materialTest = new MaterialTestDialog();

/** The active machine and preferences, as the form sees them. */
export function testContext(): TestContext {
  return {
    profile: profiles.active,
    system: preferences.value.units,
    scan: activeAdapter().capabilities.scanSettings,
  };
}

/** Opens the Material test dialog for the open project. */
export function openMaterialTest(): void {
  if (editor.project) materialTest.show(testContext());
}
