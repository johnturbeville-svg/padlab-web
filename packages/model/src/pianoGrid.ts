/**
 * PIANO GRID editing logic (W06): snap values, quantize, chord placement, transpose.
 * Pure functions over the song model so they are unit-tested and reused by the UI.
 */
import type { Block, Song } from './types';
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
