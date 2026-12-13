import { useEffect, useState } from 'react';
import { SoundLibrary, instrumentFromKey, type Engine } from '@padlab/engine';
import { frozenBlockFiles, type Instrument, type Song } from '@padlab/model';
import type { InstrumentEntry } from '@padlab/soundlib';
import { projectFiles, store } from './state';
import { loadUserKits, userKitSlot } from './kitSamples';

/**
 * The sound library on this device (W04). Instruments download the first time a song uses them, then stay in
 * the browser's offline cache. The library address can be changed with VITE_SOUNDS_URL (e.g. a separate host).
 */
export const library = new SoundLibrary(
  new URL(import.meta.env.VITE_SOUNDS_URL ?? '/sounds/', location.href).href,
);

/** What each engine has loaded (the live engine, and offline engines used for ANALYZE and EXPORT). */
interface EngineSounds {
  loaded: Map<string, number>; // library id → engine slot
  loading: Map<string, Promise<number | undefined>>;
  /** Audio file path → engine sample slot, for those exact bytes (another song may reuse the name). */
  audioSlots: Map<string, { bytes: Uint8Array; slot: number }>;
  audioLoading: Set<string>;
}
const perEngine = new WeakMap<Engine, EngineSounds>();
function stateOf(engine: Engine): EngineSounds {
  let s = perEngine.get(engine);
  if (!s)
    perEngine.set(
      engine,
      (s = { loaded: new Map(), loading: new Map(), audioSlots: new Map(), audioLoading: new Set() }),
    );
  return s;
}
let liveEngine: Engine | null = null;
/** The engine the UI plays through (isLoaded() answers for it). */
export const setLiveEngine = (e: Engine) => {
  liveEngine = e;
};
export interface LoadState {
  id: string;
  name: string;
  loadedBytes: number;
  totalBytes: number;
  error?: string;
}
let progress: LoadState[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Engine slot for a sound, if its library instrument is loaded in that engine. */
export const resolverFor =
  (engine: Engine) =>
  (inst: Instrument): number | undefined => {
    const own = userKitSlot(engine, inst); // John's Kit Samples win over PADLAB's kits
    if (own !== undefined) return own;
    const e = library.forInstrument(inst);
    return e ? stateOf(engine).loaded.get(e.id) : undefined;
  };

// ---------- audio files for ARRANGE audio clips ----------
export const audioSlotFor = (engine: Engine) => (path: string) => {
  const a = stateOf(engine).audioSlots.get(path);
  return a && a.bytes === projectFiles.get(path) ? a.slot : undefined;
};

/** Decodes and hands to the engine every audio file the song's clips use (once each). */
export async function loadSongAudio(engine: Engine, onLoaded: () => void, song: Song = store.get()) {
  const { audioSlots, audioLoading } = stateOf(engine);
  const paths = new Set([
    ...song.arrange.clips.flatMap((c) => (c.audio ? [c.audio] : [])),
    ...song.tracks.flatMap((t) => [...frozenBlockFiles(t).values()]), // FREEZE renders
  ]);
  for (const path of paths) {
    const bytes = projectFiles.get(path);
    if (!bytes || audioSlots.get(path)?.bytes === bytes || audioLoading.has(path)) continue;
    audioLoading.add(path);
    try {
      const buf = await engine.context.decodeAudioData(bytes.slice().buffer);
      const ch = Math.min(2, buf.numberOfChannels),
        frames = buf.length,
        pcm = new Int16Array(frames * ch);
      for (let c = 0; c < ch; c++) {
        const src = buf.getChannelData(c);
        for (let i = 0, j = c; i < frames; i++, j += ch) {
          const v = src[i]!;
          pcm[j] = v >= 1 ? 32767 : v <= -1 ? -32768 : (v * 32767) | 0;
        }
      }
      audioSlots.set(path, { bytes, slot: await engine.loadAudio(pcm, frames, ch) });
      onLoaded();
    } catch (e) {
      progress = [
        ...progress,
        {
          id: path,
          name: path.replace(/^audio\//, ''),
          loadedBytes: 0,
          totalBytes: 0,
          error: e instanceof Error ? e.message : String(e),
        },
      ];
      emit();
    } finally {
      audioLoading.delete(path);
    }
  }
}

export function isLoaded(id: string) {
  return !!liveEngine && stateOf(liveEngine).loaded.has(id);
}

export function loadInstrument(
  engine: Engine,
  entry: InstrumentEntry,
  onLoaded: () => void,
): Promise<number | undefined> {
  const { loaded, loading } = stateOf(engine);
  if (loaded.has(entry.id)) return Promise.resolve(loaded.get(entry.id));
  const existing = loading.get(entry.id);
  if (existing) return existing;
  const state: LoadState = {
    id: entry.id,
    name: entry.name,
    loadedBytes: 0,
    totalBytes: library.downloadBytes(entry),
  };
  progress = [...progress, state];
  emit();
  const p = library
    .decode(entry, engine.context, (got, total) => {
      state.loadedBytes = got;
      state.totalBytes = total;
      progress = [...progress];
      emit();
    })
    .then((d) => engine.loadInstrument(d))
    .then((slot) => {
      loaded.set(entry.id, slot);
      progress = progress.filter((x) => x !== state);
      emit();
      onLoaded();
      return slot;
    })
    .catch((err: unknown) => {
      state.error = err instanceof Error ? err.message : String(err);
      progress = [...progress];
      emit();
      return undefined;
    })
    .finally(() => loading.delete(entry.id));
  loading.set(entry.id, p);
  return p;
}

/** Puts a sound into the live engine before a track switches to it (3 s at most), so its first hit isn't a stand-in. */
export async function readySound(inst: Instrument) {
  const e = liveEngine && library.forInstrument(inst);
  if (liveEngine && e)
    await Promise.race([loadInstrument(liveEngine, e, () => {}), new Promise((r) => setTimeout(r, 3000))]);
}

/** Downloads every library instrument a song uses (the current one unless given), one at a time. */
export async function loadSongInstruments(engine: Engine, onLoaded: () => void, song: Song = store.get()) {
  const userKits = loadUserKits(engine, song, onLoaded);
  if (!(await library.loadManifest())) return userKits;
  const wanted = new Map<string, InstrumentEntry>();
  const insts = [
    ...song.tracks.map((t) => t.instrument),
    // Re-voiced Blocks play their own sounds too.
    ...song.blocks.flatMap((b) =>
      Object.entries(b.voicing ?? {}).map(([tid, key]) =>
        instrumentFromKey(key, song.tracks.find((t) => t.id === tid)?.kitPiece),
      ),
    ),
  ];
  for (const inst of insts) {
    const e = library.forInstrument(inst);
    if (e && !stateOf(engine).loaded.has(e.id)) wanted.set(e.id, e);
  }
  for (const e of wanted.values()) await loadInstrument(engine, e, onLoaded);
  await userKits;
}

/**
 * Startup (Windows: the splash stays while the sounds load): downloads and decodes the library instruments the
 * song uses before any audio may start, into the browser's decoded-sound store, so the engine loads them at once
 * after the first tap. Decoding runs in an OfflineAudioContext at this device's sample rate (no click needed).
 */
export async function prewarmSounds(onStep: (done: number, total: number, name: string) => void) {
  if (!(await library.loadManifest())) return;
  const ac = new AudioContext();
  const sr = ac.sampleRate;
  void ac.close();
  const ctx = new OfflineAudioContext(1, 128, sr);
  const entries = new Map<string, InstrumentEntry>();
  for (const t of store.get().tracks) {
    const e = library.forInstrument(t.instrument);
    if (e) entries.set(e.id, e);
  }
  const list = [...entries.values()];
  for (const [i, e] of list.entries()) {
    onStep(i, list.length, e.name);
    await library.decode(e, ctx).catch(() => undefined); // a failed sound loads (or says so) when it is played
  }
  onStep(list.length, list.length, '');
}

/** Download progress for the UI. */
export function useLibraryProgress(): LoadState[] {
  const [, bump] = useState(0);
  useEffect(() => {
    const l = () => bump((n) => n + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  return progress;
}
