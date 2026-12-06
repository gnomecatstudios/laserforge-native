/**
 * Exports a shadow box's sheets through the normal job path, each with its own layer's settings:
 * - one job per sheet, numbered in stack order (01 back panel, 02 background …), in a ZIP;
 * - or every sheet laid out on the bed, as few beds as they fit on, to save material.
 * Each job engraves the sheet's number first, then cuts it. Pictures are references and never burn.
 */
import { zipSync } from 'fflate';
import { layoutOnBed, type BedLayout, type ShadowBoxPiece } from 'libopenlaser/shadowbox';
import { multiply, rotation, translation, type Mat2D } from 'libopenlaser/geometry';
import type { Project, SceneObject } from 'libopenlaser/project';
import { safeFileName, saveFileAs, type FileKind } from '$lib/storage/files';
import { errorMessage } from '$lib/ui/errors';
import { toast } from '$lib/ui/toasts.svelte';
import { compileInWorker, encodeInWorker } from '../lib/cam-client';
import { activeAdapter, adapterFor } from '../machines/registry';
import { machine } from '../state/machine.svelte';
import { profiles } from '../state/profiles.svelte';
import { currentBed } from '../state/work-area';

const ZIP_FILES: FileKind = { description: 'ZIP archive', accept: { 'application/zip': ['.zip'] } };
export const PNG_FILES: FileKind = { description: 'PNG image', accept: { 'image/png': ['.png'] } };

/** The record's sheets whose layers still exist, back to front. */
export function liveSheets(project: Project): ShadowBoxPiece[] {
  const ids = new Set(project.layers.map((l) => l.id));
  return (project.shadowBox?.pieces ?? []).filter((p) => ids.has(p.layerId));
}

/** How many of a sheet to cut: spacers go between each pair of sheets. */
export function copiesOf(project: Project, piece: ShadowBoxPiece): number {
  return piece.key === 'spacer'
    ? Math.max(1, liveSheets(project).filter((p) => p.key !== 'spacer').length - 1)
    : 1;
}

/** A project holding only some sheets (and their numbers), output on just their layers. */
function only(
  project: Project,
  sheets: ShadowBoxPiece[],
  move?: (piece: ShadowBoxPiece, index: number) => Mat2D | null,
): Project {
  const numbers = project.shadowBox?.numbersLayerId;
  const layerIds = new Set(sheets.map((s) => s.layerId));
  const objects: SceneObject[] = [];
  const copies = new Map<string, number>();
  for (const [index, sheet] of sheets.entries()) {
    const copy = copies.get(sheet.key) ?? 0;
    copies.set(sheet.key, copy + 1);
    const m = move?.(sheet, index) ?? null;
    for (const o of project.objects) {
      const mine = o.layerId === sheet.layerId || (o.id === sheet.numberId && o.layerId === numbers);
      // Pictures are references: they never burn, and images cannot turn on the bed.
      if (!mine || o.kind === 'image' || !o.visible) continue;
      const transform = m ? multiply(m, o.transform) : o.transform;
      objects.push({ ...o, id: copy ? `${o.id}-${copy}` : o.id, transform } as SceneObject);
    }
  }
  return {
    ...project,
    groups: [],
    objects,
    layers: project.layers.map((l) => ({
      ...l,
      output: l.output && (layerIds.has(l.id) || (l.id === numbers && sheets.some((s) => s.numberId))),
    })),
  };
}

/** One job file for a project, in the selected machine's format. */
async function jobFile(
  project: Project,
): Promise<{ bytes: Uint8Array; extension: string } | { warning: string }> {
  const profile = profiles.active;
  if (activeAdapter().id === 'ruida') {
    const { payload, warnings } = await encodeInWorker('ruida', { project, profile, options: undefined });
    const blocking = warnings.find((w) => w.blocking);
    if (blocking || !payload?.length) return { warning: blocking?.message ?? 'empty' };
    return { bytes: payload.slice(), extension: '.rd' };
  }
  const result = await compileInWorker({
    project,
    profile,
    limits: machine.limits,
    absoluteOrigin: !adapterFor(profile.controller).capabilities.jobOrigin,
  });
  if (!result.gcode.length) return { warning: 'empty' };
  return { bytes: new TextEncoder().encode(result.gcode.join('\n') + '\n'), extension: '.gcode' };
}

function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/^\d+\s*·\s*/, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'sheet'
  );
}

