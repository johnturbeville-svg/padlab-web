/** CONSOLE defaults and helpers (W08). */
import type { ConsoleState, Insert, MixSnapshot, Song, StripMix, Track, UserBus } from './types';

export const defaultReturns = (): NonNullable<ConsoleState['returns']> => ({
  A: { effect: 'reverb', preset: 'Vocal Plate', level: 0, pan: 0 },
  B: { effect: 'delay', preset: 'Tempo 1/8 dot', level: -3, pan: 0 },
});
export const defaultMaster = (): NonNullable<ConsoleState['master']> => ({
  fader: 0,
  eqLow: 0,
  eqHigh: 0,
  width: 1,
  balance: 0,
  inserts: [],
});
export const defaultDrums = (): NonNullable<ConsoleState['drums']> => ({ fader: 0, inserts: [] });

/** Kit pieces and GM percussion go to the drums bus unless the song says otherwise. */
export const routeOf = (t: Track): NonNullable<Track['route']> =>
  t.route ?? (t.kitId || t.instrument.id === 'gm-perc' ? 'drums' : 'master');

/** Fills CONSOLE fields older songs don't have (in place, on a draft or a fresh copy). */
export function ensureConsole(song: Song) {
  const c = song.console;
  c.returns ??= defaultReturns();
  c.master ??= defaultMaster();
  c.drums ??= defaultDrums();
}

/** Fader law of PADLAB for Windows (MIXER and the BEAT GRID volume knob): position 0–100, 75 = 0 dB, 100 = +6 dB, −60 dB at the bottom = off (−120). */
export const faderPos = (db: number) =>
  db <= -59.9 ? 0 : db >= 0 ? Math.min(100, 75 + (db / 6) * 25) : 75 * (1 - Math.sqrt(-db / 60));
export const faderDb = (pos: number) =>
  pos <= 0.1 ? -120 : pos >= 75 ? ((Math.min(100, pos) - 75) / 25) * 6 : -60 * (1 - pos / 75) ** 2;

// ---------- user buses (Windows C7: up to 8, key "bus:<id>") ----------
export const MAX_BUSES = 8;
/** The engine runs up to 8 effects per strip. */
export const MAX_INSERTS = 8;

/** Adds "BUS n" (the lowest free number); returns its id, or '' when all 8 are in use. */
export function addBus(song: Song, name?: string): string {
  const list = (song.console.buses ??= []);
  if (list.length >= MAX_BUSES) return '';
  let n = 1;
  while (list.some((b) => b.name === `BUS ${n}`)) n++;
  let k = list.length + 1;
  while (list.some((b) => b.id === `u${k}`)) k++;
  const bus: UserBus = { id: `u${k}`, name: name ?? `BUS ${n}`, fader: 0, pan: 0, mute: false, inserts: [] };
  list.push(bus);
  return bus.id;
}

/** Removes a bus; its tracks go back to the master. */
export function removeBus(song: Song, id: string) {
  song.console.buses = (song.console.buses ?? []).filter((b) => b.id !== id);
  for (const t of song.tracks) if (t.route === `bus:${id}`) t.route = 'master';
}

/** Where a route goes, for buttons: "MASTER", "DRUMS BUS" or the bus's name (a missing bus = MASTER). */
export function routeName(song: Song, route: NonNullable<Track['route']>): string {
  if (route === 'drums') return 'DRUMS BUS';
  if (route.startsWith('bus:'))
    return song.console.buses?.find((b) => `bus:${b.id}` === route)?.name ?? 'MASTER';
  return 'MASTER';
}

// ---------- strips by key ----------
/** The insert list behind a strip key, or undefined (returns run one effect, not inserts). */
export function insertsOf(song: Song, key: string): Insert[] | undefined {
  if (key === 'master') return song.console.master?.inserts;
  if (key === 'drums') return song.console.drums?.inserts;
  if (key.startsWith('bus:')) return song.console.buses?.find((b) => b.id === key.slice(4))?.inserts;
  if (key.startsWith('track:')) return song.tracks.find((t) => t.id === key.slice(6))?.inserts;
  return undefined;
}

/** Strip name for messages: the track or bus name, "RETURN A", "DRUMS BUS", "MASTER". */
export function stripName(song: Song, key: string): string {
  if (key === 'master') return 'MASTER';
  if (key === 'drums') return 'DRUMS BUS';
  if (key.startsWith('return:')) return `RETURN ${key.slice(7)}`;
  if (key.startsWith('bus:')) return song.console.buses?.find((b) => b.id === key.slice(4))?.name ?? 'BUS';
  return song.tracks.find((t) => t.id === key.slice(6))?.name ?? '';
}

/** The strip's E: any effect on → all off, else all on. Returns false for a strip without effects. */
export function toggleStripEffects(song: Song, key: string): boolean {
  const list = insertsOf(song, key);
  if (!list?.length) return false;
  const anyOn = list.some((i) => !i.bypass);
  for (const i of list) i.bypass = anyOn;
  return true;
}

/**
 * Copies one insert, settings and all, to the end of another strip (FL Studio: drag an effect to another channel).
 * Returns the new index, or -1 (same strip, nothing there, or the target already holds 8).
 */
