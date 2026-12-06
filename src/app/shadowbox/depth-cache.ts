/**
 * Depth maps already worked out, by photo content: importing the same photo again, in any
 * project, skips the model. Kept in a small IndexedDB database of its own, newest entries first.
 */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

export interface CachedDepth {
  key: string;
  width: number;
  height: number;
  depth: Float32Array;
  opaque: Uint8Array;
  at: number;
}

interface DepthDB extends DBSchema {
  maps: { key: string; value: CachedDepth; indexes: { at: number } };
}

const LIMIT = 12;
let db: Promise<IDBPDatabase<DepthDB>> | null = null;

function open(): Promise<IDBPDatabase<DepthDB>> {
  db ??= openDB<DepthDB>('laserforge-depth-cache', 1, {
    upgrade(d) {
      d.createObjectStore('maps', { keyPath: 'key' }).createIndex('at', 'at');
    },
  });
  return db;
}

/** SHA-256 of a photo's bytes, hex. */
export async function contentHash(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The cache key: the photo, the model, its input size and the working size. */
export function depthKey(
  hash: string,
  model: string,
  longSide: number,
  width: number,
  height: number,
): string {
  return `${hash}:${model}:${longSide}:${width}x${height}`;
}

export async function cachedDepth(key: string): Promise<CachedDepth | null> {
  try {
    return (await (await open()).get('maps', key)) ?? null;
  } catch {
    return null;
  }
}

export async function cacheDepth(entry: Omit<CachedDepth, 'at'>): Promise<void> {
  try {
    const d = await open();
    await d.put('maps', { ...entry, at: Date.now() });
    const keys = await d.getAllKeysFromIndex('maps', 'at');
    // Oldest first: drop all but the newest LIMIT.
    for (const old of keys.slice(0, Math.max(0, keys.length - LIMIT))) await d.delete('maps', old);
  } catch {
    // Storage full or unavailable: the depth is worked out again next time.
  }
}