async function saveZip(project: Project, files: Record<string, Uint8Array>, what: string): Promise<void> {
  const zip = zipSync(files, { level: 6 });
  const outcome = await saveFileAs(
    safeFileName(`${project.name} shadow box`, '.zip'),
    new Blob([zip.slice()], { type: 'application/zip' }),
    ZIP_FILES,
    { id: 'shadowbox' },
  );
  if (outcome.status === 'saved') toast.success(`Exported ${what} to ${outcome.handle.name}`);
  else if (outcome.status === 'downloaded') toast.success(`Exported ${what}`);
  else if (outcome.status === 'failed') toast.error(outcome.reason);
}

/** One job per sheet, numbered back to front, in a ZIP. */
export async function exportSheetJobs(project: Project): Promise<void> {
  const sheets = liveSheets(project);
  if (!sheets.length) {
    toast.info('Make the layers first.');
    return;
  }
  try {
    const files: Record<string, Uint8Array> = {};
    const pad = String(sheets.length).length < 2 ? 2 : String(sheets.length).length;
    for (const [i, sheet] of sheets.entries()) {
      const layer = project.layers.find((l) => l.id === sheet.layerId)!;
      const job = await jobFile(only(project, [sheet]));
      if ('warning' in job) {
        toast.warning(`${layer.name} has nothing to cut. Is its output on?`);
        continue;
      }
      const copies = copiesOf(project, sheet);
      const name = `${String(i + 1).padStart(pad, '0')}-${slug(layer.name)}${copies > 1 ? `-cut-${copies}` : ''}${job.extension}`;
      files[name] = job.bytes;
    }
    if (Object.keys(files).length) await saveZip(project, files, `${Object.keys(files).length} sheet jobs`);
  } catch (error) {
    toast.error(`Could not export: ${errorMessage(error)}`);
  }
}

/** How the sheets (spacers counted each time) fit on the bed. */
export function bedPlan(project: Project): { layout: BedLayout; order: ShadowBoxPiece[] } | null {
  const box = project.shadowBox?.box;
  if (!box) return null;
  const order = liveSheets(project).flatMap((p) => Array.from({ length: copiesOf(project, p) }, () => p));
  const bed = currentBed();
  return { layout: layoutOnBed(order.length, box.width, box.height, bed.width, bed.height), order };
}

/** Every sheet laid out on the bed: one job per bed of sheets. */
export async function exportBedLayout(project: Project): Promise<void> {
  const plan = bedPlan(project);
  const box = project.shadowBox?.box;
  if (!plan || !box || !plan.order.length) {
    toast.info('Make the layers first.');
    return;
  }
  if (plan.layout.perBed === 0) {
    toast.warning('A sheet is bigger than the bed. Make the box smaller.');
    return;
  }
  try {
    const files: Record<string, Uint8Array> = {};
    for (const [b, slots] of plan.layout.beds.entries()) {
      const pieces = slots.map((slot) => plan.order[slot.index]);
      // The sheets are stacked in one place on the design; each copy moves to its own slot.
      const moved = only(project, pieces, (piece, i) => {
        const slot = slots[i];
        const from = sheetAnchor(project, piece);
        if (!from) return null;
        return slot.rotated
          ? multiply(
              translation(slot.x + box.height, slot.y),
              multiply(rotation(90), translation(-from.x, -from.y)),
            )
          : translation(slot.x - from.x, slot.y - from.y);
      });
      const job = await jobFile(moved);
      if ('warning' in job) continue;
      files[`bed-${b + 1}-of-${plan.layout.beds.length}${job.extension}`] = job.bytes;
    }
    if (Object.keys(files).length)
      await saveZip(
        project,
        files,
        `${plan.order.length} sheets on ${Object.keys(files).length} ${Object.keys(files).length === 1 ? 'bed' : 'beds'}`,
      );
  } catch (error) {
    toast.error(`Could not export: ${errorMessage(error)}`);
  }
}

/** Bottom-left corner of a sheet on the bed (where its outer edge starts), in bed mm. */
function sheetAnchor(project: Project, piece: ShadowBoxPiece | undefined): { x: number; y: number } | null {
  if (!piece) return null;
  const cut = project.objects.find((o) => o.layerId === piece.layerId && o.kind === 'vector');
  if (!cut || cut.kind !== 'vector' || !cut.paths[0]) return null;
  const t = cut.transform;
  const outer = cut.paths[0];
  const pts = [outer.start, ...outer.segments.map((s) => s.to)].map((p) => ({
    x: t[0] * p.x + t[2] * p.y + t[4],
    y: t[1] * p.x + t[3] * p.y + t[5],
  }));
  return { x: Math.min(...pts.map((p) => p.x)), y: Math.min(...pts.map((p) => p.y)) };
}
