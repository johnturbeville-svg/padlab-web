/**
 * A small IndexedDB store for VAULT: recent songs (with their file handles, which can't live in
 * localStorage) and uploads waiting for the network. Per device, not saved in the song.
 */
import type { CloudLink } from '@padlab/model';

export interface RecentSong {
  /** "device:<fileName>" or "<provider>:<fileId>". */
  id: string;
  title: string;
  fileName: string;
  where: 'device' | 'google';
  device: string;
  /** ISO time it was last opened or saved here. */
  at: string;
  color: string;
  handle?: FileSystemFileHandle;
  link?: CloudLink;
}

export interface QueuedUpload {
  id: string;
  fileName: string;
  bytes: Uint8Array;
  link: CloudLink | null;
  at: string;
}

const DB = 'padlab-vault';
let opening: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('recent', { keyPath: 'id' });
      req.result.createObjectStore('queue', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return opening;
}

async function tx<T>(
  store: string,
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const req = fn(d.transaction(store, mode).objectStore(store));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

const MAX_RECENT = 24;

export async function listRecent(): Promise<RecentSong[]> {
  try {
    const all = await tx<RecentSong[]>('recent', 'readonly', (s) => s.getAll() as IDBRequest<RecentSong[]>);
    return all.sort((a, b) => b.at.localeCompare(a.at));
  } catch {
    return [];
  }
}

export async function rememberRecent(r: RecentSong) {
  try {
    await tx('recent', 'readwrite', (s) => s.put(r));
    const all = await listRecent();
    for (const old of all.slice(MAX_RECENT)) await tx('recent', 'readwrite', (s) => s.delete(old.id));
  } catch {
    /* private mode: no recent list */
  }
  recentListeners.forEach((l) => l());
}

export async function forgetRecent(id: string) {
  await tx('recent', 'readwrite', (s) => s.delete(id)).catch(() => undefined);
  recentListeners.forEach((l) => l());
}

export const recentListeners = new Set<() => void>();

export const listQueue = () =>
  tx<QueuedUpload[]>('queue', 'readonly', (s) => s.getAll() as IDBRequest<QueuedUpload[]>).catch(
    () => [] as QueuedUpload[],
  );
export const queueUpload = (q: QueuedUpload) => tx('queue', 'readwrite', (s) => s.put(q));
export const dropQueued = (id: string) => tx('queue', 'readwrite', (s) => s.delete(id));
