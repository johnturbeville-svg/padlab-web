import type { Song, Block, Track } from './types';
import { CHORD_TYPES, parseChord } from './chords';

export const SCALES: Record<Exclude<Song['forceToKey']['scale'], 'chordTones'>, number[]> = {
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  pentMajor: [0, 2, 4, 7, 9],
  pentMinor: [0, 3, 5, 7, 10],
};

/** Pitch classes allowed at a beat in a Block, from Force to Key (song key when useSongKey). */
export function allowedPitchClasses(song: Song, block: Block, beat: number): Set<number> {
  const f = song.forceToKey;
  const root = f.useSongKey ? song.notebook.key.root : f.root;
  if (f.scale === 'chordTones') {
    const mark = (block.chords ?? []).find((c) => beat >= c.start && beat < c.start + c.length);
    const chord = mark ? parseChord(mark.name) : null;
    if (!chord) {
      const sc = SCALES[song.notebook.key.scale === 'major' ? 'major' : 'minor'];
      return new Set(sc.map((i) => (i + song.notebook.key.root) % 12));
    }
    const set = new Set(CHORD_TYPES[chord.type]!.map((i) => (chord.root + i) % 12));
    if (f.allow2) set.add((chord.root + 2) % 12);
    if (f.allow6) set.add((chord.root + 9) % 12);
    if (f.allow7) set.add((chord.root + (chord.type.includes('maj') ? 11 : 10)) % 12);
    return set;
  }
  return new Set(SCALES[f.scale].map((i) => (i + root) % 12));
}

/** Snap to the nearest allowed note; ties go down. */
export function forcePitch(song: Song, block: Block, pitch: number, beat: number): number {
  const set = allowedPitchClasses(song, block, beat);
  if (set.size >= 12) return pitch;
  const pc = (n: number) => ((n % 12) + 12) % 12;
  for (let d = 0; d < 12; d++) {
    if (set.has(pc(pitch - d))) return pitch - d;
    if (set.has(pc(pitch + d))) return pitch + d;
  }
  return pitch;
}

/** Drums are never forced (native M06). */
export function forceTrackPitch(song: Song, block: Block, track: Track, pitch: number, beat: number): number {
  return track.pitched ? forcePitch(song, block, pitch, beat) : pitch;
}
