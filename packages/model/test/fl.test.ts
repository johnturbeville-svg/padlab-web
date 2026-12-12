import { describe, expect, it } from 'vitest';
import {
  clearRow,
  fillEach,
  makeUnique,
  newSong,
  randomizeVelocity,
  sliceNoteTrim,
  splitByTrack,
  type Note,
} from '../src';

// FL Studio habits John chose for PADLAB (docs/PARITY_PLAN.md, "FL Studio adoptions").
describe('FL Studio adoptions', () => {
  it('FILL EACH 4 STEPS replaces the row; CLEAR ROW empties it', () => {
    const s = newSong();
    s.blocks[0]!.lengthSteps = 32;
    fillEach(s, 0, 't1', 4, 100);
    expect(s.blocks[0]!.parts[0]!.steps.map((x) => x.i)).toEqual([0, 4, 8, 12, 16, 20, 24, 28]);
    fillEach(s, 0, 't1', 8, 90);
    expect(s.blocks[0]!.parts[0]!.steps.map((x) => [x.i, x.vel])).toEqual([
      [0, 90],
      [8, 90],
      [16, 90],
      [24, 90],
    ]);
    clearRow(s, 0, 't1');
    expect(s.blocks[0]!.parts[0]!.steps).toEqual([]);
  });

  it('right-button SLICE keeps the longer piece', () => {
    const notes: Note[] = [{ pitch: 60, start: 0, length: 4, vel: 100 }];
    expect(sliceNoteTrim(notes, 0, 1)).toBe(true);
    expect(notes).toEqual([{ pitch: 60, start: 1, length: 3, vel: 100 }]);
    expect(sliceNoteTrim(notes, 0, 3.5)).toBe(true);
    expect(notes).toEqual([{ pitch: 60, start: 1, length: 2.5, vel: 100 }]);
  });

  it('RANDOMIZE VELOCITY moves only the chosen notes, within the amount, repeatably', () => {
    const make = () =>
      Array.from({ length: 8 }, (_, i): Note => ({ pitch: 60, start: i, length: 1, vel: 100 }));
    const a = make(),
      b = make();
    randomizeVelocity(a, [0, 1, 2, 3, 4, 5], 12, 7);
    randomizeVelocity(b, [0, 1, 2, 3, 4, 5], 12, 7);
    expect(a).toEqual(b);
    expect(a.slice(0, 6).every((n) => n.vel >= 88 && n.vel <= 112)).toBe(true);
    expect(new Set(a.slice(0, 6).map((n) => n.vel)).size).toBeGreaterThan(1);
    expect(a[7]!.vel).toBe(100);
  });

  it('MAKE UNIQUE gives the chosen clips their own copy of the Pattern', () => {
    const s = newSong();
    s.arrange.clips.push(
      { laneId: 'L1', blockId: 'b1', startBar: 0, lengthBars: 1 },
      { laneId: 'L1', blockId: 'b1', startBar: 1, lengthBars: 1 },
    );
    const id = makeUnique(s, [1])!;
    expect(s.blocks.map((b) => b.name)).toEqual(['Pattern 1', 'Pattern 1 b']);
    expect(s.arrange.clips.map((c) => c.blockId)).toEqual(['b1', id]);
    makeUnique(s, [0]);
    expect(s.blocks.map((b) => b.name)).toEqual(['Pattern 1', 'Pattern 1 c', 'Pattern 1 b']);
  });

  it('SPLIT BY TRACK puts each track on its own row at the same spot', () => {
    const s = newSong();
    const b = s.blocks[0]!;
    b.parts.push(
      { trackId: 't1', steps: [{ i: 0, vel: 100, chance: 100, ratchet: 1, nudgeMs: 0 }], notes: [] },
      { trackId: 't2', steps: [{ i: 4, vel: 100, chance: 100, ratchet: 1, nudgeMs: 0 }], notes: [] },
      { trackId: 't10', steps: [], notes: [{ pitch: 60, start: 0, length: 1, vel: 100 }] },
      { trackId: 't3', steps: [], notes: [] }, // empty: no row for it
    );
    s.arrange.lanes.push({ id: 'L2', name: '', type: 'block' });
    s.arrange.clips.push(
      { laneId: 'L1', blockId: 'b1', startBar: 4, lengthBars: 1 },
      { laneId: 'L2', blockId: 'b1', startBar: 4, lengthBars: 1 }, // ROW 2 is taken there
    );
    expect(splitByTrack(s, 0)).toBe(3);
    const rows = s.arrange.lanes.filter((l) => l.type === 'block').map((l) => l.id);
    const made = s.arrange.clips.filter((c) => c.blockId !== 'b1');
    expect(made.map((c) => rows.indexOf(c.laneId))).toEqual([0, 2, 3]);
    expect(made.every((c) => c.startBar === 4)).toBe(true);
    expect(made.map((c) => s.blocks.find((x) => x.id === c.blockId)!.name)).toEqual([
      'Pattern 1 · Bass Drum',
      'Pattern 1 · Snare',
      'Pattern 1 · Plucked Strings',
    ]);
    expect(s.blocks.find((x) => x.name === 'Pattern 1 · Snare')!.parts.map((p) => p.trackId)).toEqual(['t2']);
  });
});
