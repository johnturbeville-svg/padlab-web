/**
 * Importers (PADLAB for Windows src/io/Import.*, FILE menu notes 2026-12-03). Every reader fills an Arrangement:
 * parts of notes in beats, tempo, markers and a report. `arrangementToSong` makes a new PADLAB song (FILE > OPEN of a
 * MIDI, Cakewalk, FL Studio, DAWproject, Ableton or REAPER file); `importInto` adds one to the open song
 * (FILE > IMPORT MIDI, a .mid dropped on the window) as new Patterns, one undo step at the caller.
 * Plugins and samples can't come across: each instrument gets a PADLAB stand-in from its name, and a stand-in the
 * person changes is remembered for the next import (`remembered`).
 */
import { gunzipSync, strFromU8, unzipSync } from 'fflate';
import { flexSound } from './flex';
import type { Block, Instrument, Note, Part, Song, Step, Track } from './types';
import { makeTrack, newSong } from './song';
import { GM_PROGRAMS } from './gm';
import { barBeats, placeBlock, uniqueId } from './arrange';
import { familyOf, familyOfProgram, regroup } from './families';
import { parseMidi } from './midi';
import { findAll, kid, kidsOf, num, parseXml, path, valueOf, type XEl } from './xml';

export class ImportError extends Error {}

export interface ImpNote {
  pitch: number;
  /** Beats from the start of the song. */
  start: number;
  length: number;
  vel: number;
}
/** One PADLAB track to be: a MIDI channel, a Cakewalk track, an FL Studio channel, a DAW instrument track. */
export interface ImpPart {
  name: string;
  /** MIDI channel 1–16 when known (10 = drums). */
  channel: number;
  /** GM program 0–127 for tonal parts. */
  program: number;
  drums: boolean;
  muted: boolean;
  /** "flp:Grand Piano" — the key a changed stand-in is remembered under; empty = none. */
  source: string;
  /** A stand-in other than a GM program (a remembered library instrument). */
  instrument?: Instrument;
  /** Notes come from GM drum keys (MIDI channel 10, Cakewalk): never re-read by name. */
  gmDrums?: boolean;
  notes: ImpNote[];
}
export interface Arrangement {
  title: string;
  bpm: number;
  num: number;
  den: number;
  parts: ImpPart[];
  markers: { beat: number; name: string }[];
  report: string[];
}
/** A remembered stand-in for a source ("gm|34", "sampler|grand-piano", "kit|"), or undefined. */
export type Remembered = (source: string) => string | undefined;

export const MAX_IMPORT_BARS = 400;
const MAX_TRACKS = 64;

const newArrangement = (title: string): Arrangement => ({
  title,
  bpm: 120,
  num: 4,
  den: 4,
  parts: [],
  markers: [],
  report: [],
});
const newPart = (name: string, extra: Partial<ImpPart> = {}): ImpPart => ({
  name,
  channel: 1,
  program: 0,
  drums: false,
  muted: false,
  source: '',
  notes: [],
  ...extra,
});
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const has = (s: string, words: string[]) => {
  const l = s.toLowerCase();
  return words.some((w) => l.includes(w));
};
const gmName = (program0: number) => GM_PROGRAMS[clamp(program0, 0, 127)] ?? 'Acoustic Grand Piano';
const ARROW = ' → ';

/** GM drum keys, named as PADLAB's kit names them. */
export const GM_DRUM_NAMES: Record<number, string> = {
  35: 'Bass Drum 2',
  36: 'Bass Drum',
  37: 'Side Stick',
  38: 'Snare',
  39: 'Clap',
  40: 'Snare 2',
  41: 'Low Floor Tom',
  42: 'Closed Hat',
  43: 'Floor Tom',
  44: 'Pedal Hat',
  45: 'Low Tom',
  46: 'Open Hat',
  47: 'Mid Tom',
  48: 'High Mid Tom',
  49: 'Crash',
  50: 'High Tom',
  51: 'Ride',
  52: 'China',
  53: 'Ride Bell',
  54: 'Tambourine',
  55: 'Splash',
  56: 'Cowbell',
  57: 'Crash 2',
  58: 'Vibraslap',
  59: 'Ride 2',
  60: 'Hi Bongo',
  61: 'Lo Bongo',
  62: 'Mute Conga',
  63: 'Open Conga',
  64: 'Low Conga',
  65: 'High Timbale',
  66: 'Low Timbale',
  67: 'High Agogo',
  68: 'Low Agogo',
  69: 'Cabasa',
  70: 'Maracas',
  71: 'Short Whistle',
  72: 'Long Whistle',
  73: 'Short Guiro',
  74: 'Long Guiro',
  75: 'Claves',
  76: 'Hi Wood Block',
  77: 'Lo Wood Block',
  78: 'Mute Cuica',
  79: 'Open Cuica',
  80: 'Mute Triangle',
  81: 'Triangle',
};
/** Keys that play on a kit track already there (Windows drumAliases): 35 on the Bass Drum, 40 on the Snare… */
const DRUM_ALIAS: Record<number, number> = { 35: 36, 40: 38, 44: 42, 57: 49 };

// ---------------------------------------------------------------- stand-ins

/** "gm|34" etc. for a track's instrument: what `remembered` gives back. */
export const instrumentSpec = (i: Instrument) =>
  i.type === 'gm' ? `gm|${i.program ?? 1}` : `${i.type}|${i.id}`;

/** A stand-in for an instrument PADLAB can't load, from its name. False = nothing in the name matched (piano). */
export function pickStandIn(p: ImpPart, words: string, remembered?: Remembered): boolean {
  const spec = p.source && remembered?.(p.source);
  if (spec) {
    const [type, rest = ''] = spec.split('|');
    if (type === 'gm') {
      p.program = clamp(Number(rest) - 1, 0, 127);
      p.drums = false;
    } else if (type === 'kit') p.drums = true;
    else {
      p.instrument = { type: type as Instrument['type'], id: rest };
      p.drums = false;
    }
    return true;
  }
  const w = new Set(words.toUpperCase().split(/[\s_\-.()[\]]+/));
  if (
    has(words, [
      'drum',
      'kick',
      'snare',
      'hihat',
      'hi-hat',
      'clap',
      'perc',
      'battery',
      'fpc',
      'cymbal',
      'cyms',
      'crash',
      'shaker',
      '808 kit',
      'kit',
      'bongo',
      'conga',
      'timbal',
      'tamb',
      'shake',
      'guiro',
      'clave',
      'cowbell',
      'agogo',
      'cabasa',
      'triangle',
      'rimshot',
    ]) ||
    ['BD', 'SD', 'HH', 'HAT', 'TOM', 'RIDE', 'RIM'].some((x) => w.has(x))
  ) {
    p.drums = true;
    return true;
  }
  p.drums = false;
  const rules: [string[], number][] = [
    [['sub'], 38],
    [['synth bass', 'bass synth', 'bas ', 'reese', '808'], 38],
    [['slap'], 36],
    [['fretless'], 35],
    [['bass gtr', 'bass guitar', 'finger bass', 'bass'], 33],
    [['dstr', 'dist', 'overdrive', 'crunch'], 30],
    [['clean gtr', 'jazz gtr'], 26],
    [['nylon'], 24],
    [['gtr', 'guitar'], 25],
    [['rhodes', 'e.piano', 'epiano', 'electric piano', 'wurli'], 4],
    [['organ'], 16],
    [['piano', 'keys', 'grand'], 0],
    [['string', 'violin', 'cello', 'orch'], 48],
    [['vocoder'], 54],
    [['choir', 'vox', 'voice', 'aah'], 52],
    [['trumpet'], 56],
    [['trombone'], 57],
    [['horn', 'brass'], 61],
    [['sax'], 65],
    [['flute'], 73],
    [['bell', 'glock', 'chime'], 9],
    [['marimba'], 12],
    [['vibe'], 11],
    [['harp'], 46],
    [['pluck'], 45],
    [['sfx', 'riser', 'sweep', 'noise', 'chaos'], 122],
    [['glass'], 92],
    [['pad', 'atmos', 'ambient'], 89],
    [['lead', 'saw'], 81],
    [['square'], 80],
    [['syn'], 81],
  ];
  for (const [ws, program] of rules)
    if (has(words, ws)) {
      p.program = program;
      return true;
    }
  p.program = 0;
  return false;
}

