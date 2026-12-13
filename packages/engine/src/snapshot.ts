/**
 * Song → engine snapshot (binary). Runs on the main thread; the engine parses it without allocating.
 * Layout must match packages/dsp/src/engine/snapshot.h — see docs/modules/W03_ENGINE.md.
 */
import {
  autoFaderDb,
  cutsItself,
  TARGETS,
  arpOf,
  arpRender,
  defaultDrums,
  frozenBlockFiles,
  defaultMaster,
  isDrumSound,
  defaultReturns,
  restoreMix,
  routeOf,
  type Insert,
  type Instrument,
  type Song,
  type Track,
} from '@padlab/model';
import { EFFECTS, FX_CODE, knobValues, presetKnobs, type EffectId } from './effects';

export const PPQ = 960;
const MAGIC = 0x4e534450; // "PDSN"
const VERSION = 6;
const OWNER_BUS0 = 66;
const MAX_BUSES = 8;
const CONSOLE_WORDS = 56 + MAX_BUSES * 4;
const INSERT_WORDS = 16;

/** Engine voice kinds (W03 test voices; W04 swaps in the real instruments). Mirrors voices.h. */
export const VoiceKind = {
  kick: 0,
  snare: 1,
  hat: 2,
  openHat: 3,
  cymbal: 4,
  perc: 5,
  conga: 6,
  sub: 7,
  bass: 8,
  keys: 9,
  pad: 10,
  lead: 11,
  clap: 12,
  sampler: 20,
  synth: 21,
  drumSynth: 22,
  audio: 23,
} as const;

/** Returns the engine slot of the library instrument a track plays, or undefined (test voice). */
export type SlotResolver = (instrument: Instrument) => number | undefined;

const FLAG = {
  audible: 1,
  swingOn: 2,
  humanOn: 4,
  lowCutOn: 8,
  highCutOn: 16,
  pitched: 32,
  cutItself: 64,
} as const;

/**
 * The engine voice for an instrument when no sample-library slot is given:
 * GM programs → the synth engine (preset per program), Kit 2 → 808 drum synthesis,
 * other kits → simple test drums until the library loads, VR.FX devices → test voices until vrfx_core.
 */
export function voiceKindFor(inst: Instrument, kitPiece = 36): number {
  // a PADLAB drum still downloading plays its kit piece's stand-in meanwhile (Kick 2 · Punch is that very kick)
  if (isDrumSound(inst)) inst = { type: 'kit', id: `kit1:${kitPiece}` };
  if (inst.type === 'kit') {
    if (/^kit2\b/.test(inst.id)) return VoiceKind.drumSynth;
    const piece = Number(inst.id.split(':')[1] ?? 36);
    if (piece === 35 || piece === 36) return VoiceKind.kick;
    if (piece === 38 || piece === 40) return VoiceKind.snare;
    if (piece === 39) return VoiceKind.clap;
    if (piece === 42 || piece === 44) return VoiceKind.hat;
    if (piece === 46) return VoiceKind.openHat;
    if ([49, 51, 52, 55, 57, 59].includes(piece)) return VoiceKind.cymbal;
    return VoiceKind.perc;
  }
  if (inst.type === 'vrfx') {
    if (inst.id === 'halo-subs') return VoiceKind.sub;
    if (inst.id === 'conga-line') return VoiceKind.conga;
    return VoiceKind.perc;
  }
  if (inst.id === 'gm-perc') return VoiceKind.perc;
  return VoiceKind.synth;
}

/** The engine "program" word: library slot, or GM program for the synth engine. */
function programFor(inst: Instrument, slot: number | undefined): number {
  if (slot !== undefined) return slot;
  return inst.program ?? 1;
}

/** The note a lit pad plays when the track has no explicit note (kit piece or a sensible default). */
export function stepNoteFor(t: Track): number {
  if (t.kitPiece) return t.kitPiece;
  const k = voiceKindFor(t.instrument);
  if (k === VoiceKind.sub) return 33; // A1
  if (k === VoiceKind.bass) return 45; // A2
  if (k === VoiceKind.conga) return 62;
  if (k === VoiceKind.perc) return 75;
  return 57; // A3
}

