/**
 * VAULT (W11): file names, the PADLAB sync folders and the "never overwrite — keep both" rule.
 * Every cloud provider (Google Drive now; OneDrive, Dropbox and Box later) implements CloudDrive,
 * so the save/open rules live here once and are unit-tested against MemoryDrive.
 */

/** Folders PADLAB keeps inside /PADLAB on every provider (native M11). */
export const SYNC_FOLDERS = [
  'Projects',
  'Mixes',
  'Masters',
  'Stems',
  'MIDI',
  'Samples',
  'Presets',
  'Notes',
] as const;
export type SyncFolder = (typeof SYNC_FOLDERS)[number];

/** A song title made safe as a file name on Windows, Android and every cloud. */
export function safeFileName(title: string): string {
  const s = title
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[. ]+$/, '')
    .trim()
    .slice(0, 80)
    .trim();
  return s || 'Untitled Song';
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** "Song (Latitude 2026-12-08 17.05).padlab" — the second copy when two devices saved the same song. */
export function keepBothName(fileName: string, device: string, when: Date): string {
  const dot = fileName.lastIndexOf('.');
  const base = dot > 0 ? fileName.slice(0, dot) : fileName;
  const ext = dot > 0 ? fileName.slice(dot) : '';
  const stamp = `${when.getFullYear()}-${pad2(when.getMonth() + 1)}-${pad2(when.getDate())} ${pad2(when.getHours())}.${pad2(when.getMinutes())}`;
  return `${base} (${safeFileName(device)} ${stamp})${ext}`;
}

/** "Mix.wav" → "Mix (2).wav" when "Mix.wav" is taken, and so on. */
export function uniqueName(fileName: string, taken: Iterable<string>): string {
  const set = new Set([...taken].map((t) => t.toLowerCase()));
  if (!set.has(fileName.toLowerCase())) return fileName;
  const dot = fileName.lastIndexOf('.');
  const base = dot > 0 ? fileName.slice(0, dot) : fileName;
  const ext = dot > 0 ? fileName.slice(dot) : '';
  for (let i = 2; ; i++) {
    const n = `${base} (${i})${ext}`;
    if (!set.has(n.toLowerCase())) return n;
  }
}

export interface CloudFile {
  id: string;
  name: string;
  /** ISO time the file last changed. */
  modified: string;
  size?: number;
  /** Changes every time the file's content changes (Drive's `version`, Dropbox's `rev`, …). */
  version: string;
}

/** What one cloud provider must do for VAULT. Paths are always /PADLAB/<folder>/<name>. */
export interface CloudDrive {
  readonly provider: string;
  list(folder: SyncFolder): Promise<CloudFile[]>;
  /** The file's current details, or null if it was deleted or moved to the bin. */
  get(id: string): Promise<CloudFile | null>;
  download(id: string): Promise<Uint8Array>;
  create(folder: SyncFolder, name: string, bytes: Uint8Array, mime: string): Promise<CloudFile>;
  update(id: string, bytes: Uint8Array, mime: string): Promise<CloudFile>;
}

/** Where the open song lives in a cloud, and which version of it we last saw. */
export interface CloudLink {
  provider: string;
  fileId: string;
  name: string;
  version: string;
}

export const PADLAB_MIME = 'application/x-padlab';

export interface CloudSaveResult {
  file: CloudFile;
  link: CloudLink;
  /** True when someone else changed the file since we opened it, so this save became a second copy. */
  keptBoth: boolean;
}

/**
 * Save a song to a cloud and never overwrite someone else's work:
 * - the song came from this cloud and nobody changed it since → update it in place;
 * - somebody changed it (another device saved) → keep both: save ours as a second file;
 * - it is new to this cloud → create it; if the name is taken by a different song, keep both.
 */
export async function saveToCloud(
  drive: CloudDrive,
  link: CloudLink | null,
  fileName: string,
  bytes: Uint8Array,
  device: string,
  now = new Date(),
): Promise<CloudSaveResult> {
  const linkFor = (file: CloudFile): CloudLink => ({
    provider: drive.provider,
    fileId: file.id,
    name: file.name,
    version: file.version,
  });
  if (link && link.provider === drive.provider) {
    const current = await drive.get(link.fileId);
    if (current && current.version === link.version) {
      const file = await drive.update(link.fileId, bytes, PADLAB_MIME);
      return { file, link: linkFor(file), keptBoth: false };
    }
    if (current) {
      const taken = (await drive.list('Projects')).map((f) => f.name);
      const name = uniqueName(keepBothName(current.name, device, now), taken);
      const file = await drive.create('Projects', name, bytes, PADLAB_MIME);
      return { file, link: linkFor(file), keptBoth: true };
    }
    // Deleted in the cloud since we opened it: save it again as a new file.
  }
  const taken = (await drive.list('Projects')).map((f) => f.name);
  const clash = taken.some((t) => t.toLowerCase() === fileName.toLowerCase());
  const name = clash ? uniqueName(keepBothName(fileName, device, now), taken) : fileName;
  const file = await drive.create('Projects', name, bytes, PADLAB_MIME);
  return { file, link: linkFor(file), keptBoth: clash };
}

/** Put an export (mix, master, MIDI, notes) in its folder without replacing anything already there. */
export async function uploadExport(
  drive: CloudDrive,
  folder: SyncFolder,
  fileName: string,
  bytes: Uint8Array,
  mime: string,
): Promise<CloudFile> {
  const taken = (await drive.list(folder)).map((f) => f.name);
  return drive.create(folder, uniqueName(fileName, taken), bytes, mime);
}

/** An in-memory cloud for tests and for trying VAULT without signing in. */
export class MemoryDrive implements CloudDrive {
  readonly provider: string;
  private files = new Map<string, CloudFile & { folder: SyncFolder; bytes: Uint8Array }>();
  private next = 1;
  private clock = 0;
  constructor(provider = 'memory') {
    this.provider = provider;
  }
  private stamp() {
    return new Date(Date.UTC(2026, 0, 1) + ++this.clock * 1000).toISOString();
  }
  private pub(f: CloudFile): CloudFile {
    return { id: f.id, name: f.name, modified: f.modified, size: f.size, version: f.version };
  }
  list(folder: SyncFolder) {
    return Promise.resolve(
      [...this.files.values()]
        .filter((f) => f.folder === folder)
        .map((f) => this.pub(f))
        .sort((a, b) => b.modified.localeCompare(a.modified)),
    );
  }
  get(id: string) {
    const f = this.files.get(id);
    return Promise.resolve(f ? this.pub(f) : null);
  }
  download(id: string) {
    const f = this.files.get(id);
    return f ? Promise.resolve(f.bytes.slice()) : Promise.reject(new Error('File not found'));
  }
  create(folder: SyncFolder, name: string, bytes: Uint8Array) {
    const id = `f${this.next++}`;
    const f = {
      id,
      name,
      folder,
      bytes: bytes.slice(),
      size: bytes.length,
      modified: this.stamp(),
      version: '1',
    };
    this.files.set(id, f);
    return Promise.resolve(this.pub(f));
  }
  update(id: string, bytes: Uint8Array) {
    const f = this.files.get(id);
    if (!f) return Promise.reject(new Error('File not found'));
    f.bytes = bytes.slice();
    f.size = bytes.length;
    f.modified = this.stamp();
    f.version = String(Number(f.version) + 1);
    return Promise.resolve(this.pub(f));
  }
  remove(id: string) {
    this.files.delete(id);
  }
}
