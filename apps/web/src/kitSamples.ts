/**
 * Kit Samples (Windows KitSamples, John 2026-11-24): John's own drum samples play the GM kits. He picks a folder (or
 * the files, on a tablet) once per browser; PADLAB keeps copies of the pieces it uses in its own storage (origin
 * private file system, John 2026-12-12), so they replace the built-in drums in every song from then on, with no
 * folder permission to grant again. Pieces load into each engine as one sampler instrument per kit; pieces the
 * samples don't have keep the built-in sound. Never shipped with the app: they are his, from commercial packs.
 */
import { useEffect, useState } from 'react';
import {
  STARTER_KICK,
  layerVelocity,
  piecesForKit,
  planKitSamples,
  type Instrument,
  type KitPlan,
  type Song,
} from '@padlab/model';
import type { DecodedInstrument, Engine } from '@padlab/engine';

const STORE = 'kit-samples'; // folder in PADLAB's own storage
const NAME_KEY = 'padlab.kitSamples.name';
const AUDIO = /\.(wav|ogg|flac|mp3|aiff?)$/i;

export interface KitSamplesState {
  state: 'none' | 'reading' | 'ready' | 'error';
  folder?: string;
  pieces: number;
  kits: number[];
  message?: string;
}
let status: KitSamplesState = { state: 'none', pieces: 0, kits: [] };
let files = new Map<string, File>();
let plan: KitPlan = new Map();
let generation = 0; // bumps when the samples change: engines reload their kits
const listeners = new Set<() => void>();
const set = (s: Partial<KitSamplesState>) => {
  status = { ...status, ...s };
  listeners.forEach((l) => l());
};

