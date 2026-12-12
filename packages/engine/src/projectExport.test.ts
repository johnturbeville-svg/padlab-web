import { describe, expect, it } from 'vitest';
import { newSong, readDawProject, readMidi, readReaper, type Song } from '@padlab/model';
import { exportSong, writeDawProject, writeMidi, writeReaper } from './projectExport';

/** The starter song with a kick on beats 1 and 3, a piano C–E, and the 2-bar Pattern placed for 3 bars from bar 2. */
function demo(): Song {
  const s = newSong();
  s.transport.bpm = 100;
  const b = s.blocks[0]!;
  b.parts.push({
    trackId: 't1',
    steps: [0, 8].map((i) => ({ i, vel: 110, chance: 100, ratchet: 1, nudgeMs: 0 })),
    notes: [],
  });
  b.parts.push({
    trackId: 't9',
    steps: [],
    notes: [
      { pitch: 60, start: 0, length: 1, vel: 90 },
      { pitch: 64, start: 4, length: 2, vel: 80 },
    ],
  });
  s.arrange.clips.push({ laneId: 'L1', blockId: b.id, startBar: 1, lengthBars: 3, offsetSteps: 0 });
  s.arrange.sections.push({ name: 'Verse', startBar: 1, lengthBars: 3, color: '#3AA0FF' });
  return s;
}

describe('EXPORT: MIDI, REAPER, DAWproject', () => {
  it('SONG clips repeat their Pattern and are cut at the clip end; drums on channel 10', () => {
    const x = exportSong(demo(), 0);
    const kick = x.tracks.find((t) => t.t.id === 't1')!;
    expect(kick.channel).toBe(9);
    expect(kick.notes.map((n) => n.tick / 960)).toEqual([4, 6, 12, 14]); // bars 2 and 4, beats 1 and 3
    const piano = x.tracks.find((t) => t.t.id === 't9')!;
    expect(piano.program).toBe(0);
    // the 3-bar clip ends inside the second pass: its E (beat 16) is past the end
    expect(piano.notes.map((n) => [n.pitch, n.tick / 960, n.dur / 960])).toEqual([
      [60, 4, 1],
      [64, 8, 2],
      [60, 12, 1],
    ]);
    expect(x.endTick).toBe(16 * 960);
    expect(x.markers).toEqual([{ tick: 4 * 960, name: 'Verse', color: '#3AA0FF' }]);
  });
  it('the MIDI file reads back with the same notes, tempo and marker', () => {
    const a = readMidi(writeMidi(demo(), 0), 'Back');
    expect(a.bpm).toBe(100);
    expect(a.markers).toEqual([{ beat: 4, name: 'Verse' }]);
    const drums = a.parts.find((p) => p.drums)!;
    expect(drums.notes.map((n) => [n.pitch, n.start])).toEqual([
      [36, 4],
      [36, 6],
      [36, 12],
      [36, 14],
    ]);
    const piano = a.parts.find((p) => p.name === 'Acoustic Grand Piano')!;
    expect(piano.notes.map((n) => [n.pitch, n.start, n.length])).toEqual([
      [60, 4, 1],
      [64, 8, 2],
      [60, 12, 1],
    ]);
  });
  it('REAPER and DAWproject read back through PADLAB’s own importers', () => {
    for (const a of [
      readReaper(new TextEncoder().encode(writeReaper(demo(), 0)), 'R'),
      readDawProject(writeDawProject(demo(), 0), 'D'),
    ]) {
      expect(a.bpm).toBe(100);
      expect(a.markers).toEqual([{ beat: 4, name: 'Verse' }]);
      const piano = a.parts.find((p) => p.name === 'Acoustic Grand Piano')!;
      expect(piano.notes.map((n) => [n.pitch, +n.start.toFixed(3), +n.length.toFixed(3)])).toEqual([
        [60, 4, 1],
        [64, 8, 2],
        [60, 12, 1],
      ]);
    }
  });
});
