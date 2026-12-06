import { describe, expect, it } from 'vitest';
import {
  newSong,
  noteName,
  placeChords,
  quantizeTime,
  snapBeats,
  SNAP_VALUES,
  transposeBlock,
  transposeChordName,
  forceTrackPitch,
} from '../src';

describe('snap and quantize (native M06 acceptance)', () => {
  const expected: Record<string, number> = {
    Off: 0,
    Bar: 4,
    Beat: 1,
    '1/4': 1,
    '1/8': 0.5,
    '1/16': 0.25,
    '1/4 T': 2 / 3,
    '1/8 T': 1 / 3,
    '1/16 T': 1 / 6,
  };
  for (const s of SNAP_VALUES) {
    it(`${s} quantizes to its grid`, () => {
      const g = snapBeats(s);
      expect(g).toBeCloseTo(expected[s]!, 9);
      const t = 1.37;
      const q = quantizeTime(t, g);
      if (!g) {
        expect(q).toBe(t);
        return;
      }
      expect(Math.abs(q / g - Math.round(q / g))).toBeLessThan(1e-9); // lands on a grid line
      expect(Math.abs(q - t)).toBeLessThanOrEqual(g / 2 + 1e-9); // the nearest one
    });
  }
  it('Beat follows the time signature', () => {
    expect(snapBeats('Beat', [6, 8])).toBe(0.5);
    expect(snapBeats('Bar', [3, 4])).toBe(3);
  });
  it('strength moves part of the way', () => {
    expect(quantizeTime(1.1, 1, 0.5)).toBeCloseTo(1.05, 9);
  });
});

describe('PLACE chords', () => {
  it('F-Dm-Am7-Asus4- writes F A C / D F A / A C E G / A D E and the chord lane', () => {
    const s = newSong();
    const r = placeChords(s, 0, 't10', 'F-Dm-Am7-Asus4-', 4, 0, 100);
    expect(r.placed).toEqual(['F', 'Dm', 'Am7', 'Asus4']);
    expect(r.extendedTo).toBe(64);
    const notes = s.blocks[0]!.parts.find((p) => p.trackId === 't10')!.notes;
    const at = (beat: number) =>
      notes
        .filter((n) => n.start === beat)
        .map((n) => noteName(n.pitch).replace(/\d+$/, ''))
        .join(' ');
    expect([at(0), at(4), at(8), at(12)]).toEqual(['F A C', 'D F A', 'A C E G', 'A D E']);
    expect(s.blocks[0]!.chords!.map((c) => c.name)).toEqual(['F', 'Dm', 'Am7', 'Asus4']);
  });
  it('reports unknown chords and replaces what was under the new ones', () => {
    const s = newSong();
    placeChords(s, 0, 't10', 'C G', 2, 0, 100);
    const r = placeChords(s, 0, 't10', 'Am Hx', 2, 0, 90);
    expect(r.unknown).toEqual(['Hx']);
    expect(s.blocks[0]!.chords!.map((c) => c.name)).toEqual(['Am', 'G']);
  });
});

describe('transpose', () => {
  it('Transpose All moves pitched tracks and chord names, never drums', () => {
    const s = newSong();
    placeChords(s, 0, 't10', 'Am', 4, 0, 100);
    s.blocks[0]!.parts.push({
      trackId: 't1',
      steps: [],
      notes: [{ pitch: 36, start: 0, length: 0.25, vel: 100 }],
    });
    transposeBlock(s, s.blocks[0]!, 2, 'allPitched');
    expect(s.blocks[0]!.chords![0]!.name).toBe('Bm');
    expect(s.blocks[0]!.parts.find((p) => p.trackId === 't1')!.notes[0]!.pitch).toBe(36);
  });
  it('chord names keep their type and slash bass', () => {
    expect(transposeChordName('Am7/C', 3)).toBe('Cm7/D#');
    expect(transposeChordName('Hello', 3)).toBe('Hello');
  });
  it('Force to Key never moves drum tracks', () => {
    const s = newSong();
    s.forceToKey.scale = 'minor';
    expect(forceTrackPitch(s, s.blocks[0]!, s.tracks[0]!, 61, 0)).toBe(61);
    expect(forceTrackPitch(s, s.blocks[0]!, s.tracks[9]!, 61, 0)).toBe(60);
  });
});