/** Called whenever the samples or their state change (the live engine reloads its kits). */
export const onKitSamples = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export function useKitSamples(): KitSamplesState {
  const [, bump] = useState(0);
  useEffect(() => {
    const l = () => bump((n) => n + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  return status;
}

async function walk(dir: FileSystemDirectoryHandle, prefix: string, out: Map<string, File>, depth = 0) {
  for await (const [name, h] of (
    dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }
  ).entries()) {
    if (h.kind === 'file') {
      if (AUDIO.test(name)) out.set(prefix + name, await (h as FileSystemFileHandle).getFile());
    } else if (depth < 1) await walk(h as FileSystemDirectoryHandle, `${prefix}${name}/`, out, depth + 1);
  }
}

/** Plays these samples from now on (`found`: path in the chosen folder → file). */
function playSamples(found: Map<string, File>, folder: string, message?: string) {
  files = found;
  plan = planKitSamples([...found.keys()].map((path) => ({ path })));
  generation++;
  const pieces = new Set<string>();
  for (const [kit, notes] of plan) for (const n of notes.keys()) pieces.add(`${kit}|${n}`);
  set({
    state: 'ready',
    folder,
    pieces: pieces.size,
    kits: [...plan.keys()].sort((a, b) => a - b),
    message: pieces.size
      ? message
      : 'No kit pieces here: name files like “36 Kick Acoustic v1.wav” or “Kick_001.wav”.',
  });
}

/** Keeps copies of the files the kits use in PADLAB's storage (replacing the last set), then plays them. */
async function keep(found: Map<string, File>, folder: string) {
  set({ state: 'reading', folder });
  const used = new Set(
    [...planKitSamples([...found.keys()].map((path) => ({ path }))).values()].flatMap((m) =>
      [...m.values()].flat(),
    ),
  );
  const kept = new Map([...found].filter(([path]) => used.has(path)));
  try {
    const root = await navigator.storage.getDirectory();
    await root.removeEntry(STORE, { recursive: true }).catch(() => undefined);
    const dir = await root.getDirectoryHandle(STORE, { create: true });
    for (const [path, file] of kept) {
      const parts = path.split('/');
      let d = dir;
      for (const sub of parts.slice(0, -1)) d = await d.getDirectoryHandle(sub, { create: true });
      const w = await (await d.getFileHandle(parts.at(-1)!, { create: true })).createWritable();
      await w.write(file);
      await w.close();
    }
    localStorage.setItem(NAME_KEY, folder);
    void navigator.storage.persist?.(); // ask the browser not to clear them when space runs low
    playSamples(kept, folder);
  } catch (e) {
    // still play them now; they just won't be there after a restart
    playSamples(kept, folder, `Not kept for next time: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** At start: the copies kept last time. */
export async function restoreKitSamples() {
  try {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(STORE);
    const found = new Map<string, File>();
    await walk(dir, '', found);
    if (found.size) playSamples(found, localStorage.getItem(NAME_KEY) ?? 'Kit Samples');
  } catch {
    // none kept
  }
}

/** CHOOSE FOLDER… (Chrome / Edge on a computer). */
export async function chooseKitFolder(): Promise<string | null> {
  if (!window.showDirectoryPicker) throw new Error('This browser can’t open folders: use CHOOSE FILES….');
  let h: FileSystemDirectoryHandle;
  try {
    h = await window.showDirectoryPicker({ id: 'padlab-kit-samples', mode: 'read' });
  } catch {
    return null; // cancelled
  }
  set({ state: 'reading', folder: h.name });
  const found = new Map<string, File>();
  await walk(h, '', found);
  await keep(found, h.name);
  return h.name;
}

/** CHOOSE FILES… (any device): the files act as one folder. */
export async function chooseKitFiles(list: File[]): Promise<string | null> {
  const audio = list.filter((f) => AUDIO.test(f.name));
  if (!audio.length) return null;
  const name = audio.length === 1 ? audio[0]!.name : `${audio.length} files`;
  await keep(new Map(audio.map((f) => [f.name, f])), name);
  return name;
}

export async function forgetKitSamples() {
  files = new Map();
  plan = new Map();
  generation++;
  localStorage.removeItem(NAME_KEY);
  await (
    await navigator.storage.getDirectory()
  )
    .removeEntry(STORE, { recursive: true })
    .catch(() => undefined);
  set({ state: 'none', folder: undefined, pieces: 0, kits: [], message: undefined });
}

// ---------------------------------------------------------------- loading into an engine

interface EngineKits {
  generation: number;
  /** kit number → engine slot and the notes it holds */
  kits: Map<number, { slot: number; notes: Set<number> }>;
  loading: Map<number, Promise<void>>;
}
const perEngine = new WeakMap<Engine, EngineKits>();
const stateOf = (e: Engine) => {
  let s = perEngine.get(e);
  if (!s || s.generation !== generation)
    perEngine.set(e, (s = { generation, kits: new Map(), loading: new Map() }));
  return s;
};
const kitOf = (inst: Instrument) => Number(/^kit(\d+)/.exec(inst.id)?.[1] ?? 1);
/** The kit piece a sound stands for: a kit's own, and new songs' default kick (Kit 1's kick), so John's samples replace both. */
const asKit = (inst: Instrument): Instrument | undefined =>
  inst.type === 'kit'
    ? inst
    : inst.type === 'sampler' && inst.id === STARTER_KICK
      ? { type: 'kit', id: 'kit1:36' }
      : undefined;

/** The engine slot of John's sample for this kit piece, if he has one and it's loaded. */
export function userKitSlot(engine: Engine, sound: Instrument): number | undefined {
  const inst = asKit(sound);
  if (!inst || status.state !== 'ready') return undefined;
  const piece = Number(inst.id.split(':')[1]);
  const k = stateOf(engine).kits.get(kitOf(inst));
  return k && k.notes.has(piece) ? k.slot : undefined;
}

/** Decoded PCM per file and sample rate (the live engine and EXPORT renders share it). */
const decoded = new Map<string, { pcm: Int16Array; frames: number; channels: 1 | 2 }>();
async function decode(ctx: BaseAudioContext, path: string) {
  const key = `${generation}|${ctx.sampleRate}|${path}`;
  const hit = decoded.get(key);
  if (hit) return hit;
  const bytes = await files.get(path)!.arrayBuffer();
  let buf: AudioBuffer;
  try {
    buf = await ctx.decodeAudioData(bytes.slice(0));
  } catch {
    // some packs ship Ogg Vorbis inside a .wav: decode from its first "OggS" page
    const u = new Uint8Array(bytes);
    let at = -1;
    for (let i = 0; i + 4 <= u.length && at < 0; i++)
      if (u[i] === 0x4f && u[i + 1] === 0x67 && u[i + 2] === 0x67 && u[i + 3] === 0x53) at = i;
    if (at < 0) throw new Error(`${path}: not a sound file PADLAB can read.`);
    buf = await ctx.decodeAudioData(bytes.slice(at));
  }
  const channels = (Math.min(2, buf.numberOfChannels) || 1) as 1 | 2;
  const pcm = new Int16Array(buf.length * channels);
  for (let c = 0; c < channels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++)
      pcm[i * channels + c] = Math.max(-32768, Math.min(32767, Math.round(d[i]! * 32767)));
  }
  const out = { pcm, frames: buf.length, channels };
  decoded.set(key, out);
  return out;
}

/** One sampler instrument for kit N: every piece John has for it, velocity layers spread over 1–127. */
async function buildKit(
  ctx: BaseAudioContext,
  kit: number,
): Promise<{ d: DecodedInstrument; notes: Set<number> } | null> {
  const pieces = piecesForKit(plan, kit);
  if (!pieces.size) return null;
  const samples: DecodedInstrument['samples'] = [];
  const parts: Int16Array[] = [];
  const zones: DecodedInstrument['entry']['zones'] = [];
  let offset = 0;
  for (const [note, paths] of pieces) {
    for (const [i, path] of paths.entries()) {
      let s: Awaited<ReturnType<typeof decode>>;
      try {
        s = await decode(ctx, path);
      } catch {
        continue; // a file that can't be read leaves that layer out
      }
      const [lovel, hivel] = layerVelocity(i, paths.length);
      zones.push({
        s: samples.length,
        lokey: note,
        hikey: note,
        root: note,
        lovel,
        hivel,
        rr: 1,
        rrCount: 1,
        trigger: 'attack',
        tune: 0,
        gainDb: 0,
        pan: 0,
        // closed and pedal hats choke the open hat, as in PADLAB's own kits
        ...(note === 42 || note === 44 ? { group: 1 } : note === 46 ? { group: 2, offBy: 1 } : {}),
      });
      samples.push({ offset, frames: s.frames, channels: s.channels });
      parts.push(s.pcm);
      offset += s.pcm.length;
    }
  }
  if (!zones.length) return null;
  const pcm = new Int16Array(offset);
  let o = 0;
  for (const p of parts) {
    pcm.set(p, o);
    o += p.length;
  }
  const entry: DecodedInstrument['entry'] = {
    id: `user-kit-${kit}`,
    name: `Kit Samples · Kit ${kit}`,
    family: 'drums',
    gm: [],
    kit,
    source: 'Kit Samples folder',
    license: 'CC0-1.0', // John's own files on his own device; never shipped or uploaded
    credit: '',
    envelope: { attack: 0.0005, decay: 0, sustain: 1, release: 0.15 },
    velCurve: 1.2,
    packs: [],
    samples: [],
    zones,
    ramBytes: pcm.byteLength,
  };
  return {
    d: { entry, pcm, samples, rateRatio: ctx.sampleRate / 48000 },
    notes: new Set(zones.map((z) => z.lokey)),
  };
}

/** Loads John's samples for every kit the song uses into this engine (once per folder), then calls onLoaded. */
export async function loadUserKits(engine: Engine, song: Song, onLoaded: () => void) {
  if (status.state !== 'ready' || !status.pieces) return;
  const st = stateOf(engine);
  const kits = new Set(song.tracks.flatMap((t) => asKit(t.instrument) ?? []).map(kitOf));
  for (const kit of kits) {
    if (st.kits.has(kit)) continue;
    let p = st.loading.get(kit);
    if (!p) {
      p = buildKit(engine.context, kit)
        .then(async (b) => {
          if (!b) return;
          const slot = await engine.loadInstrument(b.d);
          if (stateOf(engine) === st) st.kits.set(kit, { slot, notes: b.notes });
          onLoaded();
        })
        .catch((e: unknown) => set({ message: e instanceof Error ? e.message : String(e) }))
        .finally(() => st.loading.delete(kit));
      st.loading.set(kit, p);
    }
    await p;
  }
}
