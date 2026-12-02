import { describe, expect, it } from 'vitest';
import { compileJob } from 'libopenlaser/cam';
import { apply, pathsBounds } from 'libopenlaser/geometry';
import { createProject, defaultMachineProfile, rectanglePath } from 'libopenlaser/project';
import type { TextObject, VectorObject } from 'libopenlaser/project';
import {
  buildMaterialTest,
  burnColor,
  burnEnergy,
  cellSettings,
  materialTestIssue,
  materialTestLabels,
  stepValues,
  TEST_LABEL_LAYER_NAME,
  type LabelOutline,
  type MaterialTestSpec,
  type TestFormat,
} from '$app/lib/material-test';

const format: TestFormat = {
  value: (p, v) => (p === 'interval' ? v.toFixed(2) : String(Math.round(v))),
  named: (p, v) =>
    p === 'power' ? `${v}%` : p === 'speed' ? `${v} mm/min` : p === 'passes' ? `${v}×` : `${v} mm`,
  title: (p) =>
    ({ power: 'Power (%)', speed: 'Speed (mm/min)', passes: 'Passes', interval: 'Interval (mm)' })[p],
};

function spec(partial: Partial<MaterialTestSpec> = {}): MaterialTestSpec {
  return {
    mode: 'fill',
    columns: { parameter: 'power', values: [20, 60, 100] },
    rows: { parameter: 'speed', values: [1000, 3000] },
    base: { speed: 2000, power: 50, passes: 1, interval: 0.1 },
    cell: { width: 10, height: 8, gap: 2 },
    labels: { size: 4, speed: 3000, power: 30 },
    airAssist: false,
    ...partial,
  };
}

let next = 0;
const makeId = () => `id${next++}`;

/** A stand-in outline: one box as wide as the text is long, 3 mm tall, sitting 0.5 mm up. */
function fakeOutline(text: string): LabelOutline {
  const box = rectanglePath(text.length * 2, 3);
  const shifted = {
    ...box,
    start: { x: box.start.x, y: box.start.y + 0.5 },
    segments: box.segments.map((s) => ({ ...s, to: { x: s.to.x, y: s.to.y + 0.5 } })),
  } as typeof box;
  return { paths: [shifted], blockHeight: 4.8, outlineVersion: 99 };
}

function outlinesFor(s: MaterialTestSpec): Map<string, LabelOutline> {
  return new Map(materialTestLabels(s, format).map((t) => [t, fakeOutline(t)]));
}

const squares = (objects: unknown[]) =>
  objects.filter((o): o is VectorObject => (o as VectorObject).kind === 'vector');
const texts = (objects: unknown[]) =>
  objects.filter((o): o is TextObject => (o as TextObject).kind === 'text');

describe('stepValues', () => {
  it('spaces values evenly from the first to the last', () => {
    expect(stepValues(20, 100, 5)).toEqual([20, 40, 60, 80, 100]);
    expect(stepValues(5000, 1000, 5)).toEqual([5000, 4000, 3000, 2000, 1000]);
    expect(stepValues(10, 20, 4, 1)).toEqual([10, 13.3, 16.7, 20]);
  });

  it('gives the first value for one step, and drops values that round together', () => {
    expect(stepValues(40, 90, 1)).toEqual([40]);
    expect(stepValues(1, 3, 5)).toEqual([1, 2, 3]);
    expect(stepValues(50, 50, 4)).toEqual([50]);
  });

  it('never gives more than ten values', () => {
    expect(stepValues(1, 100, 40)).toHaveLength(10);
  });
});

