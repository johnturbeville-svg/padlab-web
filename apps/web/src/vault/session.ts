/**
 * The open song's file (W11): where it came from, Open / Save / Save As on this device, and saving to the
 * cloud. Windows Chrome and Edge get real Open and Save dialogs and Ctrl+S writes back to the same file
 * (File System Access API); Android Chrome has no save dialog, so saving there downloads the file.
 */
import { useSyncExternalStore } from 'react';
import {
  ImportError,
  PadlabFileError,
  arrangementToSong,
  isImportable,
  readAny,
  readPadlab,
  safeFileName,
  saveToCloud,
  uploadExport,
  writePadlab,
  readUndoFile,
  undoFileBytes,
  UNDO_FILE,
  type CloudLink,
  type PadlabContents,
  type Song,
  NOTE_NAMES,
  blockBars,
  songLength,
  type SyncFolder,
} from '@padlab/model';
import { autosaver, projectFiles, store } from '../state';
import { listQueue, listRecent, dropQueued, queueUpload, rememberRecent, type RecentSong } from './db';
import { GoogleError, googleConnected, googleDrive } from './google';
import { rememberedStandIn } from './importMap';
import { recordPlace, restorePlace, setCurrentSongId } from './places';

// ---------------- device name and default save location (per device) ----------------

const DEVICE_KEY = 'padlab.deviceName';
const WHERE_KEY = 'padlab.saveTo';
const read = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* private mode */
  }
};

export function guessDevice(): string {
  const ua = navigator.userAgent;
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Android phone' : 'Android tablet';
  if (/Windows/.test(ua)) return 'Windows PC';
  if (/Mac/.test(ua)) return 'Mac';
  return 'This device';
}
export const deviceName = () => read(DEVICE_KEY) || guessDevice();
export const setDeviceName = (n: string) => {
  write(DEVICE_KEY, n.trim().slice(0, 40));
  emit();
};
export type SaveTo = 'device' | 'google';
export const saveTo = (): SaveTo => (read(WHERE_KEY) === 'google' ? 'google' : 'device');
export const setSaveTo = (w: SaveTo) => {
  write(WHERE_KEY, w);
  emit();
};

// ---------------- the open song's file ----------------

export interface CurrentFile {
  fileName: string;
  where: 'new' | 'device' | 'google';
  handle?: FileSystemFileHandle;
  link?: CloudLink;
  /** store.revision when it was last opened or saved (so CLOUD can say "unsaved changes"). */
  savedRevision: number;
}

