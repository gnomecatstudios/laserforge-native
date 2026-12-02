/// <reference lib="webworker" />
import { compileJob } from 'libopenlaser/cam';
import { encodeJob } from 'libopenlaser/cam';
import { ditherPreview, extractInk, maskRaster, selectionWeights, separateRaster } from 'libopenlaser/cam';
import {
  DEPTH_OUTPUT_PIXELS,
  DEPTH_PREVIEW_PIXELS,
  depthGrid,
  depthInput,
  depthMapFrom,
  depthMapRgba,
  shadeRelief,
} from 'libopenlaser/cam';
import type { DepthInput, DepthSize, MoveList, RasterCrop, RasterSource } from 'libopenlaser/cam';
import { parseGcode, splitGcodeLines, validateGcodeLines } from 'libopenlaser/import';
import { decodeImage } from 'libopenlaser/import';
import type { Project } from 'libopenlaser/project';
import type { SeparatedPart, WorkerRequest, WorkerResponse } from './protocol';

declare const self: DedicatedWorkerGlobalScope;

/** Decoded assets, keyed by asset id. Assets are immutable, so the id is a sufficient key. */
const decoded = new Map<string, Promise<RasterSource>>();

function decode(id: string, blob: Blob): Promise<RasterSource> {
  let pending = decoded.get(id);
  if (!pending) {
    pending = decodeImage(blob);
    decoded.set(id, pending);
    pending.catch(() => decoded.delete(id));
  }
  return pending;
}

async function decodeProjectAssets(project: Project): Promise<Map<string, RasterSource>> {
  const used = new Set(project.objects.flatMap((o) => (o.kind === 'image' ? [o.assetId] : [])));
  const out = new Map<string, RasterSource>();
  for (const id of used) {
    const asset = project.assets[id];
    if (asset) out.set(id, await decode(id, asset.data));
  }
  return out;
}

/**
 * The depth preview's gray working copy, kept while only the settings change: one image at a time,
 * at the size it is placed at.
 */
let depthPreviewInput: { key: string; input: DepthInput } | null = null;

function previewDepthInput(assetId: string, source: RasterSource, size: DepthSize): DepthInput {
  const grid = depthGrid(source, size);
  const key = `${assetId} ${grid.width}x${grid.height}`;
  if (depthPreviewInput?.key !== key) depthPreviewInput = { key, input: depthInput(source, size) };
  return { gray: depthPreviewInput.input.gray, pxPerMm: grid.pxPerMm };
}

async function encodePng(data: Uint8ClampedArray, width: number, height: number): Promise<Blob> {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not create a 2D canvas to save the image.');
  context.putImageData(new ImageData(data as Uint8ClampedArray<ArrayBuffer>, width, height), 0, 0);
  return canvas.convertToBlob({ type: 'image/png' });
}

async function toPng(part: RasterCrop): Promise<SeparatedPart> {
  const blob = await encodePng(part.data, part.width, part.height);
  return { x: part.x, y: part.y, width: part.width, height: part.height, blob };
}

/** Typed-array buffers in a payload (a few levels deep), so they move to the UI without a copy. */
function buffersIn(payload: unknown, depth = 3): Transferable[] {
  if (ArrayBuffer.isView(payload)) return [payload.buffer as ArrayBuffer];
  if (!payload || typeof payload !== 'object' || depth === 0) return [];
  return Object.values(payload).flatMap((v) => buffersIn(v, depth - 1));
}

function moveTransfer(moves: MoveList): Transferable[] {
  return [moves.coords.buffer, moves.power.buffer, moves.rapid.buffer, moves.line.buffer];
}

