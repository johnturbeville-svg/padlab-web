/**
 * LIVE PADS (PADLAB for Windows src/model/LivePads.* and RecordModes.*): the performance kit, note pads in the song key,
 * the key's 8 chords, the PC keyboard map, CAPTURE, and writing a recorded pass into a Pattern
 * (REPLACE / OVERDUB / FILL GAPS, quantize on record).
 */
import { NOTE_NAMES } from './chords';
import { SCALES } from './forceToKey';
import { makeTrack } from './song';
import { regroup } from './families';
import type { Block, Part, Song, Step, Track } from './types';

export interface KitPiece {
  note: number;
  name: string;
  shape: 'drum' | 'kick' | 'cymbal' | 'china' | 'ride' | 'hat' | 'cowbell' | 'triangle' | 'sub';
  /** Centre and radius in the Windows design space, 12.2 × 4.2 units. */
  x: number;
  y: number;
  r: number;
}

/** The performance kit, placed as on PADLAB for Windows (PlayDock::kit). */
export const LIVE_KIT: KitPiece[] = [
  { note: 55, name: 'SPLASH', shape: 'cymbal', x: 0.45, y: 0.5, r: 0.38 },
  { note: 56, name: 'COWBELL', shape: 'cowbell', x: 0.55, y: 1.85, r: 0.5 },
  { note: 52, name: 'CHINA', shape: 'china', x: 1.55, y: 0.7, r: 0.7 },
  { note: 46, name: 'OPEN HAT', shape: 'hat', x: 2.45, y: 1.9, r: 0.65 },
  { note: 42, name: 'CLOSED HAT', shape: 'hat', x: 2.1, y: 3.15, r: 0.65 },
  { note: 49, name: 'CRASH 1', shape: 'cymbal', x: 3.5, y: 0.8, r: 0.8 },
  { note: 50, name: 'TOM 1', shape: 'drum', x: 4.35, y: 1.75, r: 0.45 },
  { note: 48, name: 'TOM 2', shape: 'drum', x: 5.35, y: 1.75, r: 0.5 },
  { note: 47, name: 'TOM 3', shape: 'drum', x: 6.4, y: 1.75, r: 0.55 },
  { note: 45, name: 'TOM 4', shape: 'drum', x: 7.5, y: 1.75, r: 0.58 },
  { note: 38, name: 'SNARE', shape: 'drum', x: 3.7, y: 3.05, r: 0.85 },
  { note: 43, name: 'FLOOR 1', shape: 'drum', x: 5.25, y: 3.35, r: 0.68 },
  { note: 41, name: 'FLOOR 2', shape: 'drum', x: 6.65, y: 3.35, r: 0.72 },
  { note: 110, name: 'FLOOR 3', shape: 'drum', x: 8.15, y: 3.35, r: 0.76 },
  { note: 51, name: 'RIDE', shape: 'ride', x: 8.9, y: 0.85, r: 0.85 },
  { note: 57, name: 'CRASH 2', shape: 'cymbal', x: 10.8, y: 0.75, r: 0.72 },
  { note: 81, name: 'TRIANGLE', shape: 'triangle', x: 11.75, y: 1.8, r: 0.4 }, // a row below CRASH 2's name
  { note: 36, name: 'BASS DRUM', shape: 'kick', x: 10.35, y: 2.6, r: 1.15 },
  { note: 109, name: '808 SUB', shape: 'sub', x: 11.6, y: 3.75, r: 0.45 },
];
/** The ride's dome plays the ride bell. */
export const RIDE_BELL = 53;
const HATS = [42, 44, 46];

/** PC keyboard (Windows map): A-row white keys and W-row black keys from C; Z / X = octave down / up. */
export const QWERTY_ROW = 'awsedftgyhujkolp;';
export const qwertySemitone = (key: string) =>
  key.length === 1 ? QWERTY_ROW.indexOf(key.toLowerCase()) : -1;

