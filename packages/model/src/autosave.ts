/**
 * Autosave (native M02, web blueprint "Working copy"): every 2 minutes and on every screen change,
 * only when something changed; the last 20 versions are kept. Storage is pluggable: the app uses
 * the browser's private storage (OPFS); tests use MemoryStorage.
 */
import type { Song } from './types';
import { readPadlab, writePadlab } from './file';
import type { SongStore } from './store';

export interface AutosaveStorage {
  write(name: string, data: Uint8Array): Promise<void>;
  read(name: string): Promise<Uint8Array | null>;
  list(): Promise<string[]>;
  remove(name: string): Promise<void>;
}

export const AUTOSAVE_INTERVAL_MS = 2 * 60 * 1000;
export const KEEP_VERSIONS = 20;
const CURRENT = 'current.padlab';
const STATE = 'state.json';
const enc = new TextEncoder();
const dec = new TextDecoder();

export class Autosaver {
  private lastSavedRevision = -1;
  private timer: ReturnType<typeof setInterval> | null = null;
  private busy: Promise<void> = Promise.resolve();
  /** Why the last save ran ('timer', 'screen', 'hidden'…), for diagnostics. */
  lastReason = '';

  constructor(
    private readonly store: SongStore,
    private readonly storage: AutosaveStorage,
    private readonly files: () => Record<string, Uint8Array> = () => ({}),
  ) {}

  start(intervalMs = AUTOSAVE_INTERVAL_MS): void {
    this.stop();
    this.timer = setInterval(() => void this.saveNow('timer').catch(() => undefined), intervalMs);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Call on every screen change. */
  onScreenChange(): Promise<void> {
    return this.saveNow('screen');
  }

  /** Mark the current revision as saved without writing (e.g. right after opening a file). */
  markClean(): void {
    this.lastSavedRevision = this.store.revision;
  }

  /**
   * Saves if anything changed since the last save (or always, with `force`: project files changed). Saves never overlap. The song is captured right now
   * (not when the write runs), so calling this just before opening another song keeps the old one.
   */
  saveNow(reason: string, force = false): Promise<void> {
    if (!force && this.store.revision === this.lastSavedRevision) return this.busy;
    const rev = this.store.revision;
    const song = this.store.get();
    const files = this.files();
    this.lastSavedRevision = rev;
    // A failed save (storage full) must not block every later one: chain on from success or failure.
    this.busy = this.busy
      .catch(() => undefined)
      .then(async () => {
        this.lastReason = reason;
        const bytes = writePadlab(song, files);
        const savedAt = new Date().toISOString();
        try {
          // Write the version first, then the current copy, then the state file: a crash at any point
          // still leaves a readable song.
          await this.storage.write(`v-${savedAt.replace(/[:.]/g, '-')}.padlab`, bytes);
          await this.storage.write(CURRENT, bytes);
          await this.storage.write(STATE, enc.encode(JSON.stringify({ savedAt, title: song.meta.title })));
          await this.prune();
        } catch (e) {
          if (this.lastSavedRevision === rev) this.lastSavedRevision = -1; // try again next time
          throw e;
        }
      });
    return this.busy;
  }

  private async prune() {
    const versions = (await this.storage.list()).filter((n) => n.startsWith('v-')).sort();
    for (const old of versions.slice(0, Math.max(0, versions.length - KEEP_VERSIONS)))
      await this.storage.remove(old);
  }
}

/** What to offer on launch: the last autosaved song, if any (crash recovery). */
export async function findRecovery(
  storage: AutosaveStorage,
): Promise<{ song: Song; files: Record<string, Uint8Array>; savedAt: string; title: string } | null> {
  const bytes = await storage.read(CURRENT);
  if (!bytes) return null;
  try {
    const { song, files } = readPadlab(bytes);
    const stateBytes = await storage.read(STATE);
    const state = stateBytes
      ? (JSON.parse(dec.decode(stateBytes)) as { savedAt: string; title: string })
      : { savedAt: '', title: song.meta.title };
    return { song, files, savedAt: state.savedAt, title: state.title };
  } catch {
    return null;
  }
}

export async function listVersions(storage: AutosaveStorage): Promise<string[]> {
  return (await storage.list())
    .filter((n) => n.startsWith('v-'))
    .sort()
    .reverse();
}

export class MemoryStorage implements AutosaveStorage {
  readonly data = new Map<string, Uint8Array>();
  async write(name: string, d: Uint8Array) {
    this.data.set(name, d.slice());
  }
  async read(name: string) {
    return this.data.get(name) ?? null;
  }
  async list() {
    return [...this.data.keys()];
  }
  async remove(name: string) {
    this.data.delete(name);
  }
}

/** Browser private storage (OPFS). Writes go to a temp file then replace the target. */
export class OpfsStorage implements AutosaveStorage {
  constructor(private readonly folder = 'autosave') {}

  private async dir(): Promise<FileSystemDirectoryHandle> {
    const root = await navigator.storage.getDirectory();
    return root.getDirectoryHandle(this.folder, { create: true });
  }

  async write(name: string, data: Uint8Array): Promise<void> {
    const d = await this.dir();
    const tmp = await d.getFileHandle(name + '.tmp', { create: true });
    const w = await tmp.createWritable();
    await w.write(data as unknown as BufferSource);
    await w.close();
    const moved = tmp as FileSystemFileHandle & { move?: (name: string) => Promise<void> };
    if (moved.move) {
      await moved.move(name); // Chrome/Edge: atomic replace
    } else {
      const fh = await d.getFileHandle(name, { create: true });
      const w2 = await fh.createWritable();
      await w2.write(data as unknown as BufferSource);
      await w2.close();
      await d.removeEntry(name + '.tmp');
    }
  }

  async read(name: string): Promise<Uint8Array | null> {
    try {
      const fh = await (await this.dir()).getFileHandle(name);
      return new Uint8Array(await (await fh.getFile()).arrayBuffer());
    } catch {
      return null;
    }
  }

  async list(): Promise<string[]> {
    const out: string[] = [];
    const d = (await this.dir()) as FileSystemDirectoryHandle & { keys(): AsyncIterable<string> };
    for await (const k of d.keys()) if (!k.endsWith('.tmp')) out.push(k);
    return out;
  }

  async remove(name: string): Promise<void> {
    try {
      await (await this.dir()).removeEntry(name);
    } catch {
      /* already gone */
    }
  }
}

/** Ask the browser not to clear our storage when space runs low. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}
