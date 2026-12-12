/**
 * A small IndexedDB store for CLOUD: recent songs (with their file handles, which can't live in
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
  /** "92 BPM · A minor · 32 bars · 16 tracks" (PROJECTS cards; Windows reads it from the file). */
  summary?: string;
  /** Pinned to the top of PROJECTS (Windows "pinnedProjects"); never dropped from the list. */
  pinned?: boolean;
}

/** One of My Templates: a .padlab kept in the browser. */
export interface MyTemplate {
  id: string;
  name: string;
  kind: 'sounds' | 'patterns' | 'project';
  at: string;
  bytes: Uint8Array;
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
    const req = indexedDB.open(DB, 3);
    req.onupgradeneeded = (e) => {
      if (e.oldVersion < 1) {
        req.result.createObjectStore('recent', { keyPath: 'id' });
        req.result.createObjectStore('queue', { keyPath: 'id' });
      }
      if (e.oldVersion < 2) req.result.createObjectStore('templates', { keyPath: 'id' });
      if (e.oldVersion < 3) req.result.createObjectStore('handles', { keyPath: 'id' });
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

/** Recent songs, pinned ones first, then newest first. */
export async function listRecent(): Promise<RecentSong[]> {
  try {
    const all = await tx<RecentSong[]>('recent', 'readonly', (s) => s.getAll() as IDBRequest<RecentSong[]>);
    return all.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.at.localeCompare(a.at));
  } catch {
    return [];
  }
}

export async function rememberRecent(r: RecentSong) {
  try {
    const was = await tx<RecentSong | undefined>(
      'recent',
      'readonly',
      (s) => s.get(r.id) as IDBRequest<RecentSong | undefined>,
    );
    await tx('recent', 'readwrite', (s) => s.put({ ...r, pinned: r.pinned ?? was?.pinned }));
    const unpinned = (await listRecent()).filter((x) => !x.pinned);
    for (const old of unpinned.slice(MAX_RECENT)) await tx('recent', 'readwrite', (s) => s.delete(old.id));
  } catch {
    /* private mode: no recent list */
  }
  recentListeners.forEach((l) => l());
}

export async function forgetRecent(id: string) {
  await tx('recent', 'readwrite', (s) => s.delete(id)).catch(() => undefined);
  recentListeners.forEach((l) => l());
}

export async function setPinned(r: RecentSong, pinned: boolean) {
  await tx('recent', 'readwrite', (s) => s.put({ ...r, pinned })).catch(() => undefined);
  recentListeners.forEach((l) => l());
}

export const recentListeners = new Set<() => void>();

/** Folder handles kept in the browser (the Kit Samples folder), so it is chosen once. */
export const getHandle = (id: string) =>
  tx<{ id: string; handle: FileSystemDirectoryHandle } | undefined>(
    'handles',
    'readonly',
    (s) => s.get(id) as IDBRequest,
  )
    .then((r) => r?.handle ?? null)
    .catch(() => null);
export const putHandle = (id: string, handle: FileSystemDirectoryHandle) =>
  tx('handles', 'readwrite', (s) => s.put({ id, handle }));
export const dropHandle = (id: string) => tx('handles', 'readwrite', (s) => s.delete(id));

export const listTemplates = () =>
  tx<MyTemplate[]>('templates', 'readonly', (s) => s.getAll() as IDBRequest<MyTemplate[]>)
    .then((all) => all.sort((a, b) => a.name.localeCompare(b.name)))
    .catch(() => [] as MyTemplate[]);
export const saveTemplate = (t: MyTemplate) => tx('templates', 'readwrite', (s) => s.put(t));
export const deleteTemplate = (id: string) => tx('templates', 'readwrite', (s) => s.delete(id));

export const listQueue = () =>
  tx<QueuedUpload[]>('queue', 'readonly', (s) => s.getAll() as IDBRequest<QueuedUpload[]>).catch(
    () => [] as QueuedUpload[],
  );
export const queueUpload = (q: QueuedUpload) => tx('queue', 'readwrite', (s) => s.put(q));
export const dropQueued = (id: string) => tx('queue', 'readwrite', (s) => s.delete(id));