export function copyInsert(song: Song, fromKey: string, index: number, toKey: string): number {
  const src = insertsOf(song, fromKey)?.[index],
    dst = insertsOf(song, toKey);
  if (!src || !dst || fromKey === toKey || dst.length >= MAX_INSERTS) return -1;
  const copy: Insert = JSON.parse(JSON.stringify(src)) as Insert;
  delete copy.auto; // a copy is the user's own, AutoMix never replaces it
  if (copy.sidechain && toKey === `track:${copy.sidechain}`) delete copy.sidechain; // a track can't key itself
  dst.push(copy);
  return dst.length - 1;
}

// ---------- named mix snapshots (Windows console.mixes) ----------
/** Every strip's mix values, keyed like Windows. */
export function captureMix(song: Song): Record<string, StripMix> {
  ensureConsole(song);
  const c = song.console,
    out: Record<string, StripMix> = {};
  for (const t of song.tracks)
    out[`track:${t.id}`] = {
      fader: t.fader,
      pan: t.pan,
      sendA: t.sends.A,
      sendB: t.sends.B,
      eq: t.eq ? { ...t.eq } : undefined,
      mute: t.mute,
      solo: t.solo,
    };
  for (const k of ['A', 'B'] as const) {
    const r = c.returns![k];
    out[`return:${k}`] = { fader: r.level, pan: r.pan, mute: !!r.mute };
  }
  out.drums = { fader: c.drums!.fader, mute: !!c.drums!.mute };
  for (const b of c.buses ?? []) out[`bus:${b.id}`] = { fader: b.fader, pan: b.pan, mute: b.mute };
  out.master = { fader: c.master!.fader };
  return out;
}

/** Puts a snapshot's values back on the strips it knows (strips added later keep theirs). */
export function applyMix(song: Song, strips: Record<string, StripMix>) {
  ensureConsole(song);
  const c = song.console;
  for (const t of song.tracks) {
    const m = strips[`track:${t.id}`];
    if (!m) continue;
    t.fader = m.fader;
    if (m.pan !== undefined) t.pan = m.pan;
    t.sends = { A: m.sendA ?? t.sends.A, B: m.sendB ?? t.sends.B };
    if (m.eq) t.eq = { ...m.eq };
    else delete t.eq;
    if (m.mute !== undefined) t.mute = m.mute;
    if (m.solo !== undefined) t.solo = m.solo;
  }
  for (const k of ['A', 'B'] as const) {
    const m = strips[`return:${k}`];
    if (!m) continue;
    c.returns![k].level = m.fader;
    if (m.pan !== undefined) c.returns![k].pan = m.pan;
    c.returns![k].mute = !!m.mute;
  }
  if (strips.drums) {
    c.drums!.fader = strips.drums.fader;
    c.drums!.mute = !!strips.drums.mute;
  }
  for (const b of c.buses ?? []) {
    const m = strips[`bus:${b.id}`];
    if (!m) continue;
    b.fader = m.fader;
    b.pan = m.pan ?? b.pan;
    b.mute = !!m.mute;
  }
  if (strips.master) c.master!.fader = strips.master.fader;
}

/** Old songs' SNAPSHOT A / B become "Snapshot A" / "Snapshot B" (as Windows' console::upgrade); `snapshots` stays as it was. */
export function upgradeMixes(song: Song) {
  const c = song.console;
  if (c.mixes || !c.snapshots) return;
  const mixes: MixSnapshot[] = [];
  for (const k of ['A', 'B'] as const) {
    const old = c.snapshots[k];
    if (!old) continue;
    const strips: Record<string, StripMix> = {};
    for (const [id, m] of Object.entries(old.tracks))
      strips[`track:${id}`] = {
        fader: m.fader,
        pan: m.pan,
        sendA: m.sends.A,
        sendB: m.sends.B,
        eq: m.eq,
        mute: m.mute,
        solo: m.solo,
      };
    strips.master = { fader: old.master.fader };
    mixes.push({ id: `m${k}`, name: `Snapshot ${k}`, strips });
  }
  if (mixes.length) c.mixes = mixes;
}

/** SAVE THIS MIX: a new snapshot named "Mix n" (or the given name); returns its id. */
export function saveMix(song: Song, name?: string): string {
  const list = (song.console.mixes ??= []);
  let n = list.length + 1;
  while (list.some((m) => m.name === `Mix ${n}`)) n++;
  let k = list.length + 1;
  while (list.some((m) => m.id === `m${k}`)) k++;
  const mix: MixSnapshot = { id: `m${k}`, name: name?.trim() || `Mix ${n}`, strips: captureMix(song) };
  list.push(mix);
  song.console.mixCurrent = mix.id;
  return mix.id;
}

export function recallMix(song: Song, id: string): boolean {
  const m = song.console.mixes?.find((x) => x.id === id);
  if (!m) return false;
  applyMix(song, m.strips);
  song.console.mixCurrent = id;
  return true;
}

export function updateMix(song: Song, id: string): boolean {
  const m = song.console.mixes?.find((x) => x.id === id);
  if (!m) return false;
  m.strips = captureMix(song);
  song.console.mixCurrent = id;
  return true;
}

export function renameMix(song: Song, id: string, name: string) {
  const m = song.console.mixes?.find((x) => x.id === id);
  if (m && name.trim()) m.name = name.trim().slice(0, 30);
}

export function deleteMix(song: Song, id: string) {
  song.console.mixes = (song.console.mixes ?? []).filter((m) => m.id !== id);
  if (song.console.mixCurrent === id) delete song.console.mixCurrent;
}