let current: CurrentFile = { fileName: '', where: 'new', savedRevision: 0 };
let version = 0;
const listeners = new Set<() => void>();
function emit() {
  version++;
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const currentFile = () => current;
/** Re-renders when the open file, device name or save location changes. */
export function useVault(): CurrentFile {
  useSyncExternalStore(subscribe, () => version);
  return current;
}

const CURRENT_KEY = 'padlab.currentFile';
const persist = () =>
  write(
    CURRENT_KEY,
    JSON.stringify({ fileName: current.fileName, where: current.where, link: current.link }),
  );
const setCurrent = (c: Partial<CurrentFile>) => {
  current = { ...current, ...c };
  persist();
  emit();
};

/**
 * After CONTINUE THIS SONG (crash recovery), point Save back at the file the autosave came from:
 * the Drive link, or this device's file handle from the recent list.
 */
export async function restoreCurrentFile() {
  try {
    const saved = JSON.parse(read(CURRENT_KEY) ?? 'null') as Pick<
      CurrentFile,
      'fileName' | 'where' | 'link'
    > | null;
    if (!saved || saved.where === 'new') return;
    const handle =
      saved.where === 'device'
        ? (await listRecent()).find((r) => r.id === `device:${saved.fileName}`)?.handle
        : undefined;
    current = { ...saved, handle, savedRevision: -1 };
    emit();
  } catch {
    /* nothing to restore */
  }
}

export const fileNameFor = (song: Song) => `${safeFileName(song.meta.title)}.padlab`;

/** The bytes to save: the song stamped with this device and time, plus its audio. */
export function songBytes(): Uint8Array {
  const song = structuredClone(store.get());
  song.meta.device = deviceName();
  song.meta.modified = new Date().toISOString();
  return writePadlab(song, { ...Object.fromEntries(projectFiles), [UNDO_FILE]: undoFileBytes(store) });
}

/** What a PROJECTS card says about a song: tempo, key, length, tracks. */
export function songSummary(s: Song): string {
  const bars = songLength(s) || (s.blocks[0] ? blockBars(s, s.blocks[0]) : 0);
  const key = `${NOTE_NAMES[s.notebook.key.root]} ${s.notebook.key.scale}`;
  return `${s.transport.bpm} BPM · ${key} · ${bars} bar${bars === 1 ? '' : 's'} · ${s.tracks.length} tracks`;
}

/**
 * Puts the open song on the recent list. After a save the app's place is recorded for it; after an open the place
 * it was left at is restored, once the opener's own screen change has happened (Windows onOpenedFile).
 */
const remember = (
  r: Partial<RecentSong> & Pick<RecentSong, 'id' | 'fileName' | 'where'>,
  how: 'saved' | 'opened',
) => {
  const s = store.get();
  if (how === 'saved') recordPlace(r.id);
  else setCurrentSongId(r.id);
  return rememberRecent({
    title: s.meta.title,
    device: deviceName(),
    at: new Date().toISOString(),
    color: s.blocks[0]?.color ?? '#3AA0FF',
    summary: songSummary(s),
    ...r,
  }).then(() => {
    // a timer, so the opener's own screen change (it runs as soon as this resolves) comes first
    if (how === 'opened') setTimeout(() => restorePlace(r.id), 0);
  });
};

/** Put a song in the app: replaces the open song (the old one stays in autosave version history). */
export function loadSong(
  c: Pick<PadlabContents, 'song' | 'files'>,
  file: Partial<CurrentFile> & { fileName: string; where: CurrentFile['where'] },
) {
  void autosaver.saveNow('before-open').catch(() => undefined); // the song being replaced goes into history
  setCurrentSongId(null); // a file's own id is set when it goes on the recent list
  projectFiles.clear();
  const { [UNDO_FILE]: undo, ...files } = c.files;
  for (const [k, v] of Object.entries(files)) projectFiles.set(k, v);
  store.load(c.song);
  store.restoreUndo(readUndoFile(undo)); // Ctrl+Z reaches back past the open (Windows C15)
  void autosaver.saveNow('open').catch(() => undefined);
  current = { handle: undefined, link: undefined, ...file, savedRevision: store.revision };
  persist();
  emit();
}

/** Start a fresh song (from START or NEW SONG). */
export function newSongLoaded(song: Song) {
  loadSong({ song, files: {} }, { fileName: '', where: 'new' });
}

export interface OpenResult {
  title: string;
  /** Notes for the person: VST3 stand-ins, an import report. */
  notes: string[];
  /** Another program's file, opened as a new song (its notes are an IMPORT REPORT). */
  imported?: boolean;
}

/** Read a chosen file: a .padlab (or song.json), or another program's project (MIDI, .wrk, .flp…) as a new song. */
export function openBytes(name: string, bytes: Uint8Array, file: Partial<CurrentFile> = {}): OpenResult {
  if (isImportable(name)) {
    const { song, report } = arrangementToSong(readAny(name, bytes, rememberedStandIn));
    loadSong({ song, files: {} }, { fileName: '', where: 'new' });
    return { title: song.meta.title, notes: report, imported: true };
  }
  const c = readPadlab(bytes);
  loadSong(c, { fileName: name, where: 'device', ...file });
  return { title: c.song.meta.title, notes: c.standIns };
}

export const hasFilePicker = () => typeof window.showOpenFilePicker === 'function';
export const hasSavePicker = () => typeof window.showSaveFilePicker === 'function';

const PICKER_TYPES = [
  {
    description: 'PADLAB songs',
    accept: { 'application/x-padlab': ['.padlab'] as `.${string}`[] },
  },
];

/** The Open dialog (or Android's file chooser). Also takes MIDI files. Returns null if cancelled. */
export async function openFromDevice(): Promise<OpenResult | null> {
  if (hasFilePicker()) {
    let handle: FileSystemFileHandle | undefined;
    try {
      [handle] = await window.showOpenFilePicker!({
        id: 'padlab-songs',
        types: [
          {
            description: 'PADLAB songs, MIDI and other programs’ projects',
            accept: {
              'application/octet-stream': [
                '.padlab',
                '.json',
                '.mid',
                '.midi',
                '.wrk',
                '.flp',
                '.dawproject',
                '.als',
                '.rpp',
              ],
            },
          },
        ],
      });
    } catch {
      return null; // cancelled
    }
    if (!handle) return null;
    const f = await handle.getFile();
    const res = openBytes(f.name, new Uint8Array(await f.arrayBuffer()), { handle });
    if (/\.padlab$/i.test(f.name))
      await remember({ id: `device:${f.name}`, fileName: f.name, where: 'device', handle }, 'opened');
    return res;
  }
  const f = await chooseFile('.padlab,.json,.mid,.midi,.wrk,.flp,.dawproject,.als,.rpp');
  if (!f) return null;
  const res = openBytes(f.name, new Uint8Array(await f.arrayBuffer()));
  if (/\.padlab$/i.test(f.name))
    await remember({ id: `device:${f.name}`, fileName: f.name, where: 'device' }, 'opened');
  return res;
}

/** Plain file chooser (Android, and any browser without the Open dialog). */
export function chooseFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.style.display = 'none';
    input.dataset.testid = 'file-input';
    document.body.appendChild(input);
    input.addEventListener('change', () => {
      resolve(input.files?.[0] ?? null);
      input.remove();
    });
    input.addEventListener('cancel', () => {
      resolve(null);
      input.remove();
    });
    input.click();
  });
}