/** A part that only plays a few notes in the drum range (35–59) is a drum sound (a sampler with a clap). */
const drumLike = (notes: ImpNote[]) =>
  notes.length >= 4 &&
  notes.every((n) => n.pitch >= 35 && n.pitch <= 59) &&
  new Set(notes.map((n) => n.pitch)).size <= 3;

/** The kit piece a one-sound drum channel names ("Kick", "Snare 2", "Open HH"), or undefined. */
export function pieceFromName(name: string): number | undefined {
  const w = new Set(name.toUpperCase().split(/[\s_\-.()[\]0-9]+/));
  if (has(name, ['open hat', 'open hh', 'open hi', 'ohh', 'oh hat'])) return 46;
  if (has(name, ['kick', 'bass drum']) || w.has('BD') || w.has('KD')) return 36;
  if (has(name, ['clap'])) return 39;
  if (has(name, ['rim', 'side stick', 'sidestick', 'snare side'])) return 37;
  if (has(name, ['snare']) || w.has('SD') || w.has('SN')) return 38;
  if (has(name, ['hihat', 'hi-hat', 'hi hat', 'closed hat']) || w.has('HH') || w.has('HAT') || w.has('CH'))
    return 42;
  if (has(name, ['crash', 'cymbal'])) return 49;
  if (has(name, ['ride'])) return 51;
  if (has(name, ['splash'])) return 55;
  if (has(name, ['china'])) return 52;
  if (has(name, ['tom'])) return 45;
  if (has(name, ['tamb'])) return 54;
  if (has(name, ['cowbell'])) return 56;
  if (has(name, ['shake', 'maraca'])) return 70;
  if (has(name, ['cabasa'])) return 69;
  if (has(name, ['conga'])) return 63;
  if (has(name, ['bongo'])) return 60;
  if (has(name, ['clave'])) return 75;
  if (has(name, ['triangle'])) return 81;
  return undefined;
}

// ---------------------------------------------------------------- readers

/** Cuts what PADLAB can't hold (400 bars, 64 tracks) and drops empty parts, saying so. */
function tidy(a: Arrangement) {
  const limit = MAX_IMPORT_BARS * ((4 * a.num) / Math.max(1, a.den));
  let cut = 0;
  const empty: string[] = [];
  a.parts = a.parts.filter((p) => {
    const before = p.notes.length;
    p.notes = p.notes.filter((n) => n.start >= 0 && n.start < limit && n.pitch >= 0 && n.pitch <= 127);
    cut += before - p.notes.length;
    for (const n of p.notes) n.length = clamp(n.length, 0.02, limit - n.start);
    if (!p.notes.length) empty.push(p.name || '(no name)');
    return p.notes.length > 0;
  });
  if (cut > 0)
    a.report.push(
      `${cut} notes after bar ${MAX_IMPORT_BARS} were left out (PADLAB songs stop at ${MAX_IMPORT_BARS} bars).`,
    );
  if (empty.length) a.report.push(`Empty tracks skipped: ${empty.join(', ')}.`);
  if (a.parts.length > MAX_TRACKS) {
    a.parts.sort((x, y) => y.notes.length - x.notes.length);
    a.report.push(
      `${a.parts.length - MAX_TRACKS} tracks with the fewest notes were left out (${MAX_TRACKS} tracks at most).`,
    );
    a.parts.length = MAX_TRACKS;
  }
}

/** Standard MIDI File: a part per channel (named after its track), markers from marker events. */
export function readMidi(bytes: Uint8Array, title: string): Arrangement {
  const m = parseMidi(bytes);
  const a = newArrangement(title);
  a.bpm = m.bpm;
  [a.num, a.den] = m.timeSig;
  a.markers = m.markers;
  const byCh = new Map<number, ImpPart>();
  for (const n of m.notes) {
    let p = byCh.get(n.channel);
    if (!p) {
      const drums = n.channel === 9;
      const program = m.programs.get(n.channel) ?? 0;
      p = newPart(m.names.get(n.channel) || (drums ? 'Drums' : gmName(program)), {
        channel: n.channel + 1,
        program,
        drums,
        gmDrums: drums,
      });
      byCh.set(n.channel, p);
    }
    p.notes.push({ pitch: n.pitch, start: n.start, length: n.length, vel: n.vel });
  }
  a.parts = [...byCh.values()];
  return a;
}

/** Bounds-checked little-endian reader. */
class Bytes {
  pos = 0;
  constructor(
    readonly d: Uint8Array,
    readonly size = d.length,
  ) {}
  ok = (n: number) => this.pos + n <= this.size;
  u8 = () => (this.ok(1) ? this.d[this.pos++]! : 0);
  u16() {
    if (!this.ok(2)) return ((this.pos = this.size), 0);
    const v = this.d[this.pos]! | (this.d[this.pos + 1]! << 8);
    this.pos += 2;
    return v;
  }
  u32() {
    if (!this.ok(4)) return ((this.pos = this.size), 0);
    const d = this.d,
      p = this.pos;
    this.pos += 4;
    return (d[p]! | (d[p + 1]! << 8) | (d[p + 2]! << 16)) + d[p + 3]! * 0x1000000;
  }
  sub(n: number) {
    const b = new Bytes(this.d.subarray(this.pos, this.pos + n));
    this.pos += n;
    return b;
  }
}
const s8 = (v: number) => (v >= 128 ? v - 256 : v);
const s16 = (v: number) => (v >= 32768 ? v - 65536 : v);
const latin1 = (d: Uint8Array) => String.fromCharCode(...d);

