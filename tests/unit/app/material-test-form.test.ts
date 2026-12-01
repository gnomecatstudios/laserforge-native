// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { determinant, pathsBounds } from 'libopenlaser/geometry';
import { createProject, defaultMachineProfile, groupLeaves, laserTypeDefaults } from 'libopenlaser/project';
import type { MachineProfile, TextObject } from 'libopenlaser/project';

// Labels are laid out from an estimate here: no font loading in unit tests.
vi.mock('libopenlaser/fonts', async (original) => ({
  ...(await original<typeof import('libopenlaser/fonts')>()),
  outlineText: vi.fn(async () => null),
}));

const { editor } = await import('$app/state/editor.svelte');
const {
  defaultAxis,
  defaultForm,
  formSpec,
  materialTest,
  placeMaterialTest,
  testParameters,
  TestUnits,
  withAxisParameter,
  withMode,
} = await import('$app/state/material-test.svelte');
const { buildMaterialTest, TEST_GROUP_NAME, TEST_LABEL_LAYER_NAME } = await import('$app/lib/material-test');

const diode = defaultMachineProfile();
const co2 = defaultMachineProfile(laserTypeDefaults('co2'));
const pecker = defaultMachineProfile({ speedUnit: 'depth', controller: 'laserpecker' });
const context = (profile: MachineProfile = diode, system: 'metric' | 'imperial' = 'metric', scan = true) => ({
  profile,
  system,
  scan,
});

afterEach(() => {
  editor.close();
  materialTest.form = null;
});

describe('TestUnits', () => {
  it('shows speeds in the machine’s unit and the chosen system', () => {
    const mms = new TestUnits('mm/s', 'metric');
    expect(mms.text('speed', 6000)).toBe('100');
    expect(mms.format.title('speed')).toBe('Speed (mm/s)');
    expect(mms.format.named('speed', 6000)).toBe('100 mm/s');
    const inches = new TestUnits('mm/min', 'imperial');
    expect(inches.format.title('speed')).toBe('Speed (in/min)');
    expect(inches.format.title('interval')).toBe('Line interval (in)');
    const depth = new TestUnits('depth', 'metric');
    expect(depth.format.title('speed')).toBe('Depth');
    expect(depth.format.named('speed', 2400)).toBe('depth 10');
  });

  it('names power and passes the way a layer row reads them', () => {
    const units = new TestUnits('mm/min', 'metric');
    expect(units.format.title('power')).toBe('Power (%)');
    expect(units.format.named('power', 40)).toBe('40%');
    expect(units.format.named('passes', 1)).toBe('1 pass');
    expect(units.format.named('passes', 3)).toBe('3 passes');
    expect(units.format.title('passes')).toBe('Passes');
    expect(units.format.named('interval', 0.08)).toBe('0.08 mm');
  });

  it('steps through round numbers in the units the user sees', () => {
    const mms = new TestUnits('mm/s', 'metric');
    const values = mms.values({ parameter: 'speed', from: 6000, to: 30000, steps: 5 });
    expect(values.map((v) => mms.text('speed', v))).toEqual(['100', '200', '300', '400', '500']);
    const depth = new TestUnits('depth', 'metric');
    const depths = depth.values({ parameter: 'speed', from: 24000 / 5, to: 24000 / 25, steps: 5 });
    expect(depths.map((v) => depth.text('speed', v))).toEqual(['5', '10', '15', '20', '25']);
  });
});

describe('defaultForm', () => {
  it('starts a diode on power across and speed down, in mm/min', () => {
    const form = defaultForm(context());
    const units = new TestUnits('mm/min', 'metric');
    const spec = formSpec(form, units);
    expect(spec.columns).toEqual({ parameter: 'power', values: [20, 40, 60, 80, 100] });
    expect(spec.rows).toEqual({ parameter: 'speed', values: [1000, 2000, 3000, 4000, 5000] });
    expect(form.labels).toBe(true);
    expect(form.airAssist).toBe(false);
  });

  it('starts a CO₂ laser gentler and faster, in mm/s, with air assist', () => {
    const form = defaultForm(context(co2));
    const units = new TestUnits('mm/s', 'metric');
    const spec = formSpec(form, units);
    expect(spec.columns.values).toEqual([10, 20, 30, 40, 50]);
    expect(spec.rows.values.map((v) => units.text('speed', v))).toEqual(['100', '200', '300', '400', '500']);
    expect(form.airAssist).toBe(true);
  });

  it('uses round inch values on imperial', () => {
    const form = defaultForm(context(diode, 'imperial'));
    const units = new TestUnits('mm/min', 'imperial');
    expect(formSpec(form, units).rows.values.map((v) => units.text('speed', v))).toEqual([
      '40',
      '80',
      '120',
      '160',
      '200',
    ]);
    expect(form.cellWidth).toBeCloseTo(10.16);
  });

  it('tests LaserPecker depth', () => {
    const form = defaultForm(context(pecker, 'metric', false));
    const units = new TestUnits('depth', 'metric');
    expect(formSpec(form, units).rows.values.map((v) => units.text('speed', v))).toEqual([
      '5',
      '10',
      '15',
      '20',
      '25',
    ]);
  });
});

