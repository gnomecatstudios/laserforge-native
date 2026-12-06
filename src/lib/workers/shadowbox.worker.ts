/// <reference lib="webworker" />
/**
 * The shadow box worker. Depth estimation runs here with ONNX Runtime on WebAssembly, one thread
 * (the app is not cross-origin isolated, and one thread leaves the rest of the machine free). The
 * model session and the decoded photo are kept between requests.
 */
import * as ort from 'onnxruntime-web/wasm';
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import {
  addBridges,
  bridgeIslands,
  floatingIslands,
  maskToFloat,
  maskedPicture,
  modelTensor,
  refineDepth,
  resizePlanes,
  sheetMaterialAt,
  thinSpots,
  traceInput,
} from 'libopenlaser/shadowbox';
import type { RasterSource } from 'libopenlaser/cam';
import type {
  AnalyzeRequest,
  AnalyzeResult,
  DecodeRequest,
  DecodeResult,
  EstimateRequest,
  EstimateResult,
  PhotoCrop,
  PictureRequest,
  PictureResult,
  SheetRequest,
  SheetResult,
  ShadowboxRequest,
  ShadowboxResponse,
} from './shadowbox-protocol';

declare const self: DedicatedWorkerGlobalScope;

ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;
ort.env.wasm.wasmPaths = { wasm: wasmUrl };

let session: { key: string; session: ort.InferenceSession } | null = null;
/** The last photo decoded at full size, for sheets and pictures. */
let bitmap: { assetId: string; image: Promise<ImageBitmap> } | null = null;

function fullImage(assetId: string, blob: Blob): Promise<ImageBitmap> {
  if (bitmap?.assetId !== assetId) {
    void bitmap?.image.then((b) => b.close()).catch(() => {});
    bitmap = { assetId, image: createImageBitmap(blob, { imageOrientation: 'from-image' }) };
  }
  return bitmap.image;
}

/** `crop` of the photo drawn at `width` × `height`, smoothly resampled. */
function drawCrop(image: ImageBitmap, crop: PhotoCrop, width: number, height: number): RasterSource {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, crop.x, crop.y, crop.width, crop.height, 0, 0, width, height);
  return { width, height, data: ctx.getImageData(0, 0, width, height).data };
}

async function decode(request: DecodeRequest): Promise<DecodeResult> {
  const image = await fullImage(request.assetId, request.blob);
  const scale = Math.min(1, Math.sqrt(request.maxPixels / (image.width * image.height)));
  const width = request.size?.width ?? Math.max(1, Math.round(image.width * scale));
  const height = request.size?.height ?? Math.max(1, Math.round(image.height * scale));
  const source = drawCrop(image, { x: 0, y: 0, width: image.width, height: image.height }, width, height);
  return { source, sourceWidth: image.width, sourceHeight: image.height };
}

async function estimate(request: EstimateRequest): Promise<EstimateResult> {
  if (session?.key !== request.modelKey) {
    if (!request.model) throw new Error('The depth model is not loaded.');
    await session?.session.release();
    session = null;
    const created = await ort.InferenceSession.create(new Uint8Array(request.model), {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all',
    });
    if (created.inputNames.length !== 1 || created.outputNames.length < 1) {
      await created.release();
      throw new Error(
        'That file is not a depth model Laser Forge can use: it needs one image input and a depth output.',
      );
    }
    session = { key: request.modelKey, session: created };
  }
  const s = session.session;
  const tensor = modelTensor(request.source, request.longSide);
  const started = performance.now();
  const outputs = await s.run({
    [s.inputNames[0]]: new ort.Tensor('float32', tensor.data, [1, 3, tensor.height, tensor.width]),
  });
  const ms = performance.now() - started;
  const out = outputs[s.outputNames[0]];
  const dims = out.dims;
  const outH = dims[dims.length - 2];
  const outW = dims[dims.length - 1];
  if (!outH || !outW || out.type !== 'float32')
    throw new Error('The depth model gave an answer Laser Forge cannot read.');
  const field = refineDepth(out.data as Float32Array, outW, outH, request.source);
  out.dispose();
  return { width: field.width, height: field.height, depth: field.depth, opaque: field.opaque, ms };
}

function analyze(request: AnalyzeRequest): AnalyzeResult {
  const { material, width, height } = request;
  const islands = floatingIslands(material, width, height, request.minPixels).map((i) => ({
    center: i.center,
    pixels: i.pixels,
  }));
  const thin = thinSpots(material, width, height, request.minFeaturePx).spots.slice(0, 50);
  const bridged =
    request.bridges && islands.length
      ? bridgeIslands(material, width, height, request.bridgeWidthPx, request.minPixels)
      : { bridges: [], left: islands.length };
  return { islands, thin, bridges: bridged.bridges, left: bridged.left };
}

async function sheet(request: SheetRequest): Promise<SheetResult> {
  const material = request.material.slice();
  addBridges(material, request.width, request.height, request.bridges, request.bridgeWidthPx);
  const image = await fullImage(request.assetId, request.blob);
  const photo = drawCrop(image, request.crop, request.size.width, request.size.height);
  const soft = sheetMaterialAt(material, request.width, request.height, request.size, photo);
  return { input: traceInput(soft, request.size.width, request.size.height) };
}

async function picture(request: PictureRequest): Promise<PictureResult> {
  const image = await fullImage(request.assetId, request.blob);
  const scale = Math.min(1, request.maxSide / Math.max(request.crop.width, request.crop.height));
  const width = Math.max(1, Math.round(request.crop.width * scale));
  const height = Math.max(1, Math.round(request.crop.height * scale));
  const photo = drawCrop(image, request.crop, width, height);
  const mask = resizePlanes(maskToFloat(request.mask), request.width, request.height, width, height, 1);
  const out = maskedPicture(photo, mask);
  const canvas = new OffscreenCanvas(width, height);
  canvas
    .getContext('2d')!
    .putImageData(new ImageData(out.data as Uint8ClampedArray<ArrayBuffer>, width, height), 0, 0);
  return { png: await canvas.convertToBlob({ type: 'image/png' }), width, height };
}

function transferables(result: unknown): Transferable[] {
  const out: Transferable[] = [];
  const r = result as Record<string, unknown>;
  for (const value of Object.values(r)) {
    if (ArrayBuffer.isView(value) && value.buffer instanceof ArrayBuffer) out.push(value.buffer);
    if (
      value &&
      typeof value === 'object' &&
      'data' in value &&
      ArrayBuffer.isView((value as RasterSource).data)
    )
      out.push((value as RasterSource).data.buffer as ArrayBuffer);
  }
  return [...new Set(out)];
}

self.onmessage = async (event: MessageEvent<ShadowboxRequest>) => {
  const request = event.data;
  try {
    let result: DecodeResult | EstimateResult | AnalyzeResult | SheetResult | PictureResult;
    if (request.type === 'decode') result = await decode(request);
    else if (request.type === 'estimate') result = await estimate(request);
    else if (request.type === 'analyze') result = analyze(request);
    else if (request.type === 'sheet') result = await sheet(request);
    else result = await picture(request);
    self.postMessage({ id: request.id, ok: true, result } satisfies ShadowboxResponse, transferables(result));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    self.postMessage({ id: request.id, ok: false, error: message } satisfies ShadowboxResponse);
  }
};
