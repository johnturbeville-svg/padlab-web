import { describe, expect, it } from 'vitest';
import { newSong, parseChord, splitChords, noteName, forcePitch, isDrumTrack } from '../src';

const names = (ps: number[]) => ps.map((p) => noteName(p).replace(/\d+$/, '')).join(' ');

describe('chord typing (native M06 acceptance)', () => {
  it('F-Dm-Am7-Asus4- places F A C / D F A / A C E G / A D E', () => {
    const chords = splitChords('F-Dm-Am7-Asus4-').map((t) => parseChord(t)!);
    expect(chords.map((c) => names(c.pitches))).toEqual(['F A C', 'D F A', 'A C E G', 'A D E']);
  });
  it('accepts space, comma and bar separators and slash chords', () => {
    expect(splitChords('C, G | Am F')).toEqual(['C', 'G', 'Am', 'F']);
    expect(splitChords('C-Hx-G')).toEqual(['C', 'Hx', 'G']);
    expect(names(parseChord('C/E')!.pitches)).toBe('E C E G');
  });
  it('flags unknown chords', () => {
    expect(parseChord('Hm7')).toBeNull();
    expect(parseChord('Cfoo')).toBeNull();
  });
});

describe('Force to Key (native M06 acceptance)', () => {
  const song = newSong();
  song.forceToKey.scale = 'minor'; // song key A minor
  const block = song.blocks[0]!;
  it('moves C# to C in A minor (nearest, ties go down)', () => {
    expect(forcePitch(song, block, 61, 0)).toBe(60);
  });
  it('never forces drum tracks', () => {
    const kick = song.tracks[0]!;
    expect(isDrumTrack(kick)).toBe(true); // applyForceToKey skips drum tracks (pianoGridWin.test.ts)
  });
  it('chromatic leaves every note alone', () => {
    const s = newSong();
    expect(forcePitch(s, s.blocks[0]!, 61, 0)).toBe(61);
  });
});

describe('new song', () => {
  it('has the 12 default tracks in blueprint order', () => {
    expect(newSong().tracks.map((t) => t.name)).toEqual([
      'Bass Drum',
      'Snare',
      'Hats',
      'Cymbals',
      'GM Percussion',
      'CONGA LINE',
      'HALO SUBS',
      'Bass Guitar',
      'Bass Synth',
      'Piano',
      'Pad',
      'Strings',
    ]);
  });
});