/** Cakewalk .WRK (Cakewalk 2.x / 3.x for DOS and Windows): John's oldest songs. */
export function readWrk(bytes: Uint8Array, title: string): Arrangement {
  if (bytes.length < 12 || latin1(bytes.subarray(0, 8)) !== 'CAKEWALK')
    throw new ImportError('That isn’t a Cakewalk .WRK file.');
  const a = newArrangement(title);
  const r = new Bytes(bytes);
  r.pos = 9;
  const minor = r.u8(),
    major = r.u8();
  type Trk = {
    name: string;
    ch: number;
    pitch: number;
    vel: number;
    flags: number;
    patch: number;
    reps: number;
    offset: number;
    notes: ImpNote[];
    last: number;
  };
  const tracks = new Map<number, Trk>();
  const trk = (k: number) => {
    let t = tracks.get(k);
    if (!t) {
      t = { name: '', ch: -1, pitch: 0, vel: 0, flags: 0, patch: -1, reps: 0, offset: 0, notes: [], last: 0 };
      tracks.set(k, t);
    }
    return t;
  };
  const events: { track: number; time: number; st: number; d1: number; d2: number; dur: number }[] = [];
  let tb = 120,
    newer = false;
  while (r.ok(1)) {
    const id = r.u8();
    if (id === 255) break;
    const len = r.u32();
    if (!r.ok(len)) break;
    const c = r.sub(len);
    switch (id) {
      case 1: {
        const t = trk(c.u16());
        for (let i = 0; i < 2; i++) {
          const n = c.u8();
          let s = '';
          for (let k = 0; k < n && c.ok(1); k++) s += String.fromCharCode(c.u8());
          if (i === 0) t.name = s.trim();
        }
        const ch = c.u8();
        t.ch = ch < 16 ? ch : -1;
        t.pitch = s8(c.u8());
        t.vel = s8(c.u8());
        c.u8();
        t.flags = c.u8();
        break;
      }
      case 2: {
        const track = c.u16(),
          n = c.u16();
        for (let i = 0; i < n && c.ok(8); i++) {
          const time = c.u16() + c.u8() * 65536;
          const st = c.u8(),
            d1 = c.u8(),
            d2 = c.u8(),
            dur = c.u16();
          events.push({ track, time, st, d1, d2, dur });
        }
        break;
      }
      case 4: {
        if (c.u16() > 0) {
          c.u32();
          c.u32();
          const t = c.u16();
          a.bpm = t > 1000 ? t / 100 : t;
        }
        break;
      }
      case 5: {
        if (c.u16() > 0) {
          c.u32();
          c.u16();
          const n = c.u8(),
            d = c.u8();
          if (n > 0 && n <= 16 && d <= 5) [a.num, a.den] = [n, 2 ** d];
        }
        break;
      }
      case 9: {
        const t = c.u16();
        trk(t).offset = s16(c.u16());
        break;
      }
      case 10:
        tb = Math.max(24, c.u16());
        break;
      case 12: {
        const t = c.u16();
        trk(t).reps = c.u16();
        break;
      }
      case 14: {
        const t = c.u16();
        trk(t).patch = c.u8();
        break;
      }
      case 36:
      case 45:
        newer = true;
        break;
    }
  }
  for (const e of events) {
    if (e.st < 0x90 || e.st > 0x9f || e.d2 === 0) continue;
    const t = trk(e.track);
    const n: ImpNote = {
      pitch: clamp(e.d1 + t.pitch, 0, 127),
      start: (e.time + t.offset) / tb,
      length: Math.max(0.02, e.dur / tb),
      vel: clamp(e.d2 + t.vel, 1, 127),
    };
    if (t.ch < 0) t.ch = e.st & 0x0f;
    t.notes.push(n);
    t.last = Math.max(t.last, n.start + n.length);
  }
  if (newer && !events.length)
    throw new ImportError(
      'This .WRK was saved by a newer Cakewalk (Pro Audio). PADLAB reads Cakewalk 2 and 3 songs.',
    );
  // Loops: Cakewalk repeated a looped track up to its loop count. The song ends with its longest track, or the
  // shortest loop run, whichever is later; shorter loops fill up to there.
  const bar = (4 * a.num) / Math.max(1, a.den);
  const loopLen = (t: Trk) => Math.max(1, Math.ceil(t.last / bar - 1e-6)) * bar;
  const looped = (t: Trk) => (t.flags & 4) !== 0 && t.reps > 1 && t.notes.length > 0;
  let end = 0,
    minLoop = 0;
  for (const t of tracks.values()) {
    if (!t.notes.length) continue;
    end = Math.max(end, loopLen(t));
    if (looped(t)) minLoop = minLoop === 0 ? loopLen(t) * t.reps : Math.min(minLoop, loopLen(t) * t.reps);
  }
  end = Math.min(Math.max(end, minLoop), MAX_IMPORT_BARS * bar);
  const loops: string[] = [];
  for (const [k, t] of [...tracks.entries()].sort((x, y) => x[0] - y[0])) {
    const channel = (t.ch < 0 ? 0 : t.ch) + 1;
    const p = newPart(t.name || `Track ${k + 1}`, {
      channel,
      drums: channel === 10,
      gmDrums: channel === 10,
      program: t.patch >= 0 ? t.patch & 0x7f : 0,
      muted: (t.flags & 2) !== 0,
    });
    if (looped(t)) {
      const L = loopLen(t);
      const times = Math.max(1, Math.min(t.reps, Math.floor(end / L + 0.01)));
      for (let i = 0; i < times; i++)
        for (const n of t.notes) if (n.start + i * L < end) p.notes.push({ ...n, start: n.start + i * L });
      if (times > 1) loops.push(`${p.name} (${Math.round(L / bar)} bars x${times})`);
    } else p.notes = t.notes;
    let line = `${p.name}: channel ${channel}${p.drums ? ', drums' : `, ${gmName(p.program)}`}`;
    if (t.pitch) line += `, transposed ${t.pitch > 0 ? '+' : ''}${t.pitch}`;
    if (t.vel) line += `, velocity ${t.vel > 0 ? '+' : ''}${t.vel}`;
    if (p.muted) line += ', muted';
    if (p.notes.length) a.report.push(line);
    a.parts.push(p);
  }
  if (loops.length) a.report.push(`Looped tracks written out: ${loops.join(', ')}.`);
  a.report.unshift(
    `Cakewalk ${major}.${minor} song, ${Math.round(a.bpm)} BPM, ${a.num}/${a.den}. Patches are General MIDI stand-ins for the synth it was made on.`,
  );
  if (!a.parts.length) throw new ImportError('The .WRK file has no tracks.');
  return a;
}

/** Names the stand-in a part got, for the report. */
const standInName = (p: ImpPart) =>
  p.instrument ? p.instrument.id : p.drums ? 'Standard drum kit' : gmName(p.program);

