/** Promise API over the shadow box worker (see shadowbox.worker.ts). */
import type {
  AnalyzeRequest,
  AnalyzeResult,
  DecodeRequest,
  DecodeResult,
  EstimateRequest,
  EstimateResult,
  PictureRequest,
  PictureResult,
  SheetRequest,
  SheetResult,
  ShadowboxRequest,
  ShadowboxResponse,
} from '$lib/workers/shadowbox-protocol';
import ShadowboxWorker from '$lib/workers/shadowbox.worker.ts?worker';

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void };
type WithoutId<T> = T extends unknown ? Omit<T, 'id'> : never;

let worker: Worker | null = null;
const pending = new Map<number, Pending>();
let nextId = 1;
/** The model key the worker has loaded, so its bytes are only sent once. */
let loadedModel: string | null = null;

function ensure(): Worker {
  if (worker) return worker;
  worker = new ShadowboxWorker();
  worker.onmessage = (event: MessageEvent<ShadowboxResponse>) => {
    const entry = pending.get(event.data.id);
    if (!entry) return;
    pending.delete(event.data.id);
    if (event.data.ok) entry.resolve(event.data.result);
    else entry.reject(new Error(event.data.error));
  };
  worker.onerror = (event) => {
    const error = new Error(event.message || 'The shadow box worker stopped.');
    for (const entry of pending.values()) entry.reject(error);
    pending.clear();
    stopShadowboxWorker();
  };
  return worker;
}

/** Stops whatever the worker is doing; requests still waiting are rejected. */
export function stopShadowboxWorker(): void {
  worker?.terminate();
  worker = null;
  loadedModel = null;
  for (const entry of pending.values())
    entry.reject(new DOMException('Stopped', 'AbortError') as unknown as Error);
  pending.clear();
}

function request<T>(message: WithoutId<ShadowboxRequest>, transfer: Transferable[] = []): Promise<T> {
  const id = nextId++;
  const w = ensure();
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    w.postMessage({ ...message, id } as ShadowboxRequest, transfer);
  });
}

export function decodeWorkingCopy(r: Omit<DecodeRequest, 'type' | 'id'>): Promise<DecodeResult> {
  return request({ type: 'decode', ...r });
}

/**
 * Depth of the working copy. `model` gives the model's bytes when the worker may not have them
 * yet; they are sent once per model.
 */
export async function estimateDepth(
  r: Omit<EstimateRequest, 'type' | 'id' | 'model'>,
  model: () => Promise<ArrayBuffer>,
): Promise<EstimateResult> {
  const bytes = loadedModel === r.modelKey ? null : await model();
  const result = await request<EstimateResult>({ type: 'estimate', ...r, model: bytes });
  loadedModel = r.modelKey;
  return result;
}

export function analyzeSheet(r: Omit<AnalyzeRequest, 'type' | 'id'>): Promise<AnalyzeResult> {
  return request({ type: 'analyze', ...r });
}

export function sheetTraceInput(r: Omit<SheetRequest, 'type' | 'id'>): Promise<SheetResult> {
  return request({ type: 'sheet', ...r });
}

export function piecePicture(r: Omit<PictureRequest, 'type' | 'id'>): Promise<PictureResult> {
  return request({ type: 'picture', ...r });
}