/** Kit tracks play one piece each (BEAT GRID steps); every other track plays notes. */
export const isKitTrack = (t: Track) => t.kitPiece !== undefined && !t.pitched;

/**
 * The track a kit piece plays on: its own track, else for the hats another hat track (so the closed hat chokes the open
 * one), else the first kit track (it plays the piece at that note). Undefined when the song has no kit track.
 */
export function trackForPiece(song: Song, note: number): Track | undefined {
  const kit = song.tracks.filter(isKitTrack);
  return (
    kit.find((t) => t.kitPiece === note) ??
    (HATS.includes(note) ? kit.find((t) => HATS.includes(t.kitPiece!)) : undefined) ??
    kit[0]
  );
}

const scaleOf = (s: Song['notebook']['key']) => SCALES[s.scale === 'major' ? 'major' : 'minor'];

/**
 * Note pads in the song key: `rows` × `cols` scale notes, bottom row first. The bottom-left pad is the key's root in
 * `octave` (C4 = 60 is octave 4); left to right walks the scale, each row up is a fourth (three scale steps) higher.
 */
export function notePads(key: Song['notebook']['key'], octave: number, cols = 8, rows = 4): number[][] {
  const sc = scaleOf(key),
    base = 12 * (octave + 1) + key.root;
  const at = (step: number) =>
    base + 12 * Math.floor(step / sc.length) + sc[((step % sc.length) + sc.length) % sc.length]!;
  return Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => at(r * 3 + c)));
}

/** The key's 8 chords: its seven triads (stacked thirds in the scale) and the tonic an octave up. */
export function keyChords(
  key: Song['notebook']['key'],
  octave: number,
): { name: string; pitches: number[] }[] {
  const sc = scaleOf(key),
    base = 12 * (octave + 1) + key.root;
  const at = (step: number) => base + 12 * Math.floor(step / sc.length) + sc[step % sc.length]!;
  return Array.from({ length: 8 }, (_, d) => {
    const p = [at(d), at(d + 2), at(d + 4)];
    const third = p[1]! - p[0]!,
      fifth = p[2]! - p[0]!;
    const type = third === 4 ? '' : fifth === 6 ? 'dim' : 'm';
    return { name: `${NOTE_NAMES[p[0]! % 12]}${type}`, pitches: p };
  });
}

/** ARP orders (Windows arp modes) → the sequence a held chord plays, `octaves` high. RANDOM = a seeded shuffle. */
export function arpSequence(held: number[], mode: number, octaves: number, seed = 1): number[] {
  if (!held.length) return [];
  const sorted = [...held].sort((a, b) => a - b);
  const span = (list: number[]) =>
    Array.from({ length: Math.max(1, Math.min(4, octaves)) }, (_, o) => list.map((p) => p + 12 * o)).flat();
  const up = span(sorted);
  switch (mode) {
    case 1:
      return [...up].reverse();
    case 2:
      return up.length > 2 ? [...up, ...up.slice(1, -1).reverse()] : up;
    case 3: {
      const down = [...up].reverse();
      return down.length > 2 ? [...down, ...down.slice(1, -1).reverse()] : down;
    }
    case 4: {
      let s = seed >>> 0 || 1;
      return Array.from({ length: Math.max(8, up.length * 2) }, () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return up[s % up.length]!;
      });
    }
    case 5:
      return span(held);
    default:
      return up;
  }
}

// ---------- recording a pass into a Pattern (Windows recmode::writePass) ----------
export type RecMode = 'replace' | 'overdub' | 'fill';
/** A played note, in beats from the Pattern's start. */
export interface LiveNote {
  trackId: string;
  pitch: number;
  start: number;
  length: number;
  vel: number;
}
export const REC_MODES: { id: RecMode; name: string; hint: string }[] = [
  { id: 'replace', name: 'REPLACE', hint: 'What you play replaces what was there, where you played it.' },
  { id: 'overdub', name: 'OVERDUB', hint: 'What you play is added on top of what is there.' },
  { id: 'fill', name: 'FILL GAPS', hint: 'Only adds notes where the track was silent.' },
];