/** FL Studio .flp: pattern notes placed by the playlist; each channel gets a stand-in. */
export function readFlp(bytes: Uint8Array, title: string, remembered?: Remembered): Arrangement {
  if (bytes.length < 22 || latin1(bytes.subarray(0, 4)) !== 'FLhd')
    throw new ImportError('That isn’t an FL Studio project.');
  const a = newArrangement(title);
  const r = new Bytes(bytes);
  r.pos = 4;
  const hl = r.u32();
  r.u16();
  r.u16();
  const ppq = Math.max(24, r.u16());
  r.pos = 8 + hl;
  if (!r.ok(8) || latin1(bytes.subarray(r.pos, r.pos + 4)) !== 'FLdt')
    throw new ImportError('The FL Studio project is damaged (no data chunk).');
  r.pos += 4;
  const end = Math.min(r.size, r.pos + 4 + r.u32());
  // per channel: its name, its plugin, FLEX's General Midi Library preset, its sample file (folder\file)
  const chans = new Map<number, { name: string; plugin: string; flex?: string; sample?: string }>();
  const patterns = new Map<number, { pos: number; len: number; chan: number; key: number; vel: number }[]>();
  const order: number[] = [];
  let items: { pos: number; len: number; pattern: number; start: number }[] = [];
  let curChan = -1,
    curPat = -1,
    major = 0,
    named = false,
    plugged = false,
    patSteps = 16; // FL 3–8: every Pattern's length in steps, and a playlist cell
  // FL 3–8 (John's 2003–2004 songs): step-sequencer "dots" with their own key / volume, playlist cells
  const old = () => major > 0 && major < 9;
  const dotKey = new Map<string, number>(),
    dotVel = new Map<string, number>();
  const addNote = (pat: number, n: { pos: number; len: number; chan: number; key: number; vel: number }) => {
    const list = patterns.get(pat) ?? [];
    list.push(n);
    patterns.set(pat, list);
  };
  const text = (p: Uint8Array) => {
    const wide = p.length >= 2 && p[1] === 0;
    let s = '';
    if (wide)
      for (let i = 0; i + 1 < p.length; i += 2) {
        const ch = p[i]! | (p[i + 1]! << 8);
        if (!ch) break;
        s += String.fromCharCode(ch);
      }
    else for (let i = 0; i < p.length && p[i]; i++) s += String.fromCharCode(p[i]!);
    return s.trim();
  };
  const chan = (k: number) => {
    let c = chans.get(k);
    if (!c) chans.set(k, (c = { name: '', plugin: '' }));
    return c;
  };
  while (r.pos < end) {
    const id = r.u8();
    if (id === 172 && major >= 25) {
      r.pos += 3; // FL Studio 25+ stores this one in 3 bytes
      continue;
    }
    let v = 0,
      blob: Uint8Array = new Uint8Array(0);
    if (id < 64) v = r.u8();
    else if (id < 128) v = r.u16();
    else if (id < 192) v = r.u32();
    else {
      let len = 0,
        shift = 0;
      while (r.ok(1)) {
        const b = r.u8();
        len += (b & 0x7f) * 2 ** shift;
        shift += 7;
        if (!(b & 0x80) || shift > 28) break;
      }
      if (!r.ok(len)) break;
      blob = bytes.subarray(r.pos, r.pos + len);
      r.pos += len;
    }
    switch (id) {
      case 98:
        curChan = -1; // mixer slots from here on
        break;
      case 64:
        curChan = v;
        named = plugged = false;
        chan(curChan);
        break;
      case 65:
        curPat = v;
        if (!order.includes(curPat)) order.push(curPat);
        break;
      case 66:
        if (v > 0) a.bpm = v;
        break;
      case 156:
        if (v > 0) a.bpm = v / 1000;
        break;
      case 17: // FL 9+: time signature; older: Pattern length
        if (old()) patSteps = v > 0 && v <= 256 ? v : 16;
        else if (v > 0 && v <= 16) a.num = v;
        break;
      case 18:
        if (!old() && v > 0 && v <= 16) a.den = v;
        break;
      case 77: // old: a step's own key (high byte), step (low byte)
      case 72: // old: a step's own volume
        if (old()) (id === 77 ? dotKey : dotVel).set(`${curChan}|${curPat}|${v & 255}`, v >> 8);
        break;
      case 91: // old: a lit step on this channel in this Pattern
        if (old() && curChan >= 0 && curPat >= 0) {
          const k = `${curChan}|${curPat}|${v & 255}`;
          addNote(curPat, {
            pos: ((v & 255) * ppq) / 4,
            len: ppq / 4,
            chan: curChan,
            key: dotKey.get(k) ?? 60,
            vel: Math.min(128, dotVel.get(k) ?? 100),
          });
        }
        break;
      case 129: // old: a playlist cell, Pattern in the high word
        if (old() && v >>> 16)
          items.push({
            pos: ((v & 0xffff) * patSteps * ppq) / 4,
            len: (patSteps * ppq) / 4,
            pattern: v >>> 16,
            start: 0,
          });
        break;
      case 199:
        major = parseInt(text(blob), 10) || 0;
        break;
      case 201:
        if (curChan >= 0 && !plugged) {
          chan(curChan).plugin = text(blob);
          plugged = true;
        }
        break;
      case 196: // a Sampler channel's file: its folder and name say what it is ("Processed-Percutions\TAMBshake3")
        if (curChan >= 0 && blob.length && !chan(curChan).sample)
          chan(curChan).sample = text(blob)
            .split(/[\\/]/)
            .slice(-2)
            .join(' ')
            .replace(/\.\w+$/, '');
        break;
      case 213: {
        // FLEX's state: pack name at byte 16, preset name at byte 1041 (what PADLAB writes on export, too)
        const c = curChan >= 0 ? chan(curChan) : undefined;
        if (
          c?.plugin === 'FLEX' &&
          !c.flex &&
          blob.length > 1105 &&
          latin1(blob.subarray(16, 36)) === 'General Midi Library'
        )
          c.flex = latin1(blob.subarray(1041, 1105)).split('\0')[0];
        break;
      }
      case 192:
      case 203:
        if (curChan >= 0 && !named && blob.length) {
          chan(curChan).name = text(blob);
          named = true;
        }
        break;
      case 224: {
        // pattern notes: 24 bytes each; FL 3 (and other old files whose blob only fits it) 20, key in one byte
        const size = old() && (major < 4 || (blob.length % 24 !== 0 && blob.length % 20 === 0)) ? 20 : 24;
        if (curPat >= 0)
          for (let o = 0; o + size <= blob.length; o += size) {
            const n = new Bytes(blob.subarray(o, o + size));
            const pos = n.u32();
            n.u16();
            const ch = n.u16(),
              len = n.u32(),
              key = size === 20 ? n.u8() : n.u16();
            n.pos = size === 20 ? 17 : 21;
            addNote(curPat, { pos, len: Math.max(1, len), chan: ch, key, vel: n.u8() });
          }
        break;
      }
      case 233: {
        // playlist items: 32 bytes (older FL), 60 (FL 20–21), 80 (FL 24–25), 88 (FL 26) — the size whose items look
        // like clips
        const score = (sz: number) => {
          if (blob.length % sz) return -1;
          let good = 0;
          for (let o = 0; o + sz <= blob.length; o += sz) {
            const it = new Bytes(blob.subarray(o, o + sz));
            it.u32();
            const base = it.u16(),
              idx = it.u16();
            if (base === 20480 && idx > base) good++;
          }
          return good;
        };
        let sz = 32;
        for (const c of [60, 80, 88]) if (score(c) > score(sz)) sz = c;
        for (let o = 0; o + sz <= blob.length; o += sz) {
          const it = new Bytes(blob.subarray(o, o + sz));
          const pos = it.u32(),
            base = it.u16(),
            idx = it.u16(),
            len = it.u32();
          it.pos = 24;
          let start = it.u32();
          if (start >= 0x7fffffff || start > 2 ** 26) start = 0;
          if (idx > base) items.push({ pos, len, pattern: idx - base, start });
        }
        break;
      }
    }
  }
  if (!patterns.size) throw new ImportError('The FL Studio project has no patterns with notes.');
  const bar = (4 * a.num) / Math.max(1, a.den);
  items = items.filter((it) => patterns.has(it.pattern)); // automation-only clips play no notes
  if (!items.length) {
    let at = 0;
    for (const p of order) {
      const list = patterns.get(p);
      if (!list) continue;
      const last = Math.max(...list.map((n) => n.pos + n.len));
      const len = Math.max(1, Math.ceil(last / ppq / bar - 1e-6)) * bar * ppq;
      items.push({ pos: at, len, pattern: p, start: 0 });
      at += len;
    }
    a.report.push('The project has no playlist, so its patterns play one after another.');
  }
  const parts = new Map<number, ImpPart>();
  for (const it of items) {
    for (const n of patterns.get(it.pattern) ?? []) {
      const rel = n.pos - it.start;
      if (rel < 0 || (it.len > 0 && rel >= it.len) || n.key > 127) continue;
      let p = parts.get(n.chan);
      if (!p) parts.set(n.chan, (p = newPart('')));
      p.notes.push({
        pitch: n.key,
        start: (it.pos + rel) / ppq,
        length: (it.len > 0 ? Math.min(n.len, it.len - rel) : n.len) / ppq,
        vel: clamp(Math.round((n.vel * 127) / 128), 1, 127),
      });
    }
  }
  let fromMemory = 0;
  for (const [ch, p] of [...parts.entries()].sort((x, y) => x[0] - y[0])) {
    const c = chan(ch);
    p.name = c.name || c.plugin || `Channel ${ch + 1}`;
    p.source = `flp:${p.name}`;
    const known = !!remembered?.(p.source);
    const flex = c.flex ? flexSound(c.flex) : undefined; // FLEX's own GM preset says exactly what it is
    if (!known && c.flex === 'Sine Wave')
      p.instrument = { type: 'vrfx', id: 'halo-subs' }; // the 808 sub (PADLAB exports HALO SUBS as it)
    else if (!known && flex === 'kit') p.drums = p.gmDrums = true;
    else if (!known && typeof flex === 'number') p.program = flex;
    else if (
      !pickStandIn(p, `${p.name} ${c.flex ?? ''} ${c.plugin} ${c.sample ?? ''}`, remembered) &&
      drumLike(p.notes)
    )
      p.drums = true;
    if (known) fromMemory++;
    const what = c.flex ? `FLEX: ${c.flex}` : c.plugin && c.plugin !== p.name ? c.plugin : '';
    a.report.push(
      `${p.name}${what ? ` (${what})` : ''}${ARROW}${standInName(p)}${known ? ' (your earlier choice)' : ''}`,
    );
    a.parts.push(p);
  }
  a.report.unshift(
    `FL Studio project, ${a.bpm.toFixed(1)} BPM, ${items.length} playlist clips. Plugins and samples can't come across: each channel got a PADLAB stand-in. Change any of them and PADLAB remembers your choice for the next import.`,
  );
  if (fromMemory) a.report.push(`${fromMemory} stand-ins came from your earlier choices.`);
  if (!a.parts.length) throw new ImportError('The FL Studio project has no notes in its playlist.');
  return a;
}

/**
 * Notes of a looping or plain clip, placed on the song: plays from `ps`; at loop end jumps back to loop start
 * until the clip's length is used up (DAWproject, Ableton and REAPER all describe clips this way).
 */
function placeClip(
  inner: ImpNote[],
  at: number,
  dur: number,
  ps: number,
  loop: { start: number; end: number } | null,
  out: ImpNote[],
) {
  if (loop && loop.end > loop.start) {
    let pos = ps,
      done = 0,
      guard = 0;
    while (done < dur - 1e-9 && ++guard < 10000) {
      const segEnd = pos < loop.end ? loop.end : pos + (dur - done);
      for (const n of inner)
        if (n.start >= pos - 1e-9 && n.start < segEnd - 1e-9 && done + n.start - pos < dur - 1e-9)
          out.push({ ...n, start: at + done + n.start - pos });
      done += segEnd - pos;
      pos = loop.start;
    }
  } else
    for (const n of inner)
      if (n.start >= ps - 1e-9 && n.start < ps + dur - 1e-9) out.push({ ...n, start: at + n.start - ps });
}

