/**
 * Puts the built sheets into the project as layers, back to front, in one undo step:
 * - one cut layer per piece, "3 · Deer": the frame, alignment holes and the traced outline, with
 *   the piece's picture as a reference image (never burned) to see what it holds;
 * - an optional back panel and a spacer layer (cut as many times as its name says);
 * - one shared, low-power layer engraving every sheet's number in its frame, run first.
 *
 * Making them again (after changing the split) keeps each layer's laser settings and where the
 * sheets were moved to on the bed. The photo the split came from is replaced by the layers.
 */
import {
  frameCuts,
  spacerCuts,
  strokeText,
  strokeTextWidth,
  windowRect,
  type BoxSettings,
  type ShadowBoxPiece,
  type ShadowBoxRecord,
} from 'libopenlaser/shadowbox';
import { apply, multiply, translation, type Mat2D, type PathData, type Vec2 } from 'libopenlaser/geometry';
import { removeUnusedAssets } from 'libopenlaser/project';
import type { Asset, Id, ImageObject, Layer, Project, SceneObject, VectorObject } from 'libopenlaser/project';
import type { BuiltSheet } from './build';

export interface PlaceInput {
  sheets: BuiltSheet[];
  box: BoxSettings;
  /** The record without its layers, which placing fills in. */
  record: Omit<ShadowBoxRecord, 'pieces' | 'numbersLayerId'>;
  /** New assets: the record's depth and edits, and each sheet's picture (same order as sheets). */
  assets: { depth: Asset; maps: Asset; pictures: Asset[] };
  /** The photo's image object, replaced by the layers. */
  imageId: Id | null;
  /** Object → bed for a sheet whose bottom-left is at 0,0 and centered on `center`. */
  placement: (center: Vec2, size: { width: number; height: number }) => Mat2D;
  /** Bed center, for a box with nothing to line up with. */
  bedCenter: Vec2;
  /** A new layer of a mode with a color (its id and default settings). */
  makeLayer: (color: string) => Layer;
  makeId: () => Id;
}

export const NUMBERS_LAYER_NAME = 'Sheet numbers';
const NUMBER_POWER = 20;
const NUMBER_SPEED = 2000;

function vector(id: Id, layerId: Id, name: string, paths: PathData[], transform: Mat2D): VectorObject {
  return { id, kind: 'vector', layerId, name, locked: false, visible: true, transform, paths };
}

function translatePaths(paths: PathData[], dx: number, dy: number): PathData[] {
  const m = (p: Vec2): Vec2 => ({ x: p.x + dx, y: p.y + dy });
  return paths.map((p) => ({
    closed: p.closed,
    start: m(p.start),
    segments: p.segments.map((s) =>
      s.type === 'L' ? { type: 'L', to: m(s.to) } : { ...s, c1: m(s.c1), c2: m(s.c2), to: m(s.to) },
    ),
  }));
}

/**
 * Where each sheet's number goes: spread along the bottom of the frame, one step apart, so the
 * numbers of stacked sheets do not overlap on screen. Centered, all on one spot, when they do not fit.
 */
export function numberCenters(box: BoxSettings, labels: string[], height: number): Vec2[] {
  const step = strokeTextWidth('88', height) + height;
  const y = box.frameWidth / 2;
  const room = box.width - 2 * box.frameWidth - (box.holes ? 2 * box.frameWidth : 0);
  if (labels.length * step > room) return labels.map(() => ({ x: box.width / 2, y }));
  const first = box.width / 2 - ((labels.length - 1) * step) / 2;
  return labels.map((_, i) => ({ x: first + i * step, y }));
}

/** Center of an object's paths on the bed, from its first closed path's corners. */
function centerOf(object: SceneObject): Vec2 | null {
  if (object.kind !== 'vector' || !object.paths[0]) return null;
  const outer = object.paths[0];
  const pts = [outer.start, ...outer.segments.map((s) => s.to)].map((p) => apply(object.transform, p));
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
}

function imageCenter(object: ImageObject): Vec2 {
  return apply(object.transform, { x: object.width / 2, y: object.height / 2 });
}