describe('buildMaterialTest', () => {
  it('puts every square on its own layer with that square’s settings', () => {
    const s = spec();
    const test = buildMaterialTest(s, format, { makeId, outlines: outlinesFor(s) });
    const cells = squares(test.objects);
    expect(cells).toHaveLength(6);
    const cellLayers = test.layers.filter((l) => l.name !== TEST_LABEL_LAYER_NAME);
    expect(cellLayers).toHaveLength(6);
    expect(new Set(cells.map((o) => o.layerId)).size).toBe(6);
    // Row by row: power across, speed down.
    expect(cellLayers.map((l) => [l.power, l.speed])).toEqual([
      [20, 1000],
      [60, 1000],
      [100, 1000],
      [20, 3000],
      [60, 3000],
      [100, 3000],
    ]);
    for (const l of cellLayers) {
      expect(l.mode).toBe('fill');
      expect(l.passes).toBe(1);
      expect(l.fill?.interval).toBe(0.1);
      expect(l.output).toBe(true);
    }
    expect(cellLayers[0].name).toBe('20% · 1000 mm/min');
  });

  it('lays the squares out on the grid, first row at the top', () => {
    const s = spec();
    const test = buildMaterialTest(s, format, { makeId, outlines: outlinesFor(s) });
    const cells = squares(test.objects);
    const corner = (o: VectorObject) => apply(o.transform, { x: 0, y: 0 });
    expect(corner(cells[0])).toEqual({ x: 0, y: 10 });
    expect(corner(cells[2])).toEqual({ x: 24, y: 10 });
    expect(corner(cells[3])).toEqual({ x: 0, y: 0 });
    const b = pathsBounds(cells[5].paths, cells[5].transform)!;
    expect(b.maxX).toBeCloseTo(34);
    expect(b.maxY).toBeCloseTo(8);
  });

  it('labels each column above and each row to the left, with both axis titles', () => {
    const s = spec();
    const test = buildMaterialTest(s, format, { makeId, outlines: outlinesFor(s) });
    const labels = texts(test.objects);
    expect(labels.map((t) => t.text).sort()).toEqual(
      ['100', '1000', '20', '3000', '60', 'Power (%)', 'Speed (mm/min)'].sort(),
    );
    const labelLayer = test.layers.find((l) => l.name === TEST_LABEL_LAYER_NAME)!;
    expect(test.layers.at(-1)).toBe(labelLayer);
    expect(labelLayer).toMatchObject({ mode: 'fill', speed: 3000, power: 30 });
    expect(labels.every((t) => t.layerId === labelLayer.id)).toBe(true);
    // Outlines made ahead are kept, so the labels need no second outline pass.
    expect(labels.every((t) => t.paths.length === 1 && t.outlineVersion === 99)).toBe(true);

    const ink = (t: TextObject) => pathsBounds(t.paths, t.transform)!;
    const byText = (text: string) => ink(labels.find((t) => t.text === text)!);
    // "60" is centred over the middle column (x 12..22) and sits above the grid (top at y 18).
    const sixty = byText('60');
    expect((sixty.minX + sixty.maxX) / 2).toBeCloseTo(17);
    expect(sixty.minY).toBeGreaterThan(18);
    // "3000" is right-aligned left of the bottom row, centred on its height.
    const slow = byText('3000');
    expect(slow.maxX).toBeLessThan(0);
    expect((slow.minY + slow.maxY) / 2).toBeCloseTo(4);
    // The column title is above the column labels; the row title is turned to read upward.
    expect(byText('Power (%)').minY).toBeGreaterThan(sixty.maxY);
    const rowTitle = labels.find((t) => t.text === 'Speed (mm/min)')!;
    expect(rowTitle.transform[1]).toBeCloseTo(1);
    expect(ink(rowTitle).maxX).toBeLessThan(slow.minX);

    for (const t of labels) {
      const b = ink(t);
      expect(b.minX).toBeGreaterThanOrEqual(test.bounds.minX - 1e-6);
      expect(b.maxY).toBeLessThanOrEqual(test.bounds.maxY + 1e-6);
    }
  });

  it('lays labels out from an estimate when their outlines are not ready', () => {
    const test = buildMaterialTest(spec(), format, { makeId });
    const labels = texts(test.objects);
    expect(labels).toHaveLength(7);
    expect(labels.every((t) => t.paths.length === 0 && t.outlineVersion === undefined)).toBe(true);
    expect(test.bounds.minX).toBeLessThan(0);
  });

  it('leaves the labels out when asked', () => {
    const test = buildMaterialTest(spec({ labels: null }), format, { makeId });
    expect(texts(test.objects)).toHaveLength(0);
    expect(test.layers.some((l) => l.name === TEST_LABEL_LAYER_NAME)).toBe(false);
    expect(test.bounds).toEqual({ minX: 0, minY: 0, maxX: 34, maxY: 18 });
  });

  it('tests cuts as line layers, and can vary passes and line interval', () => {
    const line = buildMaterialTest(
      spec({ mode: 'line', columns: { parameter: 'passes', values: [1, 2, 3] }, labels: null }),
      format,
      { makeId },
    );
    expect(line.layers.every((l) => l.mode === 'line' && l.fill === undefined)).toBe(true);
    expect(line.layers.map((l) => l.passes)).toEqual([1, 2, 3, 1, 2, 3]);
    expect(line.layers.every((l) => l.power === 50)).toBe(true);

    const fill = buildMaterialTest(
      spec({ rows: { parameter: 'interval', values: [0.05, 0.2] }, labels: null }),
      format,
      { makeId },
    );
    expect(fill.layers.map((l) => l.fill?.interval)).toEqual([0.05, 0.05, 0.05, 0.2, 0.2, 0.2]);
    expect(fill.layers.every((l) => l.speed === 2000)).toBe(true);
  });

  it('carries the laser and air assist to every layer', () => {
    const test = buildMaterialTest(spec({ laserSourceId: 'ir', airAssist: true }), format, { makeId });
    expect(test.layers.every((l) => l.laserSourceId === 'ir' && l.airAssist)).toBe(true);
  });

  it('shades squares from light to dark as the burn gets harder', () => {
    const test = buildMaterialTest(spec({ labels: null }), format, { makeId });
    const [gentlest, , hardest] = [test.layers[3], test.layers[1], test.layers[2]];
    // Lowest power at the highest speed burns lightest; full power at the slowest speed darkest.
    expect(gentlest.color).toBe(burnColor(0));
    expect(hardest.color).toBe(burnColor(1));
    expect(burnColor(0)).toBe('#F2B33D');
    expect(burnColor(0.5)).toBe('#C0392B');
    expect(burnColor(1)).toBe('#6B2E1A');
  });

  it('compiles into a job that burns every square at its own power', () => {
    const s = spec({ labels: null });
    const test = buildMaterialTest(s, format, { makeId });
    const project = { ...createProject(), layers: test.layers, objects: test.objects };
    const job = compileJob({ project, profile: defaultMachineProfile(), assets: new Map() });
    expect(job.layerStarts).toHaveLength(6);
    const gcode = job.gcode.join('\n');
    // maxS 1000: 20%, 60% and 100% power.
    for (const power of ['S200', 'S600', 'S1000']) expect(gcode).toContain(power);
  });

  it('refuses specs it cannot build', () => {
    expect(materialTestIssue(spec())).toBeNull();
    expect(materialTestIssue(spec({ rows: { parameter: 'power', values: [10] } }))).toMatch(/different/);
    expect(materialTestIssue(spec({ mode: 'line', rows: { parameter: 'interval', values: [0.1] } }))).toMatch(
      /fill/,
    );
    expect(materialTestIssue(spec({ rows: { parameter: 'speed', values: [] } }))).toMatch(/at least one/);
    expect(materialTestIssue(spec({ cell: { width: 0, height: 5, gap: 1 } }))).toMatch(/size/);
    expect(() =>
      buildMaterialTest(spec({ cell: { width: 0, height: 5, gap: 1 } }), format, { makeId }),
    ).toThrow();
  });

  it('settings of one square combine the base with both axes', () => {
    const s = spec({ base: { speed: 2000, power: 50, passes: 2, interval: 0.1 } });
    expect(cellSettings(s, 1, 2)).toEqual({ speed: 3000, power: 100, passes: 2, interval: 0.1 });
    expect(burnEnergy('fill', cellSettings(s, 0, 2))).toBeGreaterThan(
      burnEnergy('fill', cellSettings(s, 1, 0)),
    );
  });
});