async function handle(
  request: WorkerRequest,
): Promise<{ response: WorkerResponse; transfer: Transferable[] }> {
  switch (request.type) {
    case 'compile': {
      const assets = await decodeProjectAssets(request.project);
      const plan = compileJob({
        project: request.project,
        assets,
        profile: request.profile,
        machinePosition: request.machinePosition,
        limits: request.limits,
        gcode: request.gcode,
        absoluteOrigin: request.absoluteOrigin,
      });
      const moves = parseGcode(plan.gcode.join('\n'), { maxS: request.profile.maxS, yAxis: plan.yAxis });
      const result = {
        gcode: plan.gcode,
        bounds: plan.bounds,
        offset: plan.offset,
        layerStarts: plan.layerStarts,
        stats: plan.stats,
        warnings: plan.warnings,
        moves,
        yAxis: plan.yAxis,
      };
      return { response: { id: request.id, ok: true, result }, transfer: moveTransfer(moves) };
    }
    case 'encode': {
      const assets = await decodeProjectAssets(request.project);
      const input = { project: request.project, assets, profile: request.profile };
      // The encoder's options came through structured clone; it validates what it reads.
      const result = encodeJob(request.encoder, input, request.options as never);
      return {
        response: { id: request.id, ok: true, result },
        transfer: buffersIn(result.payload),
      };
    }
    case 'parse-gcode': {
      const lines = splitGcodeLines(request.text);
      const moves = parseGcode(request.text, { maxS: request.maxS });
      const longLines = validateGcodeLines(lines).map((issue) => issue.index);
      return {
        response: { id: request.id, ok: true, result: { lines, moves, longLines } },
        transfer: moveTransfer(moves),
      };
    }
    case 'dither': {
      const source = await decode(request.assetId, request.blob);
      const preview = ditherPreview(
        source,
        request.settings,
        request.layer,
        request.widthMm,
        request.heightMm,
      );
      return { response: { id: request.id, ok: true, result: preview }, transfer: [preview.burn.buffer] };
    }
    case 'separate': {
      const source = await decode(request.assetId, request.blob);
      const weights = selectionWeights(source, request.selection);
      const split = separateRaster(source, weights, { regions: request.regions });
      const result = {
        sourceWidth: source.width,
        sourceHeight: source.height,
        pieces: await Promise.all(split.pieces.map(toPng)),
        rest: split.rest ? await toPng(split.rest) : null,
      };
      return { response: { id: request.id, ok: true, result }, transfer: [] };
    }
    case 'depth': {
      const source = await decode(request.assetId, request.blob);
      const output = request.purpose === 'output';
      const size: DepthSize = {
        widthMm: request.widthMm,
        heightMm: request.heightMm,
        maxPixels: output ? DEPTH_OUTPUT_PIXELS : DEPTH_PREVIEW_PIXELS,
      };
      const input = output ? depthInput(source, size) : previewDepthInput(request.assetId, source, size);
      const map = depthMapFrom(input, request.settings);
      const rgba = depthMapRgba(map);
      const relief = output ? null : shadeRelief(map);
      const result = {
        width: map.width,
        height: map.height,
        rgba,
        relief,
        transparent: map.alpha !== null,
        png: output ? await encodePng(rgba, map.width, map.height) : null,
      };
      return {
        response: { id: request.id, ok: true, result },
        transfer: relief ? [rgba.buffer, relief.buffer] : [rgba.buffer],
      };
    }
    case 'mask': {
      const source = await decode(request.assetId, request.blob);
      const part = maskRaster(source, request.rings, { width: request.width, height: request.height });
      const result = {
        sourceWidth: source.width,
        sourceHeight: source.height,
        part: part ? await toPng(part) : null,
      };
      return { response: { id: request.id, ok: true, result }, transfer: [] };
    }
    case 'ink': {
      const source = await decode(request.assetId, request.blob);
      const ink = extractInk(source);
      const result = {
        sourceWidth: source.width,
        sourceHeight: source.height,
        ink: ink ? await toPng(ink) : null,
      };
      return { response: { id: request.id, ok: true, result }, transfer: [] };
    }
  }
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  try {
    const { response, transfer } = await handle(event.data);
    self.postMessage(response, transfer);
  } catch (error) {
    self.postMessage({
      id: event.data.id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    } satisfies WorkerResponse);
  }
};
