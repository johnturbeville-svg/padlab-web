/**
 * NOTEBOOK (W12): the song key, tap tempo, chord progressions and the song-position stamp.
 * The NOTEBOOK key is the app-wide song key: Force to Key (useSongKey), Note mode and scale highlights read it.
 */
import { mapLyricChords } from './lyrics';
import type { Song } from './types';
import { CHORD_TYPES, NOTE_NAMES, parseChord, splitChords } from './chords';
import { SCALES } from './forceToKey';
import { transposeChordName } from './pianoGrid';

export type SongKey = Song['notebook']['key'];

export const keyName = (k: SongKey) => `${NOTE_NAMES[k.root]} ${k.scale === 'major' ? 'major' : 'minor'}`;

/** The nearest way from one root to another: −6 … +5 semitones. */
export const rootShift = (from: number, to: number) => ((((to - from) % 12) + 18) % 12) - 6;

/** Transpose every chord in a progression line, keeping the separators the person typed. */
const CHORD_TOKEN = /[A-Ga-g][#b]?[^\s,|/-]*(?:\/[A-Ga-g][#b]?)?/g;
export function transposeChordText(text: string, semis: number): string {
  return text.replace(CHORD_TOKEN, (tok) => (parseChord(tok) ? transposeChordName(tok, semis) : tok));
}

/** Name the chord a set of pitch classes makes ("C", "Am7"), or null. Plain names win over synonyms. */
export function nameChord(pcs: number[], preferRoot?: number): string | null {
  const want = [...new Set(pcs.map((p) => ((p % 12) + 12) % 12))].sort((a, b) => a - b).join();
  const types = [
    '',
    'm',
    '7',
    'm7',
    'maj7',
    'dim',
    'aug',
    'sus2',
    'sus4',
    '6',
    'm6',
    'dim7',
    'm7b5',
    'add9',
    '9',
    'maj9',
    'm9',
    '5',
    '7sus4',
  ];
  const roots =
    preferRoot === undefined
      ? [...Array(12).keys()]
      : [preferRoot, ...[...Array(12).keys()].filter((r) => r !== preferRoot)];
  for (const r of roots)
    for (const t of types) {
      const set = [...new Set(CHORD_TYPES[t]!.map((i) => (r + i) % 12))].sort((a, b) => a - b).join();
      if (set === want) return NOTE_NAMES[r] + t;
    }
  return null;
}

/** Move one chord name to a new key the same way notes move (keeps a slash bass). */
function moveChord(name: string, mapPc: (pc: number) => number): string {
  const c = parseChord(name);
  if (!c) return name;
  const slash = /\/([A-Ga-g][#b]?)$/.exec(name);
  const tones = CHORD_TYPES[c.type]!.map((i) => mapPc((c.root + i) % 12));
  const named = nameChord(tones, mapPc(c.root));
  if (!named) return name;
  return slash ? `${named}/${NOTE_NAMES[mapPc(parseChord(slash[1]!)!.root)]}` : named;
}

/**
 * Change the song key. "Change key lock only" sets the key; "Also move existing notes" moves every pitched
 * note to the new key (nearest way round), keeping each note's scale degree when the scale changes too
 * (A minor → A major turns C into C#). Relative keys (A minor ↔ C major) share their notes, so nothing moves.
 * Drums are never moved. Chord marks and NOTEBOOK progressions move with the notes.
 * Returns how many notes moved.
 */
export function changeSongKey(song: Song, key: SongKey, moveNotes: boolean): number {
  const old = song.notebook.key;
  song.notebook.key = { root: key.root, scale: key.scale };
  song.forceToKey.root = key.root;
  if (!moveNotes) return 0;
  // Relative keys (A minor ↔ C major) use the same notes: nothing needs to move.
  const pcsOf = (k: SongKey) =>
    SCALES[k.scale]
      .map((i) => (i + k.root) % 12)
      .sort((a, b) => a - b)
      .join();
  if (pcsOf(old) === pcsOf(key)) return 0;
  const shift = rootShift(old.root, key.root);
  const from = SCALES[old.scale];
  const to = SCALES[key.scale];
  const pitched = new Set(song.tracks.filter((t) => t.pitched).map((t) => t.id));
  /** Where a pitch class goes: shift by the roots, then keep its scale degree in the new scale. */
  const mapPc = (pc: number) => {
    let p = pc + shift;
    if (old.scale !== key.scale) {
      const rel = (((p - key.root) % 12) + 12) % 12;
      const deg = from.indexOf(rel);
      if (deg >= 0) p += to[deg]! - rel;
    }
    return ((p % 12) + 12) % 12;
  };
  let moved = 0;
  for (const b of song.blocks) {
    for (const p of b.parts) {
      if (!pitched.has(p.trackId)) continue;
      for (const n of p.notes) {
        let pitch = n.pitch + shift;
        if (old.scale !== key.scale) {
          const rel = (((pitch - key.root) % 12) + 12) % 12;
          const deg = from.indexOf(rel);
          if (deg >= 0) pitch += to[deg]! - rel;
        }
        pitch = Math.max(0, Math.min(127, pitch));
        if (pitch !== n.pitch) moved++;
        n.pitch = pitch;
      }
    }
    (b.chords ?? []).forEach((c) => (c.name = moveChord(c.name, mapPc)));
  }
  song.notebook.progressions.forEach((p) => {
    p.chords = p.chords.replace(CHORD_TOKEN, (tok) => moveChord(tok, mapPc));
    if (p.lyrics) p.lyrics = mapLyricChords(p.lyrics, (c) => moveChord(c, mapPc)); // chords over the words move too
  });
  return moved;
}

/** BPM from tap times (ms). Uses the last 8 taps; a gap over 2 s starts again. Null until two taps. */
export function tapTempo(times: number[]): number | null {
  if (times.length < 2) return null;
  const run = [times[times.length - 1]!];
  for (let i = times.length - 2; i >= 0 && run.length < 8; i--) {
    if (run[0]! - times[i]! > 2000) break;
    run.unshift(times[i]!);
  }
  if (run.length < 2) return null;
  const avg = (run[run.length - 1]! - run[0]!) / (run.length - 1);
  return Math.round(Math.min(300, Math.max(40, 60000 / avg)) * 10) / 10;
}

/** Chips for a progression line: each chord and whether PADLAB understands it. */
export const progressionChips = (text: string) =>
  splitChords(text).map((t) => ({ text: t, chord: parseChord(t) }));

/** "[Bar 9 · Pattern 2 · Chorus]" for the freestyle notes. `bar` counts from 0. */
export function positionStamp(song: Song, bar: number, patternName?: string): string {
  const clip = song.arrange.clips.find(
    (c) => c.blockId && bar >= c.startBar && bar < c.startBar + c.lengthBars,
  );
  const pattern = clip ? song.blocks.find((b) => b.id === clip.blockId)?.name : patternName;
  const section = song.arrange.sections.find((s) => bar >= s.startBar && bar < s.startBar + s.lengthBars);
  return `[${[`Bar ${bar + 1}`, pattern, section?.name].filter(Boolean).join(' · ')}]`;
}