function partOf(b: Block, trackId: string): Part {
  let p = b.parts.find((x) => x.trackId === trackId);
  if (!p) b.parts.push((p = { trackId, steps: [], notes: [] }));
  return p;
}

/**
 * Writes one recorded pass into Pattern `bi`. `span` [from, to) in beats is where the pass was recording; REPLACE clears
 * it on the tracks that were played. Kit tracks get steps on the Pattern's grid; other tracks get notes, snapped to
 * `quantize` steps per beat when it is above 0. Returns how many notes landed.
 */
export function writePass(
  song: Song,
  bi: number,
  notes: LiveNote[],
  span: [number, number],
  mode: RecMode,
  quantize: number,
): number {
  const b = song.blocks[bi];
  if (!b) return 0;
  const spb = b.stepsPerBeat || 4,
    beats = b.lengthSteps / spb;
  let landed = 0;
  for (const trackId of [...new Set(notes.map((n) => n.trackId))]) {
    const t = song.tracks.find((x) => x.id === trackId);
    if (!t) continue;
    const mine = notes.filter((n) => n.trackId === trackId);
    const p = partOf(b, trackId);
    if (isKitTrack(t)) {
      const [i0, i1] = [Math.round(span[0] * spb), Math.round(span[1] * spb)];
      if (mode === 'replace') p.steps = p.steps.filter((s) => s.i < i0 || s.i >= i1);
      for (const n of mine) {
        const i = ((Math.round(n.start * spb) % b.lengthSteps) + b.lengthSteps) % b.lengthSteps;
        const old = p.steps.find((s) => s.i === i);
        if (old) {
          if (mode === 'fill') continue;
          old.vel = Math.max(old.vel, n.vel);
        } else p.steps.push({ i, vel: n.vel, chance: 100, ratchet: 1, nudgeMs: 0 } as Step);
        landed++;
      }
      p.steps.sort((a, z) => a.i - z.i);
    } else {
      if (mode === 'replace') p.notes = p.notes.filter((x) => x.start < span[0] || x.start >= span[1]);
      for (const n of mine) {
        const g = quantize > 0 ? 1 / quantize : 0;
        let start = g ? Math.round(n.start / g) * g : n.start,
          length = g ? Math.max(g, Math.round(n.length / g) * g) : Math.max(1 / 32, n.length);
        start = ((start % beats) + beats) % beats;
        length = Math.min(length, beats - start);
        if (length <= 0) continue;
        const end = start + length;
        if (mode === 'fill' && p.notes.some((x) => x.start < end && x.start + x.length > start)) continue;
        if (p.notes.some((x) => x.pitch === n.pitch && Math.abs(x.start - start) < 1e-6)) continue;
        p.notes.push({ pitch: n.pitch, start, length, vel: n.vel });
        landed++;
      }
      p.notes.sort((a, z) => a.start - z.start || a.pitch - z.pitch);
    }
  }
  return landed;
}

/** True when Pattern `bi` already has steps or notes (arming REC asks first, as on Windows). */
export const patternHasNotes = (song: Song, bi: number) =>
  !!song.blocks[bi]?.parts.some((p) => p.steps.length || p.notes.length);

// ---------- CAPTURE (Windows Capture::lastPhrase / makeBlock) ----------
/** A note as it was played, in milliseconds (performance.now). */
export interface PlayedNote {
  trackId: string;
  pitch: number;
  vel: number;
  t: number;
  len: number;
}

/**
 * The last phrase: the notes after the last pause of 2.5 s or more, on a 1/16 grid at the song tempo, the first note on
 * beat 1, rounded up to 1, 2, 4 or 8 bars. Null when nothing was played.
 */
