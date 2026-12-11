import { describe, expect, it } from 'vitest';
import {
  clearRange,
  copyBlock,
  moveSection,
  newSong,
  placeBlock,
  trimClipStart,
  autoFaderDb,
  automationNow,
  revoiceBlock,
  sliceClip,
  songLength,
} from '../src';

const song = () => {
  const s = newSong();
  s.blocks[0]!.lengthSteps = 32; // 2 bars
  s.blocks[0]!.parts.push({
    trackId: 't10',
    steps: [],
    notes: [{ pitch: 60, start: 0, length: 1, vel: 100 }],
  });
  s.blocks.push({
    id: 'b2',
    name: 'Chorus',
    color: '#fff',
    lengthSteps: 16,
    stepsPerBeat: 4,
    parts: [],
    chords: [],
    voicing: {},
  });
  return s;
};

describe('ARRANGE (native M07)', () => {
  it('places a Pattern for its length, only on an empty spot (Windows)', () => {
    const s = song();
    expect(placeBlock(s, 'L1', 'b1', 0)).toBe(0);
    expect(s.arrange.clips[0]).toMatchObject({ startBar: 0, lengthBars: 2 });
    expect(placeBlock(s, 'L1', 'b2', 1)).toBe(-1); // bar 2 is still b1's
    expect(placeBlock(s, 'L1', 'b2', 2)).toBe(1);
    expect(s.arrange.clips.map((c) => [c.blockId, c.startBar, c.lengthBars])).toEqual([
      ['b1', 0, 2],
      ['b2', 2, 1],
    ]);
  });

  it('trims an audio clip from the left, never before the file start', () => {
    const s = song();
    s.arrange.clips.push({ laneId: 'A1', audio: 'a.wav', startBar: 4, lengthBars: 4, trimStart: 0 });
    const c = s.arrange.clips[0]!;
    trimClipStart(s, c, 5);
    expect(c).toMatchObject({ startBar: 5, lengthBars: 3 });
    expect(c.trimStart).toBeCloseTo((60 / s.transport.bpm) * 4);
    trimClipStart(s, c, 0); // can only go back to where the file starts
    expect(c).toMatchObject({ startBar: 4, lengthBars: 4, trimStart: 0 });
  });

  it('automation uses the Windows fader law and starts where the MIXER is', () => {
    expect(autoFaderDb(0.8)).toBe(0);
    expect(autoFaderDb(1)).toBeCloseTo(6);
    expect(autoFaderDb(0)).toBe(-60);
    const s = song();
    const t = s.tracks[0]!;
    t.fader = -15;
    expect(autoFaderDb(automationNow(s, `${t.id}.fader`))).toBeCloseTo(-15);
    t.pan = 0.5;
    expect(automationNow(s, `${t.id}.pan`)).toBe(0.75);
  });

  it('slices a clip and keeps what plays in place', () => {
    const s = song();
    s.arrange.clips.push({ laneId: 'L1', blockId: 'b1', startBar: 0, lengthBars: 4 });
    expect(sliceClip(s, 0, 1)).toBe(true);
    expect(s.arrange.clips[1]).toMatchObject({ startBar: 1, lengthBars: 3, offsetSteps: 16 });
  });

  it('clearRange trims audio clips and moves their trim point', () => {
    const s = song();
    s.arrange.clips.push({ laneId: 'A1', audio: 'audio/x.wav', startBar: 0, lengthBars: 4 });
    clearRange(s, 'A1', 0, 1);
    expect(s.arrange.clips[0]).toMatchObject({ startBar: 1, lengthBars: 3, trimStart: 2 }); // 1 bar at 120 BPM = 2 s
  });

  it('moving a section moves every clip and automation point inside it', () => {
    const s = song();
    s.arrange.sections.push({ name: 'Verse', startBar: 0, lengthBars: 4, color: '#3AA0FF' });
    s.arrange.clips.push(
      { laneId: 'L1', blockId: 'b1', startBar: 0, lengthBars: 2 },
      { laneId: 'L2', blockId: 'b2', startBar: 3, lengthBars: 1 },
      { laneId: 'A1', audio: 'audio/x.wav', startBar: 1, lengthBars: 2 },
      { laneId: 'L1', blockId: 'b2', startBar: 6, lengthBars: 1 },
    );
    s.arrange.automation.push({
      target: 't10.fader',
      points: [
        [0, 0.2],
        [8, 0.9],
        [30, 0.5],
      ],
    });
    moveSection(s, 0, 8);
    expect(s.arrange.clips.map((c) => c.startBar).sort((a, b) => a - b)).toEqual([6, 8, 9, 11]);
    expect(s.arrange.automation[0]!.points).toEqual([
      [30, 0.5],
      [32, 0.2],
      [40, 0.9],
    ]);
    expect(s.arrange.sections[0]!.startBar).toBe(8);
    expect(songLength(s)).toBe(12);
  });

  it('copying a section duplicates its clips', () => {
    const s = song();
    s.arrange.sections.push({ name: 'Chorus', startBar: 0, lengthBars: 2, color: '#fff' });
    s.arrange.clips.push({ laneId: 'L1', blockId: 'b1', startBar: 0, lengthBars: 2 });
    moveSection(s, 0, 2, true);
    expect(s.arrange.clips.map((c) => c.startBar)).toEqual([0, 2]);
    expect(s.arrange.sections.length).toBe(2);
  });

  it('Re-voice creates a Block with identical notes and different sounds', () => {
    const s = song();
    const id = revoiceBlock(s, 'b1', { t10: 'gm:5' })!;
    const a = s.blocks.find((b) => b.id === 'b1')!,
      b = s.blocks.find((x) => x.id === id)!;
    expect(b.parts).toEqual(a.parts);
    expect(b.voicing).toEqual({ t10: 'gm:5' });
    expect(b.name).toBe('Pattern 1 (re-voiced)');
    expect(copyBlock(s, 'b1')).not.toBe(id);
  });
});
