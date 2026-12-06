/**
 * The depth model: Depth Anything V2 Small, 8-bit, from Hugging Face at a pinned revision. It is
 * downloaded once, when first asked for, checked against its SHA-256 and kept in this browser's
 * Cache Storage, so it works offline from then on. Photos never leave the computer: only the
 * model's weights are fetched.
 *
 * On a computer without internet, the same file (or the full-precision one) can be loaded from
 * disk. Any other model file is accepted too when it loads and has one image input and a depth
 * output, but is marked as untested.
 */

export interface DepthModelInfo {
  id: string;
  label: string;
  url: string;
  sha256: string;
  bytes: number;
  license: string;
}

const REVISION = '4472b7362082ad9968fee890ca0f1e5aca36b93d';
const REPO = `https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/${REVISION}/onnx`;

export const DEPTH_MODEL: DepthModelInfo = {
  id: 'depth-anything-v2-small-q8',
  label: 'Depth Anything V2 Small',
  url: `${REPO}/model_quantized.onnx`,
  sha256: 'fcf51f1b230362b28690bb9d1809bf0431f29cad20534e3f589bd7285547f20d',
  bytes: 27_258_801,
  license: 'Apache-2.0',
};

/** Files of the same model also accepted from disk, by checksum. */
const KNOWN: Record<string, string> = {
  [DEPTH_MODEL.sha256]: DEPTH_MODEL.id,
  // model.onnx, full precision (99 MB): slower, the same depth.
  afb6a5c28f3b6bf1618c6e43f02073ef9dfdc70e937502d51603e57b0a1df10c: 'depth-anything-v2-small-fp32',
};

const CACHE = 'laserforge-models-v1';
const KEY = 'laserforge-models/depth-model.onnx';

export interface StoredModel {
  /** Model id, or `custom-<hash>` for a file not known to work. */
  key: string;
  /** A known model, checked by its checksum. */
  verified: boolean;
  bytes: number;
}

function cacheKey(): string {
  return new URL(KEY, location.href).href;
}

async function sha256(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function cacheAvailable(): boolean {
  return typeof caches !== 'undefined';
}

/** Memory copy, so the bytes are read from the cache once per visit. */
let memory: { stored: StoredModel; data: ArrayBuffer } | null = null;

/** The model kept on this computer, if there is one. */
export async function storedModel(): Promise<StoredModel | null> {
  if (memory) return memory.stored;
  if (!cacheAvailable()) return null;
  const response = await (await caches.open(CACHE)).match(cacheKey());
  if (!response) return null;
  return {
    key: response.headers.get('x-model-key') ?? DEPTH_MODEL.id,
    verified: response.headers.get('x-model-verified') === '1',
    bytes: Number(response.headers.get('content-length') ?? 0),
  };
}

/** The stored model's bytes. */
export async function modelBytes(): Promise<ArrayBuffer> {
  if (memory) return memory.data;
  const response = cacheAvailable() ? await (await caches.open(CACHE)).match(cacheKey()) : undefined;
  if (!response) throw new Error('The depth model is not on this computer yet.');
  const data = await response.arrayBuffer();
  const stored = (await storedModel())!;
  memory = { stored, data };
  return data;
}

async function keep(data: ArrayBuffer, stored: StoredModel): Promise<StoredModel> {
  memory = { stored, data };
  if (cacheAvailable()) {
    const cache = await caches.open(CACHE);
    await cache.put(
      cacheKey(),
      new Response(data, {
        headers: {
          'content-type': 'application/octet-stream',
          'content-length': String(data.byteLength),
          'x-model-key': stored.key,
          'x-model-verified': stored.verified ? '1' : '0',
        },
      }),
    );
  }
  return stored;
}

/**
 * Downloads the model, reporting progress (0..1), checks its checksum and keeps it. Rejects on a
 * network failure or a checksum mismatch; nothing is kept then.
 */
export async function downloadModel(
  onProgress: (share: number) => void,
  signal?: AbortSignal,
): Promise<StoredModel> {
  const response = await fetch(DEPTH_MODEL.url, { signal, cache: 'no-store' });
  if (!response.ok) throw new Error(`The model download failed (HTTP ${response.status}).`);
  const total = Number(response.headers.get('content-length')) || DEPTH_MODEL.bytes;
  const reader = response.body?.getReader();
  let data: ArrayBuffer;
  if (reader) {
    const buffer = new Uint8Array(total);
    let received = 0;
    let chunks: Uint8Array[] | null = null;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (chunks || received + value.length > buffer.length) {
        chunks ??= [buffer.subarray(0, received)];
        chunks.push(value);
      } else buffer.set(value, received);
      received += value.length;
      onProgress(Math.min(1, received / total));
    }
    if (chunks) {
      const joined = new Uint8Array(received);
      let at = 0;
      for (const c of chunks) {
        joined.set(c, at);
        at += c.length;
      }
      data = joined.buffer;
    } else data = buffer.buffer.slice(0, received);
  } else data = await response.arrayBuffer();
  if ((await sha256(data)) !== DEPTH_MODEL.sha256)
    throw new Error('The downloaded model did not match its checksum, so it was not used. Try again.');
  return keep(data, { key: DEPTH_MODEL.id, verified: true, bytes: data.byteLength });
}

/** Keeps a model file chosen from disk. Known files are verified by checksum. */
export async function useModelFile(file: Blob): Promise<StoredModel> {
  const data = await file.arrayBuffer();
  const hash = await sha256(data);
  const known = KNOWN[hash];
  return keep(data, {
    key: known ?? `custom-${hash.slice(0, 16)}`,
    verified: !!known,
    bytes: data.byteLength,
  });
}

/** Removes the stored model (Preferences, or after a model that will not load). */
export async function forgetModel(): Promise<void> {
  memory = null;
  if (cacheAvailable()) await (await caches.open(CACHE)).delete(cacheKey());
}

/** The model input's long side for this computer: smaller on low-memory devices like a Raspberry Pi. */
export function modelLongSide(): number {
  const memoryGb = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return memoryGb !== undefined && memoryGb <= 2 ? 364 : 518;
}

/** Pixels in the working copy split and edited by hand. */
export function workingPixels(): number {
  const memoryGb = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return memoryGb !== undefined && memoryGb <= 2 ? 500_000 : 1_000_000;
}
