import { describe, expect, it } from 'vitest';
import { createProject, defaultLayer, removeUnusedAssets } from 'libopenlaser/project';
import type { Asset, ImageObject, Layer, Project, VectorObject } from 'libopenlaser/project';
import {
  DEFAULT_BOX_SETTINGS,
  DEFAULT_CUT_SETTINGS,
  windowRect,
  type BoxSettings,
} from 'libopenlaser/shadowbox';
import { translation, type PathData } from 'libopenlaser/geometry';
import { NUMBERS_LAYER_NAME, numberCenters, placeShadowBox, type PlaceInput } from '$app/shadowbox/place';
import type { BuiltSheet } from '$app/shadowbox/build';

const blob = new Blob([], { type: 'image/png' });
const asset = (id: string): Asset => ({
  id,
  mime: 'image/png',
  name: `${id}.png`,
  data: blob,
  widthPx: 10,
  heightPx: 10,
});

function square(x: number, y: number, size: number): PathData {
  return {
    closed: true,
    start: { x, y },
    segments: [
      { type: 'L', to: { x: x + size, y } },
      { type: 'L', to: { x: x + size, y: y + size } },
      { type: 'L', to: { x, y: y + size } },
      { type: 'L', to: { x, y } },
    ],
  };
}

function sheet(key: string, name: string): BuiltSheet {
  return {
    piece: { key, kind: key.startsWith('f:') ? 'focal' : 'zone', index: 0, owner: 0, name, color: '#123456' },
    paths: [square(10, 10, 20)],
    picture: { png: blob, width: 10, height: 10 },
    floating: 0,
  };
}

function setup(): Project {
  const base = createProject({ name: 'Box', id: () => 'p' });
  const photo: ImageObject = {
    id: 'img',
    kind: 'image',
    layerId: 'L1',
    name: 'forest.jpg',
    locked: false,
    visible: true,
    transform: [1, 0, 0, 1, 100, 50],
    assetId: 'photo',
    width: 200,
    height: 150,
  };
  return {
    ...base,
    layers: [
      defaultLayer({ id: 'L0', mode: 'line', name: 'Other' }),
      defaultLayer({ id: 'L1', mode: 'image', name: 'Photo' }),
    ],
    objects: [photo],
    assets: { photo: asset('photo') },
  };
}

function input(
  project: Project,
  sheets: BuiltSheet[],
  box: Partial<BoxSettings> = {},
  prefix = 'n',
): PlaceInput {
  let n = 0;
  const makeId = () => `${prefix}${n++}`;
  const fullBox = { ...DEFAULT_BOX_SETTINGS, ...box };
  return {
    sheets,
    box: fullBox,
    record: {
      photoAssetId: 'photo',
      depthAssetId: '',
      mapsAssetId: '',
      model: 'test',
      cutoffs: [0.5],
      zones: [],
      focals: [],
      stack: sheets.map((s) => s.piece.key),
      hidden: [],
      dismissed: [],
      bridges: [],
      cut: { ...DEFAULT_CUT_SETTINGS },
      box: fullBox,
    },
    assets: {
      depth: asset(`${prefix}-depth`),
      maps: asset(`${prefix}-maps`),
      pictures: sheets.map((_, i) => asset(`${prefix}-pic${i}`)),
    },
    imageId: project.objects.find((o) => o.kind === 'image')?.id ?? null,
    placement: (center, size) => translation(center.x - size.width / 2, center.y - size.height / 2),
    bedCenter: { x: 200, y: 200 },
    makeLayer: (color: string): Layer => defaultLayer({ id: makeId(), mode: 'line', color }),
    makeId,
  };
}

const names = (p: Project) => p.layers.map((l) => l.name);