/** DAWproject (Bitwig, Studio One, Cubase): instrument tracks and their note clips. */
export function readDawProject(bytes: Uint8Array, title: string, remembered?: Remembered): Arrangement {
  let xml: XEl;
  try {
    const files = unzipSync(bytes, { filter: (f) => f.name === 'project.xml' });
    if (!files['project.xml']) throw new ImportError('That isn’t a DAWproject file (no project.xml inside).');
    xml = parseXml(strFromU8(files['project.xml']));
  } catch (e) {
    if (e instanceof ImportError) throw e;
    throw new ImportError('The DAWproject file can’t be opened.');
  }
  if (xml.tag !== 'Project')
    throw new ImportError('The DAWproject file is damaged (project.xml can’t be read).');
  const a = newArrangement(title);
  const app = kid(xml, 'Application');
  const appName = app ? `${app.attrs.name ?? ''} ${app.attrs.version ?? ''}`.trim() : '';
  const tr = kid(xml, 'Transport');
  if (kid(tr, 'Tempo')) a.bpm = clamp(num(kid(tr, 'Tempo'), 'value', 120), 20, 400);
  const ts = kid(tr, 'TimeSignature');
  if (ts) [a.num, a.den] = [clamp(num(ts, 'numerator', 4), 1, 16), clamp(num(ts, 'denominator', 4), 1, 16)];
  const spb = a.bpm / 60; // seconds → beats
  const byTrack = new Map<string, ImpPart>();
  const walkTracks = (e: XEl) => {
    for (const t of kidsOf(e, 'Track')) {
      if ((t.attrs.contentType ?? '').includes('notes')) {
        const p = newPart(t.attrs.name ?? '');
        const ch = kid(t, 'Channel');
        p.muted = kid(ch, 'Mute')?.attrs.value === 'true';
        const device =
          kid(ch, 'Devices')?.kids.find((d) => d.attrs.deviceRole === 'instrument')?.attrs.deviceName ?? '';
        p.source = `dawproject:${device || p.name}`;
        pickStandIn(p, `${p.name} ${device}`, remembered);
        a.report.push(`${p.name}${device ? ` (${device})` : ''}${ARROW}${standInName(p)}`);
        byTrack.set(t.attrs.id ?? '', p);
        a.parts.push(p);
      }
      walkTracks(t); // folder tracks
    }
  };
  walkTracks(kid(xml, 'Structure') ?? { tag: '', attrs: {}, kids: [] });
  let audio = 0;
  const isAudio = (clip: XEl) => !!(kid(clip, 'Audio') || kid(clip, 'Warps'));
  /** Notes inside a clip's content, in content beats. */
  const collect = (e: XEl, out: ImpNote[], offset: number, sec: boolean) => {
    for (const c of e.kids) {
      const s = sec || c.attrs.timeUnit === 'seconds';
      const k = s ? spb : 1;
      if (c.tag === 'Note')
        out.push({
          pitch: num(c, 'key', 60),
          start: offset + num(c, 'time') * k,
          length: Math.max(0.02, num(c, 'duration') * k),
          vel: clamp(Math.round(num(c, 'vel', 0.8) * 127), 1, 127),
        });
      else if (c.tag === 'Notes' || c.tag === 'Lanes') collect(c, out, offset, s);
      else if (c.tag === 'Clips')
        for (const clip of kidsOf(c, 'Clip')) {
          const inner: ImpNote[] = [];
          collect(clip, inner, 0, s);
          placeClip(
            inner,
            offset + num(clip, 'time') * k,
            num(clip, 'duration') * k,
            num(clip, 'playStart') * k,
            null,
            out,
          );
        }
    }
  };
  const walkLanes = (e: XEl, seconds: boolean) => {
    for (const l of kidsOf(e, 'Lanes')) {
      const sec = seconds || l.attrs.timeUnit === 'seconds';
      const k = sec ? spb : 1;
      const p = byTrack.get(l.attrs.track ?? '');
      for (const clips of kidsOf(l, 'Clips'))
        for (const clip of kidsOf(clips, 'Clip')) {
          if (!p || isAudio(clip)) {
            if (isAudio(clip)) audio++;
            continue;
          }
          const inner: ImpNote[] = [];
          collect(clip, inner, 0, sec);
          const loop =
            clip.attrs.loopEnd !== undefined
              ? { start: num(clip, 'loopStart') * k, end: num(clip, 'loopEnd') * k }
              : null;
          placeClip(
            inner,
            num(clip, 'time') * k,
            num(clip, 'duration') * k,
            num(clip, 'playStart') * k,
            loop,
            p.notes,
          );
        }
      walkLanes(l, sec);
    }
  };
  const arr = kid(xml, 'Arrangement');
  if (arr) {
    walkLanes(arr, false);
    for (const m of findAll(arr, 'Marker'))
      a.markers.push({ beat: num(m, 'time'), name: m.attrs.name ?? 'Marker' });
  }
  a.report.unshift(
    `DAWproject${appName ? ` from ${appName}` : ''}, ${a.bpm.toFixed(1)} BPM. Plugins can't come across: each instrument track got a PADLAB stand-in (PADLAB remembers your changes).`,
  );
  if (audio) a.report.push(`${audio} audio clips were not imported (note tracks only for now).`);
  if (!a.parts.length) throw new ImportError('The DAWproject has no instrument tracks with notes.');
  return a;
}

/** Ableton Live .als (gzipped XML): MIDI tracks of the arrangement, tempo and locators. Audio is left out. */
export function readAbleton(bytes: Uint8Array, title: string, remembered?: Remembered): Arrangement {
  let xml: XEl;
  try {
    const raw = bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes;
    xml = parseXml(strFromU8(raw));
  } catch {
    throw new ImportError('The Ableton Live set can’t be opened (it may be damaged).');
  }
  const set = xml.tag === 'Ableton' ? kid(xml, 'LiveSet') : undefined;
  if (!set) throw new ImportError('That isn’t an Ableton Live set.');
  const a = newArrangement(title);
  const master = kid(set, 'MainTrack') ?? kid(set, 'MasterTrack');
  const tempo = master ? findAll(master, 'Tempo').find((t) => kid(t, 'Manual')) : undefined;
  if (tempo) a.bpm = clamp(Number(valueOf(tempo, 'Manual')) || 120, 20, 400);
  const tracks = kid(set, 'Tracks');
  let audio = 0;
  for (const t of tracks?.kids ?? []) {
    if (t.tag === 'AudioTrack') {
      audio += findAll(t, 'AudioClip').length;
      continue;
    }
    if (t.tag !== 'MidiTrack') continue;
    const nameEl = kid(t, 'Name');
    const name = valueOf(nameEl, 'UserName') || valueOf(nameEl, 'EffectiveName') || 'MIDI';
    const p = newPart(name);
    const chain = kid(t, 'DeviceChain');
    p.muted = valueOf(path(chain, 'Mixer', 'Speaker'), 'Manual') === 'false';
    // the first instrument: a plugin's own name, else Live's device ("DrumGroupDevice" = a Drum Rack)
    const devices = path(chain, 'DeviceChain', 'Devices')?.kids ?? [];
    const first = devices[0];
    const plug = first
      ? (findAll(first, 'PlugName')[0]?.attrs.Value ??
        findAll(first, 'Vst3PluginInfo').map((v) => valueOf(v, 'Name'))[0] ??
        '')
      : '';
    const device = plug || (first?.tag ?? '');
    p.source = `als:${device || name}`;
    if (first?.tag === 'DrumGroupDevice' && !remembered?.(p.source)) p.drums = true;
    else if (!pickStandIn(p, `${name} ${plug}`, remembered) && drumLike(p.notes)) p.drums = true;
    // arrangement clips only (session clips sit in ClipSlots)
    for (const arr of findAll(t, 'ArrangerAutomation'))
      for (const clip of findAll(arr, 'MidiClip')) {
        if (valueOf(clip, 'Disabled') === 'true') continue;
        const at = Number(valueOf(clip, 'CurrentStart') ?? clip.attrs.Time ?? 0);
        const dur = Number(valueOf(clip, 'CurrentEnd') ?? at) - at;
        const lp = kid(clip, 'Loop');
        const ls = Number(valueOf(lp, 'LoopStart') ?? 0),
          le = Number(valueOf(lp, 'LoopEnd') ?? 0);
        const on = valueOf(lp, 'LoopOn') === 'true';
        const inner: ImpNote[] = [];
        for (const kt of findAll(clip, 'KeyTrack')) {
          const key = Number(valueOf(kt, 'MidiKey') ?? 60);
          for (const ev of findAll(kt, 'MidiNoteEvent')) {
            if (ev.attrs.IsEnabled === 'false') continue;
            inner.push({
              pitch: key,
              start: num(ev, 'Time'),
              length: Math.max(0.02, num(ev, 'Duration', 0.25)),
              vel: clamp(Math.round(num(ev, 'Velocity', 100)), 1, 127),
            });
          }
        }
        const ps = on ? ls + Number(valueOf(lp, 'StartRelative') ?? 0) : ls;
        placeClip(inner, at, dur, ps, on ? { start: ls, end: le } : null, p.notes);
      }
    if (first?.tag !== 'DrumGroupDevice' && !p.drums && drumLike(p.notes)) p.drums = true;
    a.report.push(`${name}${device ? ` (${device})` : ''}${ARROW}${standInName(p)}`);
    a.parts.push(p);
  }
  for (const loc of findAll(kid(set, 'Locators') ?? { tag: '', attrs: {}, kids: [] }, 'Locator'))
    a.markers.push({ beat: Number(valueOf(loc, 'Time') ?? 0), name: valueOf(loc, 'Name') || 'Marker' });
  a.report.unshift(
    `Ableton Live set, ${a.bpm.toFixed(1)} BPM. Notes, tempo and locators come across; plugins and samples can't, so each MIDI track got a PADLAB stand-in.`,
  );
  if (audio) a.report.push(`${audio} audio clips were left out (note tracks only for now).`);
  if (!a.parts.length) throw new ImportError('The Ableton Live set has no MIDI tracks with notes.');
  return a;
}

