import { describe, expect, it } from 'vitest';
import {
  applyForceToKey,
  copyNotes,
  duplicateNotes,
  newSong,
  nextChordBeat,
  pasteNotes,
  placeChordsAt,
  quantizeNotes,
  resetTranspose,
  sliceNote,
  transposeNotes,
  transposeTotal,
  type Note,
} from '../src';

const piano = (s: ReturnType<typeof newSong>) => {
  let p = s.blocks[0]!.parts.find((x) => x.trackId === 't10');
  if (!p) s.blocks[0]!.parts.push((p = { trackId: 't10', steps: [], notes: [] }));
  return p;
};

describe('PIANO GRID edits (Windows rules)', () => {
  it('QUANTIZE moves starts by strength; long notes keep their end on the grid', () => {
    const ns: Note[] = [
      { pitch: 60, start: 0.1, length: 0.1, vel: 100 },
      { pitch: 62, start: 1.05, length: 0.9, vel: 100 },
    ];
    expect(quantizeNotes(ns, 0.25, 1)).toBe(2);
    expect(ns[0]).toMatchObject({ start: 0, length: 0.1 });
    expect(ns[1]!.start).toBe(1);
    expect(ns[1]!.start + ns[1]!.length).toBeCloseTo(2);
    const half: Note[] = [{ pitch: 60, start: 0.2, length: 0.1, vel: 100 }];
    quantizeNotes(half, 0.25, 0.5);
    expect(half[0]!.start).toBeCloseTo(0.225);
  });

  it('SLICE cuts inside a note only', () => {
    const ns: Note[] = [{ pitch: 60, start: 0, length: 2, vel: 90 }];
    expect(sliceNote(ns, 0, 0)).toBe(false);
    expect(sliceNote(ns, 0, 1)).toBe(true);
    expect(ns.map((n) => [n.start, n.length])).toEqual([
      [0, 1],
      [1, 1],
    ]);
  });

  it('PLACE CHORDS starts after the last bar with notes, grows the Pattern and fills the chord lane', () => {
    const s = newSong();
    piano(s).notes.push({ pitch: 60, start: 1, length: 1, vel: 100 });
    expect(nextChordBeat(s.blocks[0]!, 't10')).toBe(4);
    const r = placeChordsAt(s, 0, 't10', 'F-Dm-Xq7-Am7-', 4, 4);
    expect(r.placed).toEqual(['F', 'Dm', 'Am7']);
    expect(r.unknown).toEqual(['Xq7']);
    expect(s.blocks[0]!.lengthSteps).toBe(64); // 4 bars
    expect(s.blocks[0]!.chords!.map((c) => [c.name, c.start])).toEqual([
      ['F', 4],
      ['Dm', 8],
      ['Am7', 12],
    ]);
    expect(
      piano(s)
        .notes.filter((n) => n.start === 12)
        .map((n) => n.pitch),
    ).toEqual([57, 60, 64, 67]);
  });

  it('PLACE CHORDS follows Force to Key', () => {
    const s = newSong();
    s.forceToKey = { ...s.forceToKey, useSongKey: false, root: 0, scale: 'pentMajor' };
    placeChordsAt(s, 0, 't10', 'F', 4, 0);
    expect(piano(s).notes.map((n) => n.pitch)).toEqual([64, 69, 72]); // F A C → E A C
    expect(piano(s).notes[0]!.forcedFrom).toBe(65);
  });

  it('TRANSPOSE keeps a total so Reset goes back; drums never move; chord names follow', () => {
    const s = newSong();
    placeChordsAt(s, 0, 't10', 'C-G', 4, 0);
    s.blocks[0]!.parts.push({
      trackId: 't1',
      steps: [],
      notes: [{ pitch: 36, start: 0, length: 1, vel: 100 }],
    });
    transposeNotes(s, 0, null, 2);
    transposeNotes(s, 0, null, 12);
    expect(s.blocks[0]!.chords!.map((c) => c.name)).toEqual(['D', 'A']);
    expect(transposeTotal(s, 0, 't10')).toBe(14);
    expect(s.blocks[0]!.parts.find((p) => p.trackId === 't1')!.notes[0]!.pitch).toBe(36);
    resetTranspose(s, 0, null);
    expect(piano(s).notes[0]!.pitch).toBe(60);
    expect(s.blocks[0]!.chords!.map((c) => c.name)).toEqual(['C', 'G']);
  });

  it('copy + paste at the cursor grows the Pattern; duplicate goes right after', () => {
    const s = newSong();
    piano(s).notes.push(
      { pitch: 60, start: 0, length: 1, vel: 100 },
      { pitch: 64, start: 2, length: 1, vel: 100 },
    );
    const clip = copyNotes(piano(s).notes, 0, 4);
    const { made, next } = pasteNotes(s, 0, 't10', clip, 4);
    expect(made.length).toBe(2);
    expect(next).toBe(8);
    expect(s.blocks[0]!.lengthSteps).toBe(32);
    const dup = duplicateNotes(s, 0, 't10', [0], 0.25);
    expect(piano(s).notes[dup[0]!]!.start).toBe(1);
  });

  it('a Force to Key change moves every pitched note and remembers where it was', () => {
    const s = newSong();
    piano(s).notes.push({ pitch: 61, start: 0, length: 1, vel: 100 });
    s.blocks[0]!.parts.push({
      trackId: 't1',
      steps: [],
      notes: [{ pitch: 37, start: 0, length: 1, vel: 100 }],
    });
    s.forceToKey = { ...s.forceToKey, useSongKey: false, root: 0, scale: 'major' };
    expect(applyForceToKey(s)).toBe(1);
    expect(piano(s).notes[0]).toMatchObject({ pitch: 60, forcedFrom: 61 });
    expect(s.blocks[0]!.parts.find((p) => p.trackId === 't1')!.notes[0]!.pitch).toBe(37);
  });
});

