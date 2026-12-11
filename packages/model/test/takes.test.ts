import { describe, expect, it } from 'vitest';
import {
  addTakes,
  compRange,
  deleteTake,
  ensureRow,
  rowName,
  splitPasses,
  takeAt,
  timelineBars,
} from '../src/arrange';
import { newSong } from '../src/song';

const audioLane = () => {
  const s = newSong();
  s.arrange.lanes.push({ id: 'A1', name: 'Vox REC', type: 'audio' });
  return s;
};

describe('SONG rows', () => {
  it('names empty or old "Lane n" rows ROW n and keeps typed names', () => {
    expect(rowName('', 0)).toBe('ROW 1');
    expect(rowName('Lane 3', 2)).toBe('ROW 3');
    expect(rowName('Drums', 0)).toBe('Drums');
  });
  it('creates spare rows up to the one used', () => {
    const s = newSong();
    const before = s.arrange.lanes.filter((l) => l.type === 'block').length;
    const id = ensureRow(s, 5);
    const rows = s.arrange.lanes.filter((l) => l.type === 'block');
    expect(rows.length).toBe(Math.max(before, 6));
    expect(rows[5]!.id).toBe(id);
    expect(ensureRow(s, 5)).toBe(id);
  });
  it('timeline is 256 bars and always past the last clip', () => {
    const s = newSong();
    expect(timelineBars(s)).toBe(256);
    s.arrange.clips.push({ laneId: 'x', startBar: 300, lengthBars: 4 });
    expect(timelineBars(s)).toBe(312);
  });
});

describe('takes and comping', () => {
  it('a new take plays over its range; a later take on top', () => {
    const s = audioLane();
    addTakes(s, 'A1', [{ audio: 'audio/t1.wav', startBar: 0, lengthBars: 4, pass: 1 }]);
    addTakes(s, 'A1', [{ audio: 'audio/t2.wav', startBar: 2, lengthBars: 4, pass: 2 }]);
    const lane = s.arrange.lanes.find((l) => l.id === 'A1')!;
    expect(lane.takes!.map((t) => t.name)).toEqual(['Take 1', 'Take 2']);
    expect(lane.compSegs).toEqual([
      { startBar: 0, endBar: 2, takeId: 'T1' },
      { startBar: 2, endBar: 6, takeId: 'T2' },
    ]);
    const clips = s.arrange.clips.filter((c) => c.laneId === 'A1');
    expect(clips).toHaveLength(2);
    // take 1's clip has a tiny fade out where take 2 starts; take 2 starts at its own beginning
    expect(clips[0]!.fadeOut).toBeGreaterThan(0);
    expect(clips[1]!.trimStart).toBe(0);
  });
  it('swipe to comp splits, merges neighbours and trims into the file', () => {
    const s = audioLane();
    addTakes(s, 'A1', [
      { audio: 'a.wav', startBar: 0, lengthBars: 8, pass: 1 },
      { audio: 'b.wav', startBar: 0, lengthBars: 8, pass: 2 },
    ]);
    compRange(s, 'A1', 'T1', 5, 3); // reversed swipe works too
    const lane = s.arrange.lanes.find((l) => l.id === 'A1')!;
    expect(lane.compSegs!.map((g) => [g.startBar, g.endBar, g.takeId])).toEqual([
      [0, 3, 'T2'],
      [3, 5, 'T1'],
      [5, 8, 'T2'],
    ]);
    expect(takeAt(lane, 4)).toBe('T1');
    const spb = (60 / s.transport.bpm) * 4;
    expect(s.arrange.clips.find((c) => c.takeId === 'T1')!.trimStart).toBeCloseTo(3 * spb);
    compRange(s, 'A1', 'T2', 3, 5);
    expect(lane.compSegs).toEqual([{ startBar: 0, endBar: 8, takeId: 'T2' }]);
  });
  it('deleting a take leaves a gap, and a comp never goes past a take', () => {
    const s = audioLane();
    addTakes(s, 'A1', [{ audio: 'a.wav', startBar: 0, lengthBars: 2, pass: 1 }]);
    compRange(s, 'A1', 'T1', 0, 10);
    const lane = s.arrange.lanes.find((l) => l.id === 'A1')!;
    expect(lane.compSegs).toEqual([{ startBar: 0, endBar: 2, takeId: 'T1' }]);
    deleteTake(s, 'A1', 'T1');
    expect(lane.takes).toEqual([]);
    expect(s.arrange.clips.filter((c) => c.laneId === 'A1')).toEqual([]);
  });
  it('splits a loop recording into passes where the song position jumps back', () => {
    expect(splitPasses([0, 128, 256, 0, 128, 256, 0])).toEqual([
      { from: 0, to: 3, tick: 0 },
      { from: 3, to: 6, tick: 0 },
      { from: 6, to: 7, tick: 0 },
    ]);
  });
});