// REAPER .rpp: nested "<TAG args" … ">" blocks of plain lines.
interface RppNode {
  head: string[];
  items: (string[] | RppNode)[];
}
const rppTokens = (line: string) =>
  [...line.matchAll(/"([^"]*)"|'([^']*)'|`([^`]*)`|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3] ?? m[4]!);
function parseRpp(text: string): RppNode {
  const root: RppNode = { head: ['#root'], items: [] };
  const stack = [root];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('<')) {
      const n: RppNode = { head: rppTokens(line.slice(1)), items: [] };
      stack[stack.length - 1]!.items.push(n);
      stack.push(n);
    } else if (line === '>') {
      if (stack.length > 1) stack.pop();
    } else stack[stack.length - 1]!.items.push(rppTokens(line));
  }
  return root;
}
const rppKids = (n: RppNode, tag: string) =>
  n.items.filter((i): i is RppNode => !Array.isArray(i) && i.head[0] === tag);
const rppLine = (n: RppNode, tag: string) =>
  n.items.find((i): i is string[] => Array.isArray(i) && i[0] === tag);

/** REAPER .rpp: MIDI items on tracks, tempo and markers (audio items are left out). */
export function readReaper(bytes: Uint8Array, title: string, remembered?: Remembered): Arrangement {
  const text = strFromU8(bytes);
  if (!/^\s*<REAPER_PROJECT/.test(text)) throw new ImportError('That isn’t a REAPER project.');
  const proj = rppKids(parseRpp(text), 'REAPER_PROJECT')[0]!;
  const a = newArrangement(title);
  const tempo = rppLine(proj, 'TEMPO');
  if (tempo) {
    a.bpm = clamp(Number(tempo[1]) || 120, 20, 400);
    if (Number(tempo[2]) > 0) a.num = clamp(Number(tempo[2]), 1, 16);
    if (Number(tempo[3]) > 0) a.den = clamp(Number(tempo[3]), 1, 16);
  }
  const beats = (sec: number) => (sec * a.bpm) / 60;
  if (
    rppKids(proj, 'TEMPOENVEX').some(
      (e) => e.items.filter((i) => Array.isArray(i) && i[0] === 'PT').length > 1,
    )
  )
    a.report.push('The project changes tempo; PADLAB keeps the first tempo for the whole song.');
  for (const m of proj.items)
    if (Array.isArray(m) && m[0] === 'MARKER' && m[3])
      a.markers.push({ beat: beats(Number(m[2]) || 0), name: m[3] });
  let audio = 0;
  for (const t of rppKids(proj, 'TRACK')) {
    const name = rppLine(t, 'NAME')?.[1] || 'Track';
    const p = newPart(name);
    p.muted = rppLine(t, 'MUTESOLO')?.[1] === '1';
    // the first instrument plugin: "VSTi: Serum (Xfer Records)" → "Serum"
    const fx = rppKids(t, 'FXCHAIN')[0];
    const inst = fx?.items.find((i): i is RppNode => !Array.isArray(i) && /i:/.test(i.head[1] ?? ''));
    const plug = (inst?.head[1] ?? '').replace(/^[A-Z0-9]+i:\s*/i, '').replace(/\s*\(.*\)\s*$/, '');
    p.source = `rpp:${plug || name}`;
    const known = !!remembered?.(p.source);
    pickStandIn(p, `${name} ${plug}`, remembered);
    for (const item of rppKids(t, 'ITEM')) {
      const src = rppKids(item, 'SOURCE')[0];
      if (!src || !/^MIDI/.test(src.head[1] ?? '')) {
        if (src) audio++;
        continue;
      }
      if (rppLine(item, 'MUTE')?.[1] === '1') continue;
      const ppq = Number(rppLine(src, 'HASDATA')?.[2]) || 960;
      const inner: ImpNote[] = [];
      const open = new Map<number, { tick: number; vel: number }[]>();
      let tick = 0;
      for (const ev of src.items) {
        const toks = Array.isArray(ev) ? ev : ev.head;
        if (!/^[EeXx]$/.test(toks[0] ?? '')) continue;
        tick += Number(toks[1]) || 0;
        if (!/^[Ee]$/.test(toks[0]!)) continue;
        const st = parseInt(toks[2] ?? '0', 16),
          d1 = parseInt(toks[3] ?? '0', 16),
          d2 = parseInt(toks[4] ?? '0', 16);
        const kind = st & 0xf0,
          key = ((st & 0x0f) << 8) | d1;
        if (kind === 0x90 && d2 > 0) {
          const list = open.get(key) ?? [];
          list.push({ tick, vel: d2 });
          open.set(key, list);
        } else if (kind === 0x80 || (kind === 0x90 && d2 === 0)) {
          const on = open.get(key)?.shift();
          if (on)
            inner.push({
              pitch: d1,
              start: on.tick / ppq,
              length: Math.max(0.02, (tick - on.tick) / ppq),
              vel: on.vel,
            });
        }
      }
      const at = beats(Number(rppLine(item, 'POSITION')?.[1]) || 0);
      const dur = beats(Number(rppLine(item, 'LENGTH')?.[1]) || 0);
      const ps = beats(Number(rppLine(item, 'SOFFS')?.[1]) || 0);
      const loops = rppLine(item, 'LOOPSRC')?.[1] === '1' && tick > 0;
      placeClip(inner, at, dur, ps, loops ? { start: 0, end: tick / ppq } : null, p.notes);
    }
    if (!known && !p.drums && drumLike(p.notes)) p.drums = true;
    a.report.push(
      `${name}${plug ? ` (${plug})` : ''}${ARROW}${standInName(p)}${known ? ' (your earlier choice)' : ''}`,
    );
    a.parts.push(p);
  }
  a.report.unshift(
    `REAPER project, ${a.bpm.toFixed(1)} BPM. Notes, tempo and markers come across; plugins and audio can't, so each track got a PADLAB stand-in.`,
  );
  if (audio) a.report.push(`${audio} audio items were left out (MIDI items only for now).`);
  if (!a.parts.length) throw new ImportError('The REAPER project has no tracks with MIDI items.');
  return a;
}

/** Every format PADLAB opens besides .padlab, by extension (for file pickers). */
export const IMPORT_EXTENSIONS = ['.mid', '.midi', '.wrk', '.flp', '.dawproject', '.als', '.rpp'] as const;
export const isImportable = (name: string) => IMPORT_EXTENSIONS.some((x) => name.toLowerCase().endsWith(x));

/** Reads any supported file by its extension. Throws ImportError with a plain message. */
export function readAny(name: string, bytes: Uint8Array, remembered?: Remembered): Arrangement {
  const ext = (/\.[^.]+$/.exec(name.toLowerCase()) ?? [''])[0];
  const title = name.replace(/\.[^.]+$/, '');
  if (ext === '.mid' || ext === '.midi') return readMidi(bytes, title);
  if (ext === '.wrk') return readWrk(bytes, title);
  if (ext === '.flp') return readFlp(bytes, title, remembered);
  if (ext === '.dawproject') return readDawProject(bytes, title, remembered);
  if (ext === '.als') return readAbleton(bytes, title, remembered);
  if (ext === '.rpp') return readReaper(bytes, title, remembered);
  throw new ImportError(`PADLAB can't open ${ext || 'that kind of'} files.`);
}