export function capturePhrase(
  played: PlayedNote[],
  bpm: number,
  beatsPerBar = 4,
): { notes: LiveNote[]; bars: number } | null {
  if (!played.length) return null;
  const sorted = [...played].sort((a, z) => a.t - z.t);
  let first = 0;
  for (let i = 1; i < sorted.length; i++)
    if (sorted[i]!.t - (sorted[i - 1]!.t + sorted[i - 1]!.len) >= 2500) first = i;
  const phrase = sorted.slice(first);
  const msPerBeat = 60000 / bpm,
    t0 = phrase[0]!.t;
  const q = (beats: number) => Math.round(beats * 4) / 4;
  const notes = phrase.map((n) => ({
    trackId: n.trackId,
    pitch: n.pitch,
    vel: n.vel,
    start: q((n.t - t0) / msPerBeat),
    length: Math.max(0.25, q(n.len / msPerBeat)),
  }));
  const endBeats = Math.max(...notes.map((n) => n.start + (n.length > 0.25 ? n.length : 0.25)));
  const need = Math.ceil(endBeats / beatsPerBar - 1e-6);
  const bars = [1, 2, 4, 8].find((b) => b >= need) ?? 8;
  return { notes: notes.filter((n) => n.start < bars * beatsPerBar), bars };
}

/** CAPTURE: a new Pattern "Captured n" holding the phrase; returns its index. */
export function makeCaptureBlock(song: Song, phrase: { notes: LiveNote[]; bars: number }): number {
  const beatsPerBar = song.transport.timeSig?.[0] ?? 4;
  let n = 1;
  while (song.blocks.some((b) => b.name === `Captured ${n}`)) n++;
  let k = song.blocks.length + 1;
  while (song.blocks.some((b) => b.id === `b${k}`)) k++;
  const block: Block = {
    id: `b${k}`,
    name: `Captured ${n}`,
    color: '#7CE0FF',
    parts: [],
    chords: [],
    voicing: {},
    stepsPerBeat: 4,
    lengthSteps: phrase.bars * beatsPerBar * 4,
  };
  song.blocks.push(block);
  const bi = song.blocks.length - 1;
  writePass(song, bi, phrase.notes, [0, phrase.bars * beatsPerBar], 'overdub', 4);
  return bi;
}

/** Adds a kit-piece track for a piece the song doesn't have yet (named as on the LIVE PADS kit). */
export function addKitPieceTrack(song: Song, note: number): Track {
  const kitId = song.tracks.find(isKitTrack)?.kitId ?? 'kit1';
  let k = song.tracks.length + 1;
  while (song.tracks.some((t) => t.id === `t${k}`)) k++;
  const name =
    LIVE_KIT.find((p) => p.note === note)?.name ?? (note === RIDE_BELL ? 'RIDE BELL' : `Drum ${note}`);
  const t = makeTrack(
    `t${k}`,
    name.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()),
    '#FF9F6B',
    { type: 'kit', id: `${kitId}:${note}` },
    false,
    {
      kitId,
      kitPiece: note,
    },
  );
  song.tracks.push(t);
  regroup(song); // a new track takes its family's place and colour (same undo step)
  return t;
}

/**
 * Notes played on a kit track at another piece's note (a pad whose piece has no track yet, or the open hat played on the
 * hats track) go to that piece's own track, made if needed — so the recording keeps what was played.
 */
export function routeKitNotes(song: Song, notes: LiveNote[]): LiveNote[] {
  return notes.map((n) => {
    const t = song.tracks.find((x) => x.id === n.trackId);
    if (!t || !isKitTrack(t) || t.kitPiece === n.pitch) return n;
    const own =
      song.tracks.find((x) => isKitTrack(x) && x.kitPiece === n.pitch) ?? addKitPieceTrack(song, n.pitch);
    return { ...n, trackId: own.id };
  });
}