export function placeShadowBox(project: Project, input: PlaceInput): Project {
  const { box, sheets, makeId } = input;
  const old = project.shadowBox;
  const oldLayers = new Map(
    (old?.pieces ?? []).map((p) => [p.key, project.layers.find((l) => l.id === p.layerId)]),
  );
  const oldIds = new Set((old?.pieces ?? []).map((p) => p.layerId));
  const oldNumbers = old?.numbersLayerId
    ? project.layers.find((l) => l.id === old.numbersLayerId)
    : undefined;
  if (oldNumbers) oldIds.add(oldNumbers.id);
  const image = project.objects.find((o): o is ImageObject => o.id === input.imageId && o.kind === 'image');

  // Where the box goes: where it was, else where the photo was, else the middle of the bed.
  const firstOld = project.objects.find(
    (o) => oldIds.has(o.layerId) && o.layerId !== oldNumbers?.id && o.kind === 'vector',
  );
  const center = (firstOld && centerOf(firstOld)) ?? (image ? imageCenter(image) : input.bedCenter);
  const transform = input.placement(center, { width: box.width, height: box.height });
  const window = windowRect(box);
  const windowTransform = multiply(transform, translation(window.x, window.y));

  // The layers, back to front: numbers (run first), back panel, the pieces, spacers.
  const layers: Layer[] = [];
  const pieces: ShadowBoxPiece[] = [];
  const objects: SceneObject[] = [];
  const pictures: Asset[] = [];
  const layerFor = (key: string, name: string, color: string): Layer => {
    const before = oldLayers.get(key);
    const layer = before ? { ...before, name, mode: 'line' as const } : { ...input.makeLayer(color), name };
    layers.push(layer);
    return layer;
  };

  const numbered: Array<{ key: string; label: string; layer: Layer; cuts: PathData[] }> = [];
  if (box.backPanel)
    numbered.push({
      key: 'back',
      label: 'B',
      layer: layerFor('back', 'Back panel', '#8A8F98'),
      cuts: frameCuts(box),
    });
  sheets.forEach((sheet, i) => {
    const n = i + 1;
    const layer = layerFor(sheet.piece.key, `${n} · ${sheet.piece.name}`, sheet.piece.color);
    const cuts = [...frameCuts(box), ...translatePaths(sheet.paths, window.x, window.y)];
    numbered.push({ key: sheet.piece.key, label: String(n), layer, cuts });
    const asset = input.assets.pictures[i];
    pictures.push(asset);
    objects.push({
      id: makeId(),
      kind: 'image',
      layerId: layer.id,
      name: `${sheet.piece.name} picture`,
      locked: false,
      visible: true,
      transform: windowTransform,
      assetId: asset.id,
      width: window.width,
      height: window.height,
      reference: { opacity: 0.85 },
    });
  });
  const sheetCount = numbered.length;
  if (box.spacers && sheetCount > 1) {
    const count = sheetCount - 1;
    numbered.push({
      key: 'spacer',
      label: 'S',
      layer: layerFor('spacer', `Spacers · cut ${count}`, '#6B7079'),
      cuts: spacerCuts(box),
    });
  }

  const numbersLayer = box.numbers
    ? oldNumbers
      ? { ...oldNumbers, name: NUMBERS_LAYER_NAME }
      : { ...input.makeLayer('#E7E9EB'), name: NUMBERS_LAYER_NAME, power: NUMBER_POWER, speed: NUMBER_SPEED }
    : null;
  const height = Math.min(box.numberHeight, box.frameWidth * 0.6);
  const centers = numberCenters(
    box,
    numbered.map((s) => s.label),
    height,
  );
  numbered.forEach((sheet, i) => {
    const cut = vector(makeId(), sheet.layer.id, `${sheet.layer.name} cut`, sheet.cuts, transform);
    objects.push(cut);
    const entry: ShadowBoxPiece = { key: sheet.key, layerId: sheet.layer.id };
    if (numbersLayer) {
      const id = makeId();
      const name = sheet.key === 'spacer' ? 'Spacer' : sheet.key === 'back' ? 'Back panel' : sheet.layer.name;
      objects.push(
        vector(
          id,
          numbersLayer.id,
          `Number · ${name}`,
          strokeText(sheet.label, centers[i], height),
          transform,
        ),
      );
      entry.numberId = id;
    }
    pieces.push(entry);
  });
  // Back panel first, pieces, then spacers: `layers` was filled in that order.
  const ordered = numbersLayer ? [numbersLayer, ...layers] : layers;

  // Out with the old: the photo, the previous sheets' objects and layers not made again.
  const keep = new Set(ordered.map((l) => l.id));
  const imageLayer = image?.layerId;
  const leftOnImageLayer = project.objects.filter(
    (o) => o.layerId === imageLayer && o.id !== image?.id,
  ).length;
  const dropLayer = (l: Layer) =>
    (oldIds.has(l.id) && !keep.has(l.id)) ||
    (l.id === imageLayer && leftOnImageLayer === 0 && !keep.has(l.id));
  const insertAt = Math.max(
    0,
    project.layers.findIndex((l) => oldIds.has(l.id) || l.id === imageLayer),
  );
  const remaining = project.layers.filter((l) => !dropLayer(l) && !keep.has(l.id));
  const at = Math.min(insertAt, remaining.length);
  const nextLayers = [...remaining.slice(0, at), ...ordered, ...remaining.slice(at)];
  const nextObjects = [
    ...project.objects.filter((o) => o.id !== image?.id && !oldIds.has(o.layerId) && !keep.has(o.layerId)),
    ...objects,
  ];
  const assets = { ...project.assets };
  for (const a of [input.assets.depth, input.assets.maps, ...pictures]) assets[a.id] = a;
  const record: ShadowBoxRecord = {
    ...input.record,
    depthAssetId: input.assets.depth.id,
    mapsAssetId: input.assets.maps.id,
    pieces,
    numbersLayerId: numbersLayer?.id,
  };
  return removeUnusedAssets({
    ...project,
    layers: nextLayers,
    objects: nextObjects,
    assets,
    shadowBox: record,
  });
}