describe('form changes', () => {
  it('offers line interval only for fills on scanning machines', () => {
    expect(testParameters('fill', true)).toContain('interval');
    expect(testParameters('line', true)).not.toContain('interval');
    expect(testParameters('fill', false)).not.toContain('interval');
  });

  it('switching to a cut test brings cutting ranges and drops line interval', () => {
    const c = context();
    const fill = withAxisParameter(defaultForm(c), 'rows', 'interval', c);
    expect(fill.rows.parameter).toBe('interval');
    const line = withMode(fill, 'line', c);
    expect(line.mode).toBe('line');
    expect(line.columns).toEqual(defaultAxis('power', 'line', c));
    expect(line.rows.parameter).not.toBe('interval');
    expect(line.rows.parameter).not.toBe(line.columns.parameter);
    expect(line.base.speed).toBe(300);
  });

  it('picking the other axis’s setting swaps the two axes', () => {
    const c = context();
    const form = { ...defaultForm(c), rows: { ...defaultForm(c).rows, steps: 3 } };
    const swapped = withAxisParameter(form, 'columns', 'speed', c);
    expect(swapped.columns.parameter).toBe('speed');
    expect(swapped.columns.from).toBe(form.rows.from);
    expect(swapped.rows.parameter).toBe('power');
    expect(swapped.rows.steps).toBe(3);
    const passes = withAxisParameter(form, 'columns', 'passes', c);
    expect(passes.columns).toMatchObject({ parameter: 'passes', from: 1, to: 5 });
    expect(passes.rows).toBe(form.rows);
  });
});

describe('placing the test', () => {
  const build = (corner: MachineProfile['originCorner']) => {
    const units = new TestUnits('mm/min', 'metric');
    const test = buildMaterialTest(formSpec(defaultForm(context()), units), units.format, {
      makeId: (() => {
        let n = 0;
        return () => `t${n++}`;
      })(),
    });
    const project = placeMaterialTest(
      createProject(),
      test,
      { width: 400, height: 300, originCorner: corner },
      'g',
    );
    return { test, project };
  };

  it('adds the layers and objects as one group in the middle of the bed', () => {
    const { test, project } = build('bl');
    expect(project.layers).toHaveLength(26);
    expect(project.layers.at(-1)!.name).toBe(TEST_LABEL_LAYER_NAME);
    expect(project.groups).toEqual([expect.objectContaining({ id: 'g', name: TEST_GROUP_NAME })]);
    expect(groupLeaves(project, 'g')).toHaveLength(test.objects.length);
    const squares = project.objects.filter((o) => o.kind === 'vector');
    const b = squares
      .map((o) => pathsBounds(o.kind === 'vector' ? o.paths : [], o.transform)!)
      .reduce((a, r) => ({
        minX: Math.min(a.minX, r.minX),
        minY: Math.min(a.minY, r.minY),
        maxX: Math.max(a.maxX, r.maxX),
        maxY: Math.max(a.maxY, r.maxY),
      }));
    expect(b.minX).toBeGreaterThan(100);
    expect(b.maxX).toBeLessThan(300);
    expect(b.minY).toBeGreaterThan(50);
    expect(b.maxY).toBeLessThan(250);
  });

  it('mirrors the layout on top-homed beds, so it reads upright on screen and material', () => {
    const upright = build('bl').project.objects.find((o): o is TextObject => o.kind === 'text')!;
    const flipped = build('tl').project.objects.find((o): o is TextObject => o.kind === 'text')!;
    expect(determinant(upright.transform)).toBeGreaterThan(0);
    expect(determinant(flipped.transform)).toBeLessThan(0);
  });
});

describe('materialTest.create', () => {
  it('adds the grid as one undo step, selected, and keeps the form for next time', async () => {
    editor.newProject(null);
    materialTest.show(context());
    expect(materialTest.open).toBe(true);
    const form = materialTest.form;
    expect(await materialTest.create(new TestUnits('mm/min', 'metric'))).toBe(true);
    const project = editor.project!;
    expect(project.layers).toHaveLength(26);
    expect(project.objects).toHaveLength(25 + 12);
    expect(editor.selection.size).toBe(project.objects.length);
    expect(materialTest.open).toBe(false);

    editor.undo();
    expect(editor.project!.layers).toHaveLength(0);
    expect(editor.project!.objects).toHaveLength(0);

    materialTest.show(context());
    expect(materialTest.form).toBe(form);
    materialTest.show(context(co2));
    expect(materialTest.form).not.toBe(form);
  });
});
