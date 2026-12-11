/**
 * PIANO GRID editing logic (W06): snap values, quantize, chord placement, transpose.
 * Pure functions over the song model so they are unit-tested and reused by the UI.
 */
import type { Block, Note, Part, Song, Track } from './types';
import { forcePitch } from './forceToKey';
import { NOTE_NAMES, parseChord, parsePitchClass, splitChords } from './chords';

/** Snap values in beats. "Beat" follows the time signature's beat; in 4/4 it equals 1/4. */
export const SNAP_VALUES = ['Off', 'Bar', 'Beat', '1/4', '1/8', '1/16', '1/4 T', '1/8 T', '1/16 T'] as const;
export type SnapName = (typeof SNAP_VALUES)[number];

export function snapBeats(snap: SnapName, timeSig: [number, number] = [4, 4]): number {
  const beat = 4 / timeSig[1]; // one beat in quarter notes
  switch (snap) {
    case 'Off':
      return 0;
    case 'Bar':
      return timeSig[0] * beat;
    case 'Beat':
      return beat;
    case '1/4':
      return 1;
    case '1/8':
      return 0.5;
    case '1/16':
      return 0.25;
    case '1/4 T':
      return 2 / 3;
    case '1/8 T':
      return 1 / 3;
    case '1/16 T':
      return 1 / 6;
  }
}

export const isTriplet = (snap: SnapName) => snap.endsWith('T');

/** Moves a time toward the nearest grid line by `strength` (0–1). Snap 0 (Off) leaves it alone. */
export function quantizeTime(t: number, grid: number, strength = 1): number {
  if (!grid) return t;
  const target = Math.round(t / grid) * grid;
  return strength >= 1 ? target : t + (target - t) * strength;
}

/** Down to the grid line at or before t. */
export const floorToGrid = (t: number, grid: number) => (grid ? Math.floor(t / grid + 1e-9) * grid : t);