// ---------------------------------------------------------------- building Patterns

/** Section bars [from, to) with a name: at markers, else every 8 bars; no Pattern longer than 16 bars. */
function sections(
  a: Arrangement,
  bar: number,
  totalBars: number,
): { from: number; to: number; name?: string }[] {
  const marks = a.markers
    .map((m) => ({ bar: Math.round(m.beat / bar), name: m.name }))
    .filter((m) => m.bar > 0 && m.bar < totalBars)
    .sort((x, y) => x.bar - y.bar);
  const cuts = [{ bar: 0, name: a.markers.find((m) => Math.round(m.beat / bar) === 0)?.name }, ...marks];
  const out: { from: number; to: number; name?: string }[] = [];
  cuts.forEach((c, i) => {
    const end = i + 1 < cuts.length ? cuts[i + 1]!.bar : totalBars;
    if (end <= c.bar) return;
    const step = !marks.length || end - c.bar > 16 ? 8 : end - c.bar;
    for (let f = c.bar; f < end; f += step) out.push({ from: f, to: Math.min(end, f + step), name: c.name });
  });
  return out;
}

type Resolve = (p: ImpPart, pitch: number) => string | undefined;

/**
 * Cuts the arrangement into Patterns (identical sections share one), places them on `laneId` from `startBar`,
 * and adds the markers. Drum parts are written as steps on kit-piece tracks, tonal parts as notes.
 */
/**
 * Drum hits (in steps from the Pattern start) onto 16th steps. Hits that share a step keep their sound: two or more
 * at different places inside one step (32nd hats, triplet rolls) become a ratchet; doubled hits merge (loudest wins).
 */
function placeHits(
  pt: Part,
  hits: { x: number; vel: number }[],
  steps: number,
  tally: { rolls: number; merged: number },
) {
  const sounding = () => pt.steps.reduce((n, x) => n + x.ratchet, 0);
  const before = sounding();
  const buckets = new Map<number, { x: number; vel: number }[]>();
  for (const h of hits) {
    const b = Math.floor(h.x + 0.25); // a step and the three quarters after it: on-grid hit plus its roll
    let l = buckets.get(b);
    if (!l) buckets.set(b, (l = []));
    l.push(h);
  }
  for (const [b, list] of buckets) {
    const at = new Set(list.map((h) => Math.round(h.x * 48))).size; // distinct places, 1/48 step apart
    const vel = Math.max(...list.map((h) => h.vel));
    const i = clamp(at > 1 ? b : Math.round(list[0]!.x), 0, steps - 1);
    const ratchet = Math.min(8, at);
    if (ratchet > 1) tally.rolls++;
    const there = pt.steps.find((x) => x.i === i);
    if (!there) pt.steps.push({ i, vel, chance: 100, ratchet, nudgeMs: 0 } as Step);
    else {
      there.vel = Math.max(there.vel, vel);
      there.ratchet = Math.max(there.ratchet, ratchet);
    }
  }
  tally.merged += hits.length - (sounding() - before);
}

function writePatterns(song: Song, a: Arrangement, resolve: Resolve, laneId: string, startBar: number) {
  const tally = { rolls: 0, merged: 0 };
  const bar = barBeats(song);
  const barSteps = Math.round(bar * 4);
  const last = a.parts.reduce((e, p) => p.notes.reduce((x, n) => Math.max(x, n.start + n.length), e), 0);
  const totalBars = clamp(Math.ceil(last / bar - 1e-6), 1, MAX_IMPORT_BARS);
  const secs = sections(a, bar, totalBars);
  const byKey = new Map<string, Block>();
  const made: Block[] = [];
  const counts = new Map<string, number>();
  for (const s of secs) {
    const from = s.from * bar,
      to = s.to * bar,
      steps = (s.to - s.from) * barSteps;
    const parts = new Map<string, Part>();
    const hits = new Map<Part, { x: number; vel: number }[]>();
    const partFor = (id: string) => {
      let p = parts.get(id);
      if (!p) parts.set(id, (p = { trackId: id, steps: [], notes: [] }));
      return p;
    };
    for (const ip of a.parts)
      for (const n of ip.notes) {
        if (n.start < from - 1e-9 || n.start >= to - 1e-9) continue;
        const id = resolve(ip, n.pitch);
        if (id === undefined) continue;
        const pt = partFor(id);
        if (ip.drums) {
          let l = hits.get(pt);
          if (!l) hits.set(pt, (l = []));
          l.push({ x: (n.start - from) * 4, vel: n.vel });
        } else {
          const start = Math.round((n.start - from) * 960) / 960;
          pt.notes.push({
            pitch: n.pitch,
            start,
            length: Math.max(1 / 960, Math.min(n.length, to - from - start)),
            vel: n.vel,
          } as Note);
        }
      }
    for (const [pt, l] of hits) placeHits(pt, l, steps, tally);
    if (!parts.size) continue;
    const list = [...parts.values()].sort((x, y) => x.trackId.localeCompare(y.trackId));
    for (const p of list) {
      p.steps.sort((x, y) => x.i - y.i);
      p.notes.sort((x, y) => x.start - y.start || x.pitch - y.pitch);
    }
    const key = `${steps}|${JSON.stringify(list)}`;
    let b = byKey.get(key);
    if (!b) {
      const base = s.name || a.title || 'Import';
      const k = (counts.get(base) ?? 0) + 1;
      counts.set(base, k);
      b = {
        id: uniqueId(
          'b',
          [...song.blocks, ...made].map((x) => x.id),
        ),
        name: `${base} ${k}`,
        color: song.tracks.find((t) => t.id === list[0]!.trackId)?.color ?? '#3AA0FF',
        lengthSteps: steps,
        stepsPerBeat: 4,
        parts: list,
        chords: [],
        voicing: {},
      };
      made.push(b);
      byKey.set(key, b);
    }
    if (!song.blocks.includes(b)) song.blocks.push(b);
    placeBlock(song, laneId, b.id, startBar + s.from);
  }
  const marks = a.markers
    .map((m) => ({ bar: Math.round(m.beat / bar), name: m.name }))
    .filter((m) => m.bar < totalBars)
    .sort((x, y) => x.bar - y.bar);
  const colors = ['#7CE0FF', '#3AA0FF', '#8B6CFF', '#FF5FA2', '#FFB020', '#22D3A6'];
  marks.forEach((m, i) => {
    const end = i + 1 < marks.length ? marks[i + 1]!.bar : totalBars;
    if (end > m.bar)
      song.arrange.sections.push({
        name: m.name.slice(0, 24),
        startBar: startBar + m.bar,
        lengthBars: end - m.bar,
        color: colors[i % colors.length]!,
      });
  });
  song.arrange.sections.sort((x, y) => x.startBar - y.startBar);
  const { rolls, merged } = tally;
  const drumNotes = [
    rolls ? `${rolls} drum roll${rolls === 1 ? '' : 's'} inside one step kept as ratchets.` : '',
    merged ? `${merged} doubled drum hit${merged === 1 ? '' : 's'} (same sound, same step) merged.` : '',
  ].filter(Boolean);
  return { patterns: made.length, bars: totalBars, sections: secs.length, drumNotes };
}

const NEW_COLORS = ['#3AA0FF', '#5B8CFF', '#22D3A6', '#7CE0FF', '#B07CFF', '#FF5FA2', '#FFB020', '#8B6CFF'];
const nextId = (song: Song) =>
  uniqueId(
    't',
    song.tracks.map((t) => t.id),
  );

/** The drum key a part's note plays: a one-sound channel named "Kick" plays the kick whatever key it sits on. */
function drumKey(p: ImpPart, pitch: number): number {
  if (!p.gmDrums) {
    const named = pieceFromName(p.name);
    if (named !== undefined && new Set(p.notes.map((n) => n.pitch)).size <= 2) return named;
  }
  return pitch;
}