describe('placeShadowBox', () => {
  it('makes the numbers layer, back panel and one cut layer per sheet, back to front, in place of the photo', () => {
    const project = setup();
    const out = placeShadowBox(project, input(project, [sheet('z:a', 'Background'), sheet('f:b', 'Deer')]));
    expect(names(out)).toEqual(['Other', NUMBERS_LAYER_NAME, 'Back panel', '1 · Background', '2 · Deer']);
    expect(out.objects.find((o) => o.id === 'img')).toBeUndefined();
    expect(out.layers.find((l) => l.id === 'L1')).toBeUndefined();
    expect(out.shadowBox?.pieces.map((p) => p.key)).toEqual(['back', 'z:a', 'f:b']);
    expect(out.shadowBox?.numbersLayerId).toBe(out.layers[1].id);
    // The photo stays: the split can be opened again.
    expect(out.assets.photo).toBeDefined();
  });

  it('engraves numbers at low power and cuts each sheet with its frame and outline', () => {
    const project = setup();
    const out = placeShadowBox(project, input(project, [sheet('z:a', 'Background')]));
    const numbers = out.layers.find((l) => l.name === NUMBERS_LAYER_NAME)!;
    expect(numbers.power).toBe(20);
    expect(numbers.speed).toBe(2000);
    const piece = out.shadowBox!.pieces.find((p) => p.key === 'z:a')!;
    const cut = out.objects.find(
      (o): o is VectorObject => o.layerId === piece.layerId && o.kind === 'vector',
    )!;
    // Outer edge and four holes, then the traced outline moved into the window.
    expect(cut.paths).toHaveLength(6);
    const win = windowRect(DEFAULT_BOX_SETTINGS);
    expect(cut.paths[5].start).toEqual({ x: 10 + win.x, y: 10 + win.y });
    // Centered where the photo was.
    expect(cut.transform).toEqual(translation(200 - 100, 125 - 75));
    const picture = out.objects.find(
      (o): o is ImageObject => o.layerId === piece.layerId && o.kind === 'image',
    )!;
    expect(picture.reference).toBeDefined();
    expect(out.objects.find((o) => o.id === piece.numberId)?.layerId).toBe(numbers.id);
  });

  it('adds spacers to cut between each pair of sheets, and leaves out what is turned off', () => {
    const project = setup();
    const out = placeShadowBox(
      project,
      input(project, [sheet('z:a', 'A'), sheet('z:b', 'B'), sheet('z:c', 'C')], {
        backPanel: false,
        numbers: false,
        spacers: true,
      }),
    );
    expect(names(out)).toEqual(['Other', '1 · A', '2 · B', '3 · C', 'Spacers · cut 2']);
    expect(out.shadowBox?.numbersLayerId).toBeUndefined();
  });

  it('keeps laser settings and the box position when made again, and drops sheets no longer made', () => {
    const project = setup();
    const first = placeShadowBox(
      project,
      input(project, [sheet('z:a', 'Background'), sheet('z:b', 'Middle')]),
    );
    const bgId = first.shadowBox!.pieces.find((p) => p.key === 'z:a')!.layerId;
    const midId = first.shadowBox!.pieces.find((p) => p.key === 'z:b')!.layerId;
    // The user tunes the background and moves the box.
    const tuned: Project = {
      ...first,
      layers: first.layers.map((l) => (l.id === bgId ? { ...l, power: 77, passes: 2 } : l)),
      objects: first.objects.map((o) => ({
        ...o,
        transform: [1, 0, 0, 1, o.transform[4] + 30, o.transform[5]] as const,
      })),
    };
    const again = placeShadowBox(tuned, input(tuned, [sheet('z:a', 'Sky')], {}, 'm'));
    expect(names(again)).toEqual(['Other', NUMBERS_LAYER_NAME, 'Back panel', '1 · Sky']);
    const bg = again.layers.find((l) => l.name === '1 · Sky')!;
    expect(bg.id).toBe(bgId);
    expect(bg.power).toBe(77);
    expect(bg.passes).toBe(2);
    expect(again.layers.find((l) => l.id === midId)).toBeUndefined();
    expect(again.objects.some((o) => o.layerId === midId)).toBe(false);
    const cut = again.objects.find((o) => o.layerId === bgId && o.kind === 'vector')!;
    expect(cut.transform[4]).toBeCloseTo(100 + 30);
    // Old pictures and depth go; new ones stay.
    expect(again.assets['n-pic0']).toBeUndefined();
    expect(again.assets['n-depth']).toBeUndefined();
    expect(again.assets['m-depth']).toBeDefined();
    expect(again.assets['m-pic0']).toBeDefined();
  });
});

describe('removeUnusedAssets', () => {
  it('keeps the split photo, depth and edits while the project has a shadow box', () => {
    const project = setup();
    const out = placeShadowBox(project, input(project, [sheet('z:a', 'A')]));
    const kept = removeUnusedAssets(out);
    expect(Object.keys(kept.assets).sort()).toEqual(['n-depth', 'n-maps', 'n-pic0', 'photo']);
    const without = removeUnusedAssets({ ...out, shadowBox: undefined });
    expect(without.assets.photo).toBeUndefined();
  });
});

describe('numberCenters', () => {
  it('spreads numbers along the bottom frame, centered', () => {
    const box = { ...DEFAULT_BOX_SETTINGS };
    const c = numberCenters(box, ['1', '2', '3'], 4);
    expect(c.map((p) => p.y)).toEqual([6, 6, 6]);
    expect(c[1].x).toBeCloseTo(box.width / 2);
    expect(c[2].x - c[1].x).toBeCloseTo(c[1].x - c[0].x);
    expect(c[1].x - c[0].x).toBeGreaterThan(4);
  });

  it('puts them all in the middle when they do not fit', () => {
    const box = { ...DEFAULT_BOX_SETTINGS, width: 40 };
    const labels = Array.from({ length: 12 }, (_, i) => String(i + 1));
    expect(new Set(numberCenters(box, labels, 4).map((p) => p.x))).toEqual(new Set([20]));
  });
});