/** Download bytes as a file (Android save, exports). */
export function download(name: string, bytes: Uint8Array, mime = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Save on this device. `saveAs` always asks where; otherwise Ctrl+S writes back to the same file. */
export async function saveToDevice(saveAs = false): Promise<string | null> {
  const bytes = songBytes();
  const rev = store.revision;
  let handle = !saveAs && current.where === 'device' ? current.handle : undefined;
  if (!handle && hasSavePicker()) {
    try {
      handle = await window.showSaveFilePicker!({
        id: 'padlab-songs',
        suggestedName:
          current.where === 'device' && current.fileName ? current.fileName : fileNameFor(store.get()),
        types: PICKER_TYPES,
      });
    } catch {
      return null; // cancelled
    }
  }
  let name: string;
  if (handle) {
    // createWritable writes to a temporary file and swaps it in on close (the native "atomic rename").
    const w = await handle.createWritable();
    await w.write(bytes as Uint8Array<ArrayBuffer>);
    await w.close();
    name = handle.name;
  } else {
    name = fileNameFor(store.get());
    download(name, bytes, 'application/x-padlab');
  }
  setCurrent({ fileName: name, where: 'device', handle, link: undefined, savedRevision: rev });
  await remember({ id: `device:${name}`, fileName: name, where: 'device', handle }, 'saved');
  return name;
}

/** Reopen a recent song saved on this device (asks the browser for permission again if needed). */
export async function openRecentDevice(r: RecentSong): Promise<OpenResult | null> {
  if (!r.handle) return null;
  const h = r.handle as FileSystemFileHandle & {
    queryPermission?: (o: { mode: string }) => Promise<PermissionState>;
    requestPermission?: (o: { mode: string }) => Promise<PermissionState>;
  };
  if (h.queryPermission && (await h.queryPermission({ mode: 'readwrite' })) !== 'granted') {
    if ((await h.requestPermission?.({ mode: 'readwrite' })) !== 'granted') return null;
  }
  const f = await h.getFile();
  const res = openBytes(f.name, new Uint8Array(await f.arrayBuffer()), { handle: h });
  await remember({ id: r.id, fileName: f.name, where: 'device', handle: h }, 'opened');
  return res;
}

// ---------------- Google Drive ----------------

export interface CloudSaved {
  name: string;
  keptBoth: boolean;
  queued: boolean;
}

const isNetworkError = (e: unknown) =>
  e instanceof TypeError || (!navigator.onLine && !(e instanceof GoogleError));

/** Save the song to /PADLAB/Projects in Google Drive (never overwriting someone else's newer save). */
export async function saveToGoogle(): Promise<CloudSaved> {
  const bytes = songBytes();
  const rev = store.revision;
  const fileName = current.where === 'google' && current.link ? current.link.name : fileNameFor(store.get());
  const link = current.where === 'google' ? (current.link ?? null) : null;
  try {
    const r = await saveToCloud(googleDrive, link, fileName, bytes, deviceName());
    setCurrent({
      fileName: r.file.name,
      where: 'google',
      link: r.link,
      handle: undefined,
      savedRevision: rev,
    });
    await remember(
      { id: `google:${r.file.id}`, fileName: r.file.name, where: 'google', link: r.link },
      'saved',
    );
    return { name: r.file.name, keptBoth: r.keptBoth, queued: false };
  } catch (e) {
    if (!isNetworkError(e)) throw e;
    // Offline: keep it and upload when the network is back (autosave already has it on this device).
    await queueUpload({ id: `q${Date.now()}`, fileName, bytes, link, at: new Date().toISOString() });
    setCurrent({ savedRevision: rev });
    return { name: fileName, keptBoth: false, queued: true };
  }
}

/** Upload saves that were made while offline. Returns how many went up. */
export async function flushQueue(): Promise<number> {
  if (!googleConnected() || !navigator.onLine) return 0;
  let done = 0;
  for (const q of (await listQueue()).sort((a, b) => a.at.localeCompare(b.at))) {
    try {
      const r = await saveToCloud(googleDrive, q.link, q.fileName, q.bytes, deviceName(), new Date(q.at));
      await dropQueued(q.id);
      if (current.where === 'google' && current.link?.fileId === q.link?.fileId)
        setCurrent({ link: r.link, fileName: r.file.name });
      done++;
    } catch {
      break;
    }
  }
  return done;
}

export async function openFromGoogle(fileId: string, name: string): Promise<OpenResult> {
  const file = await googleDrive.get(fileId);
  if (!file) throw new GoogleError('That song is no longer in Google Drive.', 404);
  const bytes = await googleDrive.download(fileId);
  const link: CloudLink = { provider: 'google', fileId, name: file.name, version: file.version };
  const res = openBytes(name, bytes, { where: 'google', link, fileName: file.name });
  await remember({ id: `google:${fileId}`, fileName: file.name, where: 'google', link }, 'opened');
  return res;
}

/** EXPORT and NOTES exports → /PADLAB/<folder> in Google Drive. */
export async function exportToGoogle(folder: SyncFolder, name: string, bytes: Uint8Array, mime: string) {
  return uploadExport(googleDrive, folder, name, bytes, mime);
}

/** Ctrl+S: back to where the song came from, else the default save location. */
export async function quickSave(): Promise<string> {
  if (current.where === 'google' || (current.where === 'new' && saveTo() === 'google' && googleConnected())) {
    const r = await saveToGoogle();
    return r.queued
      ? `You're offline. “${r.name}” will upload to Google Drive when you're back online.`
      : r.keptBoth
        ? `Someone else saved this song in Google Drive, so yours was kept as “${r.name}”. Both are there.`
        : `Saved “${r.name}” to Google Drive.`;
  }
  const n = await saveToDevice(false);
  return n ? (hasSavePicker() ? `Saved “${n}”.` : `Downloaded “${n}”.`) : 'Save cancelled.';
}

export function describeOpenError(e: unknown): string {
  if (e instanceof PadlabFileError || e instanceof ImportError || e instanceof GoogleError) return e.message;
  return 'That file could not be opened.';
}
