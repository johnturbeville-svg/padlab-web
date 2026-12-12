import { describe, expect, it } from 'vitest';
import { newSong, parseChord, splitChords, noteName, forcePitch, isDrumTrack, regroup } from '../src';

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
  it('has the Windows starter: 16 tracks in John’s order and family colours, a 2-bar Pattern', () => {
    const s = newSong();
    expect(s.blocks[0]!.lengthSteps).toBe(32);
    expect(s.tracks.map((t) => t.name)).toEqual([
      'Bass Drum',
      'Snare',
      'Closed Hat',
      'Open Hat',
      'Crash',
      'Sub / 808',
      'Bass Guitar',
      'Bass Synth',
      'Acoustic Grand Piano',
      'Plucked Strings',
      'Sustained Strings',
      'Horns Sustained',
      'Horns Short',
      'Bells',
      'Pad',
      'Riser',
    ]);
    const copy = structuredClone(s);
    expect(regroup(copy)).toBe(false); // already in family order and colours
  });
});