/** Transposes a chord name ("Am7/C" + 3 → "Cm7/D#"). Unknown names are returned unchanged. */
export function transposeChordName(name: string, semis: number): string {
  const m = /^([A-Ga-g][#b]?)([^/]*)(?:\/([A-Ga-g][#b]?))?$/.exec(name);
  if (!m || !parseChord(name)) return name;
  const shift = (pc: number) => NOTE_NAMES[(((pc + semis) % 12) + 12) % 12]!;
  return shift(parsePitchClass(m[1]!)!) + (m[2] ?? '') + (m[3] ? '/' + shift(parsePitchClass(m[3])!) : '');
}

export interface PlaceResult {
  placed: string[];
  unknown: string[];
  extendedTo?: number;
}

/**
 * Writes typed chords as notes on one track and into the Block's chord lane.
 * Each chord lasts `beatsEach`; existing notes and chord marks under the new chords are replaced.
 * The Block grows (to 2 or 4 bars) if the chords need the room.
 */
export function placeChords(
  song: Song,
  blockIndex: number,
  trackId: string,
  text: string,
  beatsEach: number,
  startBeat: number,
  vel: number,
): PlaceResult {
  const b = song.blocks[blockIndex]!;
  const tokens = splitChords(text);
  const chords = tokens.map((t) => ({ t, c: parseChord(t) }));
  const unknown = chords.filter((x) => !x.c).map((x) => x.t);
  const good = chords.filter((x) => x.c).map((x) => x.c!);
  const res: PlaceResult = { placed: [], unknown };
  const need = startBeat + good.length * beatsEach;
  const before = b.lengthSteps;
  while (b.lengthSteps / b.stepsPerBeat < need && b.lengthSteps < 64) b.lengthSteps *= 2;
  if (b.lengthSteps !== before) res.extendedTo = b.lengthSteps;
  const beats = b.lengthSteps / b.stepsPerBeat;
  let part = b.parts.find((p) => p.trackId === trackId);
  if (!part) {
    part = { trackId, steps: [], notes: [] };
    b.parts.push(part);
  }
  b.chords = b.chords ?? [];
  let at = startBeat;
  for (const c of good) {
    if (at >= beats) break;
    const len = Math.min(beatsEach, beats - at);
    part.notes = part.notes.filter((n) => !(n.start >= at - 1e-9 && n.start < at + len - 1e-9));
    b.chords = b.chords.filter((x) => x.start + x.length <= at + 1e-9 || x.start >= at + len - 1e-9);
    for (const p of c.pitches) part.notes.push({ pitch: p, start: at, length: len, vel });
    b.chords.push({ name: c.name, start: at, length: len });
    res.placed.push(c.name);
    at += len;
  }
  b.chords.sort((x, y) => x.start - y.start);
  part.notes.sort((x, y) => x.start - y.start || x.pitch - y.pitch);
  return res;
}

/** Transposes notes: one track, or every pitched track in the Block (drums never move); chord names follow when all move. */
export function transposeBlock(
  song: Song,
  block: Block,
  semis: number,
  scope: { trackId: string } | 'allPitched',
  only?: Set<number>,
): number {
  let moved = 0;
  for (const p of block.parts) {
    const t = song.tracks.find((x) => x.id === p.trackId);
    if (!t || !t.pitched) continue;
    if (scope !== 'allPitched' && p.trackId !== scope.trackId) continue;
    p.notes.forEach((n, i) => {
      if (only && scope !== 'allPitched' && !only.has(i)) return;
      n.pitch = Math.max(0, Math.min(127, n.pitch + semis));
      moved++;
    });
  }
  if (scope === 'allPitched')
    (block.chords ?? []).forEach((c) => {
      c.name = transposeChordName(c.name, semis);
    });
  return moved;
}

// ---------------- Windows PIANO GRID edits (GridEdits.cpp) ----------------

/** ZOOM: how many bars fit across (index 0–4); ROWS: row heights in px (index 0–4). */
export const ZOOM_BARS = [1, 2, 4, 8, 16] as const;
export const ROW_SIZES = [12, 16, 20, 28, 40] as const;
/** EACH CHORD lengths in beats. */
export const CHORD_EACH: [number, string][] = [
  [2, '½ Bar'],
  [4, '1 Bar'],
  [8, '2 Bars'],
  [12, '3 Bars'],
  [16, '4 Bars'],
];
const MAX_BEATS = 64; // 16 bars of 4/4
const EPS = 1e-6;

/** Drums: not pitched, or a kit piece. They are never transposed or forced to key. */
export const isDrumTrack = (t: Track) => !t.pitched || !!t.kitId;
export const wasForced = (n: Note) => !!n.forced || n.forcedFrom !== undefined;
export const blockBeatsOf = (b: Block) => b.lengthSteps / (b.stepsPerBeat || 4);

function partFor(b: Block, trackId: string): Part {
  let p = b.parts.find((x) => x.trackId === trackId);
  if (!p) {
    p = { trackId, steps: [], notes: [] };
    b.parts.push(p);
  }
  return p;
}
/** Grows a Pattern to whole bars that reach `endBeat` (never past 16 bars). */
function growTo(b: Block, endBeat: number) {
  const bars = Math.ceil(Math.min(MAX_BEATS, endBeat) / 4 - EPS);
  const steps = Math.round(bars * 4 * (b.stepsPerBeat || 4));
  if (steps > b.lengthSteps) b.lengthSteps = steps;
}

/**
 * QUANTIZE: starts move toward the grid by `strength` (0–1); a note at least one grid step long keeps its end
 * on the grid too. Returns how many notes moved.
 */
export function quantizeNotes(notes: Note[], grid: number, strength: number): number {
  if (!grid) return 0;
  let moved = 0;
  for (const n of notes) {
    const s0 = n.start,
      e0 = n.start + n.length;
    const s1 = quantizeTime(s0, grid, strength);
    let e1 = e0 - s0 + s1;
    if (e0 - s0 >= grid - EPS) e1 = Math.max(s1 + grid / 2, quantizeTime(e0, grid, strength));
    if (Math.abs(s1 - s0) > EPS || Math.abs(e1 - e0) > EPS) {
      moved++;
      n.start = Math.max(0, s1);
      n.length = e1 - s1;
    }
  }
  return moved;
}

/** SLICE: cuts note `i` in two at `at` (strictly inside). */
export function sliceNote(notes: Note[], i: number, at: number): boolean {
  const n = notes[i];
  const min = 1 / 32;
  if (!n || at <= n.start + min / 2 || at >= n.start + n.length - min / 2) return false;
  const second: Note = { pitch: n.pitch, start: at, length: n.start + n.length - at, vel: n.vel };
  n.length = at - n.start;
  notes.splice(i + 1, 0, second);
  return true;
}

/** Where PLACE CHORDS starts: after the last bar that has notes on the track (bar 1 when empty). */
export function nextChordBeat(b: Block, trackId: string): number {
  const end = Math.max(0, ...(b.parts.find((p) => p.trackId === trackId)?.notes ?? []).map((n) => n.start + n.length));
  return Math.ceil(end / 4 - EPS) * 4;
}

/**
 * PLACE CHORDS (Windows): each known chord, `beatsEach` long, one after another from `startBeat`; names go on the
 * chord lane (replacing lane chords there); the Pattern grows to whole bars, up to 16. Force to Key applies.
 */
export function placeChordsAt(
  song: Song,
  bi: number,
  trackId: string,
  text: string,
  beatsEach: number,
  startBeat: number,
  vel = 100,
): { placed: string[]; unknown: string[] } {
  const b = song.blocks[bi]!;
  const tokens = splitChords(text);
  const parsed = tokens.map((t) => ({ t, c: parseChord(t) }));
  const unknown = parsed.filter((x) => !x.c).map((x) => x.t);
  const good = parsed.filter((x) => x.c).map((x) => ({ text: x.t, c: x.c! }));
  const placed: string[] = [];
  if (!good.length || beatsEach <= 0) return { placed, unknown };
  const wantEnd = Math.min(MAX_BEATS, startBeat + beatsEach * good.length);
  growTo(b, wantEnd);
  b.chords = (b.chords ?? []).filter((c) => !(c.start < wantEnd - EPS && c.start + c.length > startBeat + EPS));
  const part = partFor(b, trackId);
  const track = song.tracks.find((t) => t.id === trackId);
  let at = startBeat;
  for (const { text: name, c } of good) {
    if (at >= MAX_BEATS - EPS) break;
    const len = Math.min(beatsEach, MAX_BEATS - at);
    for (const p of c.pitches) {
      const forced = track && !isDrumTrack(track) ? forcePitch(song, b, p, at) : p;
      part.notes.push({ pitch: forced, start: at, length: len, vel, ...(forced !== p ? { forcedFrom: p } : {}) });
    }
    b.chords.push({ name, start: at, length: len });
    placed.push(c.name);
    at += beatsEach;
  }
  b.chords.sort((x, y) => x.start - y.start);
  return { placed, unknown };
}

/** TRANSPOSE (Windows): one track, or (trackId null) every non-drum track; chord names follow; totals are kept for Reset. */
export function transposeNotes(song: Song, bi: number, trackId: string | null, semis: number) {
  if (!semis) return;
  const b = song.blocks[bi]!;
  for (const t of song.tracks) {
    if ((trackId && t.id !== trackId) || isDrumTrack(t)) continue;
    const p = b.parts.find((x) => x.trackId === t.id);
    if (!p) continue;
    p.notes.forEach((n) => (n.pitch = Math.max(0, Math.min(127, n.pitch + semis))));
    p.transpose = (p.transpose ?? 0) + semis;
  }
  if (b.chords?.length) {
    b.chords.forEach((c) => (c.name = transposeChordName(c.name, semis)));
    b.chordTranspose = (b.chordTranspose ?? 0) + semis;
  }
}
export function resetTranspose(song: Song, bi: number, trackId: string | null) {
  const b = song.blocks[bi]!;
  for (const t of song.tracks) {
    if ((trackId && t.id !== trackId) || isDrumTrack(t)) continue;
    const p = b.parts.find((x) => x.trackId === t.id);
    if (!p?.transpose) continue;
    const total = p.transpose;
    p.notes.forEach((n) => (n.pitch = Math.max(0, Math.min(127, n.pitch - total))));
    p.transpose = 0;
  }
  if (b.chordTranspose) {
    const total = b.chordTranspose;
    (b.chords ?? []).forEach((c) => (c.name = transposeChordName(c.name, -total)));
    b.chordTranspose = 0;
  }
}
/** The total shown in the TRANSPOSE LCD (null track = the chord lane's total, as Windows shows for Transpose All). */
export function transposeTotal(song: Song, bi: number, trackId: string | null): number {
  const b = song.blocks[bi]!;
  return trackId ? (b.parts.find((p) => p.trackId === trackId)?.transpose ?? 0) : (b.chordTranspose ?? 0);
}

/** Copied notes (Ctrl+C), starts relative to the copied stretch. */
export interface NoteClip {
  lengthBeats: number;
  notes: Note[];
}
export function copyNotes(notes: Note[], from: number, to: number): NoteClip {
  return {
    lengthBeats: Math.max(0, to - from),
    notes: notes.map((n) => {
      const c: Note = { pitch: n.pitch, start: n.start - from, length: n.length, vel: n.vel };
      return c;
    }),
  };
}
/** Pastes at a beat (the Pattern grows in whole bars, up to 16; Force to Key applies). Returns new note indices and the next paste beat. */
export function pasteNotes(song: Song, bi: number, trackId: string, clip: NoteClip, at: number): { made: number[]; next: number } {
  const b = song.blocks[bi]!;
  const made: number[] = [];
  const next = at + clip.lengthBeats;
  if (!clip.notes.length) return { made, next };
  growTo(b, at + clip.lengthBeats);
  const part = partFor(b, trackId);
  const track = song.tracks.find((t) => t.id === trackId);
  for (const n of clip.notes) {
    const start = n.start + at;
    if (start >= MAX_BEATS - EPS) continue;
    const pitch = track && !isDrumTrack(track) ? forcePitch(song, b, n.pitch, start) : n.pitch;
    part.notes.push({ ...n, start, pitch, ...(pitch !== n.pitch ? { forcedFrom: n.pitch } : {}) });
    made.push(part.notes.length - 1);
  }
  return { made, next };
}
/** Ctrl+D: copies of the notes right after them (the span rounded up to the grid). Returns the copies' indices. */
export function duplicateNotes(song: Song, bi: number, trackId: string, idx: number[], grid: number): number[] {
  const b = song.blocks[bi]!;
  const part = partFor(b, trackId);
  const picked = idx.map((i) => part.notes[i]).filter((n): n is Note => !!n);
  if (!picked.length) return [];
  const lo = Math.min(...picked.map((n) => n.start)),
    hi = Math.max(...picked.map((n) => n.start + n.length));
  let span = hi - lo;
  if (grid > 0) span = Math.ceil(span / grid - EPS) * grid;
  const made: number[] = [];
  for (const n of picked) {
    if (n.start + span >= blockBeatsOf(b) - EPS) continue;
    part.notes.push({ pitch: n.pitch, start: n.start + span, length: n.length, vel: n.vel });
    made.push(part.notes.length - 1);
  }
  return made;
}

/**
 * Changing Force to Key MOVES the notes (Windows, John 2026-11-10): every note on a pitched track in every Pattern
 * goes to the nearest allowed note; a moved note remembers its first pitch. Returns how many moved.
 */
export function applyForceToKey(song: Song): number {
  let moved = 0;
  for (const b of song.blocks)
    for (const p of b.parts) {
      const t = song.tracks.find((x) => x.id === p.trackId);
      if (!t || isDrumTrack(t)) continue;
      for (const n of p.notes) {
        const to = forcePitch(song, b, n.pitch, n.start);
        if (to === n.pitch) continue;
        if (n.forcedFrom === undefined) n.forcedFrom = n.pitch;
        n.pitch = to;
        moved++;
      }
    }
  return moved;
}