describe('WHAT CHORD NEXT? and the Windows chord lane name', () => {
  it('suggests functional next chords in major and minor', async () => {
    const { nextChords } = await import('../src');
    expect(nextChords({ root: 0, scale: 'major' })).toEqual(['C', 'Am', 'F']);
    expect(nextChords({ root: 0, scale: 'major' }, 'C')).toEqual(['F', 'G', 'Am']);
    expect(nextChords({ root: 0, scale: 'major' }, 'Dm')).toEqual(['G7', 'Am', 'F']);
    expect(nextChords({ root: 0, scale: 'major' }, 'G7')).toEqual(['C', 'Am', 'F']);
    expect(nextChords({ root: 9, scale: 'minor' }, 'Am')).toEqual(['F', 'Dm', 'G']);
    expect(nextChords({ root: 9, scale: 'minor' }, 'Dm')).toEqual(['E7', 'Am', 'G']);
    expect(nextChords({ root: 9, scale: 'minor' }, 'E7')).toEqual(['Am', 'F', 'Dm']);
    expect(nextChords({ root: 0, scale: 'major' }, 'F#7')).toEqual(['C', 'F', 'G7']);
  });
  it('reads chordLane from Windows songs and writes it back under that name', async () => {
    const { writePadlab, readPadlab } = await import('../src');
    const s = newSong();
    s.blocks[0]!.chords = [{ name: 'Am', start: 0, length: 4 }];
    const bytes = writePadlab(s);
    const { strFromU8, unzipSync } = await import('fflate');
    const json = JSON.parse(strFromU8(unzipSync(bytes)['song.json']!));
    expect(json.blocks[0].chordLane).toEqual([{ name: 'Am', start: 0, length: 4 }]);
    expect(json.blocks[0].chords).toBeUndefined();
    expect(readPadlab(bytes).song.blocks[0]!.chords).toEqual([{ name: 'Am', start: 0, length: 4 }]);
  });
});