function newKitRow(song: Song, piece: number, name: string, mute: boolean): string {
  const kitId = song.tracks.find((t) => t.kitId)?.kitId ?? 'kit1';
  const t = makeTrack(nextId(song), name, '#FF9F6B', { type: 'kit', id: `${kitId}:${piece}` }, false, {
    kitId,
    kitPiece: piece,
    mute,
  });
  song.tracks.push(t);
  if (!song.kits.some((k) => k.id === kitId))
    song.kits.push({ id: kitId, name: 'Kit 1 · GM Standard', folded: false });
  return t.id;
}

/** The kit's row for a drum sound (a playing row first), made when missing; `skip` = this import's muted rows. */
function kitTrackFor(song: Song, piece: number, skip: Set<string>): string {
  const aliased = DRUM_ALIAS[piece];
  const ok = (t: Track, k: number) => t.kitPiece === k && !skip.has(t.id);
  const find = (k: number) =>
    song.tracks.find((t) => ok(t, k) && !t.mute) ?? song.tracks.find((t) => ok(t, k));
  const own = find(piece) ?? (aliased !== undefined ? find(aliased) : undefined);
  return own ? own.id : newKitRow(song, piece, GM_DRUM_NAMES[piece] ?? `Drum ${piece}`, false);
}

/**
 * Drum rows for one import. A drum track that plays goes to the kit's row for each sound; one that was muted in its
 * own program (an alternate beat) gets its own muted rows, "Kick · Track 1", so nothing is lost and nothing extra
 * sounds (John 2026-12-12). Past MAX_TRACKS rows, muted hits are left out and counted.
 */
function drumRows(song: Song) {
  const alt = new Map<ImpPart, Map<number, string>>();
  const altIds = new Set<string>();
  const out = {
    left: 0,
    rowFor(p: ImpPart, pitch: number): string | undefined {
      const piece = drumKey(p, pitch);
      if (!p.muted) return kitTrackFor(song, piece, altIds);
      let rows = alt.get(p);
      if (!rows) alt.set(p, (rows = new Map()));
      let id = rows.get(piece);
      if (!id) {
        if (song.tracks.length >= MAX_TRACKS) {
          out.left++;
          return undefined;
        }
        const name = `${GM_DRUM_NAMES[piece] ?? `Drum ${piece}`} · ${p.name || 'muted'}`;
        rows.set(piece, (id = newKitRow(song, piece, name, true)));
        altIds.add(id);
      }
      return id;
    },
    report(): string[] {
      const kept = [...alt.keys()].filter((p) => alt.get(p)!.size).map((p) => p.name || '(no name)');
      return [
        kept.length ? `Muted drum tracks kept on their own muted rows: ${kept.join(', ')}.` : '',
        out.left ? `${out.left} hits of muted drum tracks left out (${MAX_TRACKS} rows at most).` : '',
      ].filter(Boolean);
    },
  };
  return out;
}

function newTonalTrack(song: Song, p: ImpPart): Track {
  const inst: Instrument = p.instrument ?? { type: 'gm', id: 'gm', program: clamp(p.program, 0, 127) + 1 };
  const t = makeTrack(
    nextId(song),
    (p.name || gmName(p.program)).slice(0, 24),
    NEW_COLORS[song.tracks.length % NEW_COLORS.length]!,
    inst,
    true,
    { mute: p.muted },
  );
  if (p.source) {
    t.importSource = p.source;
    t.importStandIn = instrumentSpec(inst);
  }
  song.tracks.push(t);
  return t;
}

/** A new song from an arrangement: the starter's kit tracks, a track per tonal part, Patterns laid out in SONG. */
export function arrangementToSong(a: Arrangement, now = new Date()): { song: Song; report: string[] } {
  tidy(a);
  if (!a.parts.length) throw new ImportError('There are no notes to import.');
  const song = newSong(now);
  song.meta.title = a.title || 'Imported';
  song.meta.template = 'import';
  song.transport.bpm = song.notebook.bpm = clamp(Math.round(a.bpm * 10) / 10, 40, 300);
  song.transport.timeSig = [a.num, a.den];
  song.notebook.timeSig = [a.num, a.den];
  song.tracks = song.tracks.filter((t) => t.kitId);
  song.blocks = [];
  song.arrange.clips = [];
  song.arrange.lanes = [{ id: 'L1', name: '', type: 'block' }]; // shown as ROW 1
  const tonal = new Map<ImpPart, string>();
  const drums = drumRows(song);
  const res = writePatterns(
    song,
    a,
    (p, pitch) => {
      if (p.drums) return drums.rowFor(p, pitch);
      let id = tonal.get(p);
      if (!id) tonal.set(p, (id = newTonalTrack(song, p).id));
      return id;
    },
    'L1',
    0,
  );
  regroup(song); // family order and colours, as on Windows after an import
  const notes = a.parts.reduce((s, p) => s + p.notes.length, 0);
  const report = [
    `${notes} notes at ${song.transport.bpm} BPM in ${a.num}/${a.den}.`,
    `${song.tracks.length} tracks; ${res.bars} bars in ${res.patterns} Patterns, laid out in SONG.`,
    ...res.drumNotes,
    ...drums.report(),
    ...a.report,
  ];
  return { song, report };
}

/** Is a track empty everywhere (no steps or notes in any Pattern)? */
const unused = (song: Song, id: string) =>
  !song.blocks.some((b) => b.parts.some((p) => p.trackId === id && (p.steps.length || p.notes.length)));

/**
 * IMPORT MIDI into the open song (Windows importInto / mergeIntoSong): new Patterns on the first Pattern row after
 * its last clip. Drums go to kit-piece tracks by GM key (made when missing); a tonal part goes to an unused track of
 * the same GM group, then the same family, else a new GM track. Call inside one store.edit. Returns the report.
 */
export function importInto(song: Song, a: Arrangement): string[] {
  tidy(a);
  if (!a.parts.length) throw new ImportError('There are no notes to import.');
  let lane = song.arrange.lanes.find((l) => l.type === 'block');
  if (!lane) {
    lane = {
      id: uniqueId(
        'L',
        song.arrange.lanes.map((l) => l.id),
      ),
      name: '',
      type: 'block',
    };
    song.arrange.lanes.unshift(lane);
  }
  const start = song.arrange.clips
    .filter((c) => c.laneId === lane.id)
    .reduce((e, c) => Math.max(e, Math.ceil(c.startBar + c.lengthBars - 1e-6)), 0);
  const taken = new Set<string>();
  const tonal = new Map<ImpPart, string>();
  const drums = drumRows(song);
  const reused: string[] = [];
  const pick = (p: ImpPart): string => {
    const free = song.tracks.filter((t) => t.pitched && !t.kitId && !taken.has(t.id) && unused(song, t.id));
    const prog = p.instrument ? -1 : p.program;
    const group =
      prog >= 0
        ? free.find(
            (t) =>
              t.instrument.type === 'gm' &&
              Math.floor(((t.instrument.program ?? 1) - 1) / 8) === Math.floor(prog / 8),
          )
        : undefined;
    const fam = prog >= 0 ? familyOfProgram(prog + 1) : undefined;
    const t = group ?? (fam ? free.find((x) => familyOf(x) === fam) : undefined);
    if (t) {
      reused.push(`${p.name || gmName(p.program)}${ARROW}${t.name}`);
      return t.id;
    }
    return newTonalTrack(song, p).id;
  };
  const res = writePatterns(
    song,
    a,
    (p, pitch) => {
      if (p.drums) return drums.rowFor(p, pitch);
      let id = tonal.get(p);
      if (!id) {
        tonal.set(p, (id = pick(p)));
        taken.add(id);
      }
      return id;
    },
    lane.id,
    start,
  );
  regroup(song);
  const report = [
    `${res.patterns} new Pattern${res.patterns === 1 ? '' : 's'} (${res.bars} bar${res.bars === 1 ? '' : 's'}) placed on ${lane.name || 'ROW 1'} from bar ${start + 1}.`,
    ...res.drumNotes,
    ...drums.report(),
    ...(reused.length ? [`Played on tracks you had: ${reused.join(', ')}.`] : []),
    ...(Math.abs(a.bpm - song.transport.bpm) > 0.5
      ? [`The file is at ${Math.round(a.bpm)} BPM; the song stays at ${song.transport.bpm} BPM.`]
      : []),
    ...a.report,
  ];
  return report;
}

/** Kept for callers and tests: a MIDI file straight to a new song. */
export const midiToSong = (bytes: Uint8Array, title: string, now = new Date()) =>
  arrangementToSong(readMidi(bytes, title), now);