/** FNV-1a: stable per-track seed so Human Feel and chance are repeatable everywhere. */
export function seedFor(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const dbToGain = (db: number) => (db <= -60 ? 0 : Math.pow(10, db / 20));

export interface SnapshotOptions {
  /** Engine slot of the library instrument for a sound, if loaded (else the synth or a test voice plays). */
  resolve?: SlotResolver;
  /** Engine sample slot of a decoded audio file (arrange audio clips), if loaded. */
  audioSlot?: (path: string) => number | undefined;
  /** Engine sample rate, for audio trim offsets. */
  sampleRate?: number;
  /** FINISH A/B: 'A' plays the mix from before AutoMix, unmastered and level-matched. */
  listen?: 'A' | 'B';
}

/** Re-voiced Blocks play their own sounds: "gm:34", "kit:2", "sampler:violins", "vrfx:halo-subs". */
export function instrumentFromKey(key: string, kitPiece = 36): Instrument {
  const [kind, value = ''] = key.split(':');
  switch (kind) {
    case 'sampler':
      return { type: 'sampler', id: value };
    case 'kit':
      return { type: 'kit', id: `kit${value}:${kitPiece}` };
    case 'vrfx':
      return { type: 'vrfx', id: value };
    default:
      return { type: 'gm', id: 'gm', program: Number(value) || 1 };
  }
}

const AUTO_PARAM: Record<string, number> = { fader: 0, pan: 1, lowCut: 2, highCut: 3, sendA: 4, sendB: 5 };
/** Automation value 0–1 → the engine's units (fader dB, pan −1…1, cut-off Hz). */
function automationValue(param: string, v: number): number {
  const x = Math.max(0, Math.min(1, v));
  switch (param) {
    case 'fader':
      return autoFaderDb(x); // Windows law: 0.8 = 0 dB
    case 'pan':
      return x * 2 - 1;
    case 'sendA':
    case 'sendB':
      return x; // send level 0–1, as on the MIXER
    case 'lowCut':
      return 20 * Math.pow(400 / 20, x); // 20 … 400 Hz
    default:
      return 1000 * Math.pow(20, x); // high cut 1 … 20 kHz
  }
}

export function buildSnapshot(song: Song, opts: SnapshotOptions | SlotResolver = {}): ArrayBuffer {
  const o: SnapshotOptions = typeof opts === 'function' ? { resolve: opts } : opts;
  const original = o.listen === 'A' ? song.finish.original : undefined;
  if (original) {
    const copy = structuredClone(song);
    restoreMix(copy, original);
    for (const t of copy.tracks) t.inserts = t.inserts.filter((i) => !i.auto);
    song = copy;
  }
  const anySolo = song.tracks.some((t) => t.solo);
  const bypass = song.console.fxBypassAll === true; // DISABLE ALL FX
  const blocks = song.blocks.slice(0, 256);
  const blockIndex = new Map(blocks.map((b, i) => [b.id, i]));

  // Tracks: the song's own, then one "voiced" copy per re-voiced part (same mix, different sound).
  type TrackRow = { t: Track; inst: Instrument };
  const rows: TrackRow[] = song.tracks.slice(0, 64).map((t) => ({ t, inst: t.instrument }));
  const index = new Map(rows.map((r, i) => [r.t.id, i]));
  const voiced = new Map<string, number>(); // `${blockId}|${trackId}` → track row
  for (const b of blocks)
    for (const [trackId, key] of Object.entries(b.voicing ?? {})) {
      const base = song.tracks.find((t) => t.id === trackId);
      if (!base || rows.length >= 64) continue;
      voiced.set(`${b.id}|${trackId}`, rows.length);
      rows.push({ t: base, inst: instrumentFromKey(key, base.kitPiece) });
    }

  type Ev = {
    track: number;
    tick: number;
    dur: number;
    pitch: number;
    vel: number;
    chance: number;
    ratchet: number;
    isStep: boolean;
    nudge: number;
    /** FREEZE: plays audio clip `pitch` (a Pattern render) instead of a note. */
    audio?: boolean;
  };
  type AudioRow = {
    track: number;
    slot: number;
    start: number;
    length: number;
    offset: number;
    gain: number;
    fadeIn: number;
    fadeOut: number;
    rate: number;
    reverse: boolean;
    inBlock?: boolean;
  };
  // FREEZE: a frozen track's Pattern plays its loop render (one audio event at the Pattern's start).
  const frozenAudio: AudioRow[] = [];
  const frozenAt = new Map<string, number>(); // `${blockId}|${trackId}` → index in frozenAudio
  for (const [ti, r] of rows.entries()) {
    if (!r.t.freeze || rows.findIndex((x) => x.t.id === r.t.id) !== ti) continue;
    for (const [blockId, path] of frozenBlockFiles(r.t)) {
      const b = blocks[blockIndex.get(blockId) ?? -1];
      const slot = o.audioSlot?.(path);
      if (!b || slot === undefined || frozenAudio.length >= 256) continue;
      frozenAt.set(`${blockId}|${r.t.id}`, frozenAudio.length);
      frozenAudio.push({
        track: ti,
        slot,
        start: 0,
        length: Math.round(b.lengthSteps * (PPQ / (b.stepsPerBeat || 4))),
        offset: 0,
        gain: 1,
        fadeIn: 0,
        fadeOut: 0,
        rate: 1,
        reverse: false,
        inBlock: true,
      });
    }
  }
  const perBlock: Ev[][] = blocks.map((b) => {
    const stepTicks = Math.round(PPQ / (b.stepsPerBeat || 4));
    const lengthTicks = b.lengthSteps * stepTicks;
    const evs: Ev[] = [];
    for (const p of b.parts) {
      const ti = voiced.get(`${b.id}|${p.trackId}`) ?? index.get(p.trackId);
      if (ti === undefined) continue;
      const frozen = frozenAt.get(`${b.id}|${p.trackId}`);
      if (frozen !== undefined) {
        evs.push({
          track: frozenAudio[frozen]!.track,
          tick: 0,
          dur: 0,
          pitch: frozen,
          vel: 127,
          chance: 100,
          ratchet: 1,
          isStep: false,
          nudge: 0,
          audio: true,
        });
        continue;
      }
      for (const s of p.steps) {
        if (s.i < 0 || s.i >= b.lengthSteps) continue;
        evs.push({
          track: ti,
          tick: s.i * stepTicks,
          dur: 0,
          pitch: 0,
          vel: s.vel,
          chance: s.chance,
          ratchet: Math.max(1, Math.min(8, s.ratchet || 1)),
          isStep: true,
          nudge: Math.round(s.nudgeMs || 0),
        });
      }
      // ARP on (pitched tracks): the held notes become the arpeggio, exactly as on Windows.
      const arp = rows[ti]!.t.pitched ? arpOf(rows[ti]!.t) : undefined;
      const notes = arp?.on
        ? arpRender(
            p.notes.map((n, order) => ({
              start: Math.round(n.start * PPQ),
              length: Math.max(1, Math.round(n.length * PPQ)),
              pitch: n.pitch,
              vel: n.vel,
              order,
            })),
            arp,
            lengthTicks,
            seedFor(`${rows[ti]!.t.id}|${b.id}`),
          ).map((x) => ({ start: x.tick / PPQ, length: x.length / PPQ, pitch: x.pitch, vel: x.vel }))
        : p.notes;
      for (const n of notes) {
        const tick = Math.round(n.start * PPQ);
        if (tick < 0 || tick >= lengthTicks) continue;
        evs.push({
          track: ti,
          tick,
          dur: Math.max(1, Math.round(n.length * PPQ)),
          pitch: n.pitch,
          vel: n.vel,
          chance: 100,
          ratchet: 1,
          isStep: false,
          nudge: 0,
        });
      }
    }
    return evs.sort((a, z) => a.tick - z.tick || a.track - z.track);
  });

  const lanes = new Map(song.arrange.lanes.map((l) => [l.id, l]));
  const barTicks = Math.round(song.transport.timeSig[0] * (4 / song.transport.timeSig[1]) * PPQ);
  const clips = song.arrange.clips
    .filter((c) => c.blockId && lanes.get(c.laneId)?.type === 'block' && blockIndex.has(c.blockId))
    .slice(0, 2048);

  // Audio clips play on their lane's track, from the decoded file in the engine.
  const songAudio: AudioRow[] = song.arrange.clips
    .flatMap((c) => {
      const lane = lanes.get(c.laneId);
      const ti = lane?.trackId !== undefined ? index.get(lane.trackId) : undefined;
      const slot = c.audio ? o.audioSlot?.(c.audio) : undefined;
      if (lane?.type !== 'audio' || ti === undefined || slot === undefined) return [];
      const beatTicks = PPQ;
      return [
        {
          track: ti,
          slot,
          start: c.startBar * barTicks,
          length: c.lengthBars * barTicks,
          offset: Math.round((c.trimStart ?? 0) * (o.sampleRate ?? 48000)),
          gain: Math.pow(10, (c.gainDb ?? 0) / 20),
          fadeIn: Math.round((c.fadeIn ?? 0) * beatTicks),
          fadeOut: Math.round((c.fadeOut ?? 0) * beatTicks),
          rate: c.sourceBpm ? song.transport.bpm / c.sourceBpm : 1,
          reverse: !!c.reverse,
        },
      ];
    })
    .slice(0, 1024 - frozenAudio.length);
  const audio: AudioRow[] = [...frozenAudio, ...songAudio];

  // Automation lanes: "t3.fader" etc. on a song track, or "master.fader"; points [beat, 0–1] → [tick, engine units].
  const auto = song.arrange.automation
    .flatMap((a) => {
      const [trackId = '', param = ''] = a.target.split('.');
      const master = a.target === 'master.fader';
      const ti = master ? (song.tracks.length ? 0 : undefined) : index.get(trackId),
        code = master ? 6 : AUTO_PARAM[param];
      if (ti === undefined || code === undefined || !a.points.length) return [];
      const pts = [...a.points]
        .sort((x, y) => x[0] - y[0])
        .map(
          ([beat, v]) => [Math.max(0, Math.round(beat * PPQ)), automationValue(param, v)] as [number, number],
        );
      return [{ track: ti, code, pts }];
    })
    .slice(0, 256);
  const nPoints = auto.reduce((n, a) => n + a.pts.length, 0);

  const nEvents = perBlock.reduce((n, e) => n + e.length, 0);
  if (nEvents > 65536) throw new Error('This song has more notes than the engine can hold (65,536).');
  // Inserts: every strip's stock effects (VST3 inserts can't run here yet), drums bus (64) and master (65).
  const fxRows: { owner: number; code: number; bypass: boolean; sc: number; p: number[]; mix: number }[] = [];
  const addInserts = (owner: number, list: Insert[] | undefined) => {
    for (const ins of list ?? []) {
      const id = ins.id as EffectId;
      const code = ins.type === 'vst3' ? undefined : FX_CODE[id];
      if (!code) continue;
      const sc = ins.sidechain ? index.get(ins.sidechain) : undefined;
      const p = EFFECTS[id].toEngine(
        knobValues(id, ins.params ?? (ins.preset ? presetKnobs(id, ins.preset) : undefined)),
      );
      if (id === 'comp') p[7] = sc !== undefined ? 1 : 0;
      const mix = Math.max(0, Math.min(1, ins.mix ?? 1));
      fxRows.push({ owner, code, bypass: ins.bypass || bypass, sc: sc ?? 0xffffffff, p, mix });
    }
  };
  // a frozen track's render already has its effects in it
  rows.forEach((r, i) => addInserts(i, r.t.freeze && frozenBlockFiles(r.t).size ? [] : r.t.inserts));
  const con = song.console;
  addInserts(64, (con.drums ?? defaultDrums()).inserts);
  addInserts(65, (con.master ?? defaultMaster()).inserts);
  // User buses 1–8 (Windows C7): tracks route to "bus:<id>"; a missing bus plays through the master.
  const buses = (con.buses ?? []).slice(0, MAX_BUSES);
  buses.forEach((b, k) => addInserts(OWNER_BUS0 + k, b.inserts));
  const busIndex = new Map(buses.map((b, k) => [`bus:${b.id}`, k]));
  const fxUsed = fxRows.slice(0, 512);
  const words =
    12 +
    rows.length * 24 +
    blocks.length * 4 +
    clips.length * 4 +
    nEvents * 8 +
    audio.length * 12 +
    auto.length * 4 +
    nPoints * 2 +
    CONSOLE_WORDS +
    fxUsed.length * INSERT_WORDS;
  const buf = new ArrayBuffer(words * 4);
  const u = new Uint32Array(buf),
    f = new Float32Array(buf),
    i32 = new Int32Array(buf);
  u[0] = MAGIC;
  u[1] = VERSION;
  f[2] = song.transport.bpm;
  u[3] = song.transport.timeSig?.[0] ?? 4;
  u[4] = rows.length;
  u[5] = blocks.length;
  u[6] = clips.length;
  u[7] = nEvents;
  u[8] = audio.length;
  u[11] = fxUsed.length;
  u[9] = auto.length;
  u[10] = nPoints;
  let w = 12;
  for (const { t, inst } of rows) {
    const audible = anySolo ? t.solo : !t.mute;
    const flags =
      (audible ? FLAG.audible : 0) |
      (t.groove.swingOn ? FLAG.swingOn : 0) |
      (t.groove.humanOn ? FLAG.humanOn : 0) |
      (t.quickEq.lowCutOn && !bypass ? FLAG.lowCutOn : 0) |
      (t.quickEq.highCutOn && !bypass ? FLAG.highCutOn : 0) |
      (t.pitched ? FLAG.pitched : 0) |
      (cutsItself(t) ? FLAG.cutItself : 0);
    const slot = inst.type === 'audio' ? undefined : o.resolve?.(inst);
    u[w] =
      inst.type === 'audio'
        ? VoiceKind.audio
        : slot !== undefined
          ? VoiceKind.sampler
          : voiceKindFor(inst, t.kitPiece);
    u[w + 1] = flags;
    f[w + 2] = dbToGain(t.fader);
    f[w + 3] = Math.max(-1, Math.min(1, t.pan));
    f[w + 4] = t.groove.swing;
    f[w + 5] = t.groove.human;
    f[w + 6] = t.quickEq.lowCutHz;
    f[w + 7] = t.quickEq.highCutHz;
    u[w + 8] = stepNoteFor({ ...t, instrument: inst });
    u[w + 9] = seedFor(t.id);
    u[w + 10] = programFor(inst, slot);
    f[w + 11] = t.sends?.A ?? 0;
    f[w + 12] = t.sends?.B ?? 0;
    f[w + 13] = t.eq?.low ?? 0;
    f[w + 14] = t.eq?.mid ?? 0;
    f[w + 15] = t.eq?.high ?? 0;
    const route = routeOf(t);
    u[w + 16] = route === 'drums' ? 1 : busIndex.has(route) ? 2 + busIndex.get(route)! : 0;
    f[w + 17] = Math.max(200, Math.min(8000, t.eq?.midHz ?? 1000));
    // EDIT SOUND: 0 = the sound's own (old snapshots had zeros here), so times and sustain are written + 1
    const so = t.sound ?? {};
    const plus1 = (v: number | undefined) => (v === undefined ? 0 : v + 1);
    f[w + 18] = so.tune ?? 0;
    f[w + 19] = plus1(so.attack);
    f[w + 20] = so.decay ?? 0;
    f[w + 21] = plus1(so.sustain);
    f[w + 22] = plus1(so.release);
    f[w + 23] = plus1(so.glide);
    w += 24;
  }
  let first = 0;
  blocks.forEach((b, bi) => {
    u[w] = b.lengthSteps;
    u[w + 1] = b.stepsPerBeat || 4;
    u[w + 2] = first;
    u[w + 3] = perBlock[bi]!.length;
    first += perBlock[bi]!.length;
    w += 4;
  });
  for (const c of clips) {
    u[w] = blockIndex.get(c.blockId!)!;
    const b = blocks[blockIndex.get(c.blockId!)!]!;
    u[w + 1] = Math.round(c.startBar * barTicks);
    u[w + 2] = Math.max(1, Math.round(c.lengthBars * barTicks));
    u[w + 3] = Math.round((c.offsetSteps ?? 0) * (PPQ / (b.stepsPerBeat || 4)));
    w += 4;
  }
  for (const evs of perBlock)
    for (const e of evs) {
      u[w] = e.track;
      u[w + 1] = e.tick;
      u[w + 2] = e.dur;
      u[w + 3] = e.pitch;
      u[w + 4] = e.vel;
      u[w + 5] = e.chance;
      u[w + 6] = (e.ratchet & 0xff) | (e.isStep ? 0x100 : 0) | (e.audio ? 0x200 : 0);
      i32[w + 7] = e.nudge;
      w += 8;
    }
  for (const a of audio) {
    u[w] = a.track;
    u[w + 1] = a.slot;
    u[w + 2] = Math.round(a.start);
    u[w + 3] = Math.round(a.length);
    u[w + 4] = a.offset;
    f[w + 5] = a.gain;
    u[w + 6] = a.fadeIn;
    u[w + 7] = a.fadeOut;
    f[w + 8] = a.rate;
    u[w + 9] = (a.reverse ? 1 : 0) | (a.inBlock ? 2 : 0);
    w += 12;
  }
  let firstPt = 0;
  for (const a of auto) {
    u[w] = a.track;
    u[w + 1] = a.code;
    u[w + 2] = firstPt;
    u[w + 3] = a.pts.length;
    firstPt += a.pts.length;
    w += 4;
  }
  for (const a of auto)
    for (const [tick, v] of a.pts) {
      u[w] = tick;
      f[w + 1] = v;
      w += 2;
    }
  // Console block: returns A/B (their effect runs 100 % wet), master, drums bus.
  const rets = con.returns ?? defaultReturns();
  for (const r of [rets.A, rets.B]) {
    const id = r.effect as EffectId,
      def = EFFECTS[id];
    u[w] = def ? FX_CODE[id] : 0;
    f[w + 1] = r.mute ? -200 : r.level;
    f[w + 2] = r.pan;
    f[w + 3] = r.eqLow ?? 0;
    f[w + 4] = r.eqHigh ?? 0;
    const p = def
      ? def.toEngine(knobValues(id, r.params ?? (r.preset ? presetKnobs(id, r.preset) : undefined)), true)
      : [];
    for (let k = 0; k < 8; k++) f[w + 5 + k] = p[k] ?? 0;
    w += 16;
  }
  const m = con.master ?? defaultMaster();
  f[w] = m.fader;
  f[w + 1] = m.eqLow;
  f[w + 2] = m.eqHigh;
  f[w + 3] = m.width;
  f[w + 4] = m.balance;
  u[w + 5] = m.monoBass ? 1 : 0;
  w += 8;
  const dr = con.drums ?? defaultDrums();
  f[w] = dr.mute ? -200 : dr.fader;
  u[w + 1] = buses.length;
  w += 4;
  // FINISH chain (v4). A/B "A" turns it off and only applies the level match.
  const fin = song.finish;
  const ch = fin.chain ?? { eq: true, comp: true, sat: true, width: true, lim: true };
  const tone = fin.tone ?? { lo: 0.5, hi: 1, glue: 0.4, warmth: 0.2, width: 0.3 };
  const on = !original && (fin.master ?? false);
  u[w] = original
    ? 1
    : on
      ? 1 |
        (ch.eq ? 2 : 0) |
        (ch.comp ? 4 : 0) |
        (ch.sat ? 8 : 0) |
        (ch.width ? 16 : 0) |
        (ch.lim ? 32 : 0) |
        (ch.multi ? 64 : 0) |
        (ch.clip ? 128 : 0)
      : 0;
  f[w + 1] = tone.lo;
  f[w + 2] = tone.hi;
  f[w + 3] = tone.glue;
  f[w + 4] = tone.warmth;
  f[w + 5] = tone.width;
  f[w + 6] = original ? (fin.matchDb ?? 0) : on ? (fin.gainDb ?? 0) : 0;
  f[w + 7] = TARGETS[fin.target ?? 'stream'].ceiling;
  w += 12;
  for (let k = 0; k < MAX_BUSES; k++) {
    const b = buses[k];
    f[w] = !b ? 0 : b.mute ? -200 : b.fader;
    f[w + 1] = b ? Math.max(-1, Math.min(1, b.pan)) : 0;
    w += 4;
  }
  for (const r of fxUsed) {
    u[w] = r.owner;
    u[w + 1] = r.code;
    u[w + 2] = r.bypass ? 1 : 0;
    u[w + 3] = r.sc;
    for (let k = 0; k < 8; k++) f[w + 4 + k] = r.p[k] ?? 0;
    f[w + 12] = r.mix;
    w += INSERT_WORDS;
  }
  return buf;
}
