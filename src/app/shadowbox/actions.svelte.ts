/** Opening a photo in the Shadow Box view, making its layers, and exporting a piece's picture. */
import type { Asset, Id, ImageObject, Project } from 'libopenlaser/project';
import { makeId } from 'libopenlaser/project';
import { safeFileName, saveFileAs } from '$lib/storage/files';
import { errorMessage, reportError } from '$lib/ui/errors';
import { toast } from '$lib/ui/toasts.svelte';
import { editor } from '../state/editor.svelte';
import { currentBed } from '../state/work-area';
import { uprightIn } from '../lib/placement';
import { buildSheets, windowMaterial } from './build';
import { placeShadowBox } from './place';
import { PNG_FILES } from './export';
import { photoWindow, workingCrop } from './render';
import { shadowSession as s } from './session.svelte';
import { piecePicture } from './worker-client';

/** Progress of making the layers, for the panel. */
export const making = $state<{ busy: boolean; done: number; total: number; name: string }>({
  busy: false,
  done: 0,
  total: 0,
  name: '',
});

/** Photos a split can start from: the project's images that are not references. */
export function splittableImages(project: Project | null): ImageObject[] {
  return (project?.objects.filter((o) => o.kind === 'image' && !o.reference) ?? []) as ImageObject[];
}

/** Opens the Depth tab's Shadow box side on an image (the selected one, by default). */
export function openShadowBox(imageId?: Id): void {
  const project = editor.project;
  if (!project) return;
  const id = imageId ?? splittableImages(project).find((o) => editor.selection.has(o.id))?.id;
  if (id) editor.select([id]);
  editor.view = 'shadowbox';
  ensureSession(id);
}

/**
 * Makes sure the session holds the right photo: `imageId` when given, else the one already open,
 * else the project's saved split, else the selected or first image.
 */
export function ensureSession(imageId?: Id): void {
  const project = editor.project;
  if (!project) {
    s.reset();
    return;
  }
  const images = splittableImages(project);
  const image = imageId ? images.find((o) => o.id === imageId) : undefined;
  if (image) {
    if (s.assetId === image.assetId && s.status !== 'error') {
      s.imageId = image.id;
      return;
    }
    startFrom(project, image);
    return;
  }
  if (s.assetId && project.assets[s.assetId] && s.status !== 'idle') return;
  const record = project.shadowBox;
  if (record && project.assets[record.photoAssetId]) {
    const on = images.find((o) => o.assetId === record.photoAssetId);
    void s.restore(record, project.assets, on?.id ?? null);
    return;
  }
  const first = images.find((o) => editor.selection.has(o.id)) ?? images[0];
  if (first) startFrom(project, first);
  else s.reset();
}

function startFrom(project: Project, image: ImageObject): void {
  const asset = project.assets[image.assetId];
  if (!asset) return;
  const record = project.shadowBox;
  if (record?.photoAssetId === asset.id) void s.restore(record, project.assets, image.id);
  else void s.open({ assetId: asset.id, imageId: image.id, name: image.name, blob: asset.data });
}

function asset(blob: Blob, name: string, size?: { width: number; height: number }): Asset {
  return { id: makeId(), mime: 'image/png', name, data: blob, widthPx: size?.width, heightPx: size?.height };
}

/** Traces every piece and puts the sheets into the project as layers, as one undo step. */
export async function makeLayers(): Promise<void> {
  if (!s.ready || making.busy || !editor.project) return;
  const pieces = s.pieces;
  if (!pieces.length) {
    toast.info('Nothing to make: every layer was deleted.');
    return;
  }
  making.busy = true;
  making.done = 0;
  making.total = pieces.length;
  try {
    const { sheets, empty } = await buildSheets(s, (done, total, name) => {
      making.done = done;
      making.total = total;
      making.name = name;
    });
    if (!sheets.length) {
      toast.warning('No layer has anything inside the frame.');
      return;
    }
    const packed = await s.packAssets();
    const base = s.name.replace(/\.[a-z0-9]+$/i, '');
    const bed = currentBed();
    const before = editor.project;
    editor.commit((p) =>
      placeShadowBox(p, {
        sheets,
        box: s.box,
        record: {
          photoAssetId: s.assetId!,
          depthAssetId: '',
          mapsAssetId: '',
          model: s.model,
          cutoffs: [...s.cutoffs],
          zones: s.zones.map((z) => ({ ...z })),
          focals: s.focals.map((f) => ({ ...f })),
          stack: [...s.stack],
          hidden: [...s.hidden],
          dismissed: [...s.dismissed],
          bridges: s.bridges.map((b) => ({ ...b })),
          cut: { ...s.cut },
          box: { ...s.box },
        },
        assets: {
          depth: asset(packed.depth, `${base} depth.png`),
          maps: asset(packed.maps, `${base} shadow box edits.png`),
          pictures: sheets.map((sheet) =>
            asset(sheet.picture.png, `${base} ${sheet.piece.name}.png`, sheet.picture),
          ),
        },
        imageId: s.imageId,
        placement: (center, size) =>
          uprightIn(bed, {
            minX: center.x - size.width / 2,
            minY: center.y - size.height / 2,
            maxX: center.x + size.width / 2,
            maxY: center.y + size.height / 2,
          }),
        bedCenter: { x: bed.width / 2, y: bed.height / 2 },
        makeLayer: (color) => editor.makeLayer('line', color),
        makeId,
      }),
    );
    editor.sealHistory();
    if (editor.project === before) return;
    s.imageId = null;
    editor.clearSelection();
    const made = sheets.length;
    const floating = sheets.reduce((n, sheet) => n + sheet.floating, 0);
    toast.success(
      `Made ${made} ${made === 1 ? 'sheet layer' : 'sheet layers'}${empty.length ? `. Left out, empty in the frame: ${empty.join(', ')}` : ''}.`,
    );
    if (floating)
      toast.warning(
        `${floating} small ${floating === 1 ? 'part' : 'parts'} could not be bridged and will fall out.`,
      );
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return;
    reportError(error, 'Shadow box layers');
    toast.error(`Could not make the layers: ${errorMessage(error)}`);
  } finally {
    making.busy = false;
  }
}

/** Saves one piece as a PNG at the photo's full resolution, transparent where it is cut away. */
export async function exportPiecePicture(key: string): Promise<void> {
  const piece = s.piece(key);
  if (!piece || !s.assetId || !s.blob) return;
  try {
    const crop = workingCrop(s);
    const window = photoWindow(s);
    const { png } = await piecePicture({
      assetId: s.assetId,
      blob: s.blob,
      crop: window,
      mask: windowMaterial(s, key, crop),
      width: crop.x1 - crop.x0,
      height: crop.y1 - crop.y0,
      maxSide: Math.max(window.width, window.height),
    });
    const n = s.pieces.findIndex((p) => p.key === key) + 1;
    const outcome = await saveFileAs(safeFileName(`${n} ${piece.name}`, '.png'), png, PNG_FILES, {
      id: 'shadowbox-png',
    });
    if (outcome.status === 'saved') toast.success(`Saved ${outcome.handle.name}`);
    else if (outcome.status === 'downloaded') toast.success(`${piece.name} downloaded`);
    else if (outcome.status === 'failed') toast.error(outcome.reason);
  } catch (error) {
    toast.error(`Could not export ${piece.name}: ${errorMessage(error)}`);
  }
}
