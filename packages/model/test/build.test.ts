import { describe, expect, it } from 'vitest';
import {
  applyEuclid,
  arpRender,
  copyPattern,
  copyRange,
  defaultArp,
  drumRole,
  euclid,
  makeFill,
  makeVariation,
  newPattern,
  newSong,
  pasteAt,
  patternBars,
  removeTrack,
  resolutionName,
  setPatternBars,
  setPatternSteps,
  setResolution,
  toggleStep,
  type Song,
  soloCopy,
} from '../src';

const steps = (s: Song, bi: number, id: string) =>
  s.blocks[bi]!.parts.find((p) => p.trackId === id)?.steps.map((x) => x.i) ?? [];

describe('BEAT GRID edits', () => {
  it('Pattern length in bars: 1..16, what lies past the end goes', () => {
    const s = newSong();
    s.blocks[0]!.lengthSteps = 32;
    toggleStep(s, 0, 't1', 0, 100);
    toggleStep(s, 0, 't1', 20, 100);
    s.blocks[0]!.parts[0]!.notes.push({ pitch: 60, start: 3.5, length: 2, vel: 100 });
    setPatternBars(s, 0, 1);
    expect(s.blocks[0]!.lengthSteps).toBe(16);
    expect(steps(s, 0, 't1')).toEqual([0]);
    expect(s.blocks[0]!.parts[0]!.notes[0]!.length).toBe(0.5);
    setPatternBars(s, 0, 40);
    expect(patternBars(s.blocks[0]!)).toBe(16);
    setPatternSteps(s, 0, 3);
    expect(s.blocks[0]!.lengthSteps).toBe(8); // half a bar is the shortest
  });

  it('step size: hits keep their time, in-between hits move to the pad before (louder wins)', () => {
    const s = newSong();
    s.blocks[0]!.lengthSteps = 16;
    s.blocks[0]!.stepsPerBeat = 4;
    for (const [i, v] of [
      [0, 100],
      [1, 50],
      [2, 90],
      [4, 100],
    ] as const) {
      toggleStep(s, 0, 't3', i, 100);
      s.blocks[0]!.parts[0]!.steps.at(-1)!.vel = v;
    }
    const moved = setResolution(s, 0, 2); // 1/16 → 1/8
    expect(moved).toBe(1);
    expect(s.blocks[0]!.lengthSteps).toBe(8);
    expect(s.blocks[0]!.parts[0]!.steps.map((x) => [x.i, x.vel])).toEqual([
      [0, 100],
      [1, 90],
      [2, 100],
    ]);
    expect(setResolution(s, 0, 6)).toBe(0); // 1/8 → 1/16T: every hit fits
    expect(s.blocks[0]!.parts[0]!.steps.map((x) => x.i)).toEqual([0, 3, 6]);
    expect(resolutionName(6)).toBe('1/16T');
    expect(setResolution(s, 0, 5)).toBe(-1);
  });

  it('new and copied Patterns', () => {
    const s = newSong();
    toggleStep(s, 0, 't1', 0, 100);
    const n = newPattern(s);
    expect(s.blocks[n]!.name).toBe(`Pattern ${s.blocks.length}`);
    const c = copyPattern(s, 0);
    expect(c).toBe(1);
    expect(s.blocks[1]!.name).toBe(`${s.blocks[0]!.name} copy`);
    expect(steps(s, 1, 't1')).toEqual([0]);
    expect(s.blocks[1]!.id).not.toBe(s.blocks[0]!.id);
  });

  it('copy a stretch and paste it at the cursor: the Pattern grows by whole bars', () => {
    const s = newSong();
    s.blocks[0]!.lengthSteps = 16;
    toggleStep(s, 0, 't1', 0, 100);
    toggleStep(s, 0, 't2', 4, 100);
    s.blocks[0]!.parts[0]!.notes.push({ pitch: 60, start: 0.5, length: 1, vel: 90 });
    const clip = copyRange(s, 0, 0, 16);
    const end = pasteAt(s, 0, 16, clip);
    expect(end).toBe(32);
    expect(s.blocks[0]!.lengthSteps).toBe(32);
    expect(steps(s, 0, 't1')).toEqual([0, 16]);
    expect(steps(s, 0, 't2')).toEqual([4, 20]);
    expect(s.blocks[0]!.parts[0]!.notes.map((n) => n.start)).toEqual([0.5, 4.5]);
    // a row selection pastes only its rows
    const rows = copyRange(s, 0, 0, 16, ['t2']);
    pasteAt(s, 0, 0, { ...rows, steps: [] });
    expect(steps(s, 0, 't2')).toEqual([20]);
    expect(steps(s, 0, 't1')).toEqual([0, 16]);
  });

  it('removes a track with its parts, never the last one', () => {
    const s = newSong();
    toggleStep(s, 0, 't1', 0, 100);
    expect(removeTrack(s, 't1')).toBeNull();
    expect(s.tracks.some((t) => t.id === 't1')).toBe(false);
    expect(s.blocks[0]!.parts.some((p) => p.trackId === 't1')).toBe(false);
    s.tracks = s.tracks.slice(0, 1);
    expect(removeTrack(s, s.tracks[0]!.id)).toMatch(/at least one/);
  });
});

describe('BEAT TOOLS', () => {
  it('Euclid spreads hits evenly and rotates', () => {
    expect(euclid(4, 16, 0).flatMap((x, i) => (x ? [i] : []))).toEqual([0, 4, 8, 12]);
    expect(euclid(3, 8, 0).flatMap((x, i) => (x ? [i] : []))).toEqual([0, 3, 6]);
    expect(euclid(2, 16, 4).flatMap((x, i) => (x ? [i] : []))).toEqual([4, 12]);
  });
  it('APPLY repeats the pattern along the Pattern, first hit louder', () => {
    const s = newSong();
    s.blocks[0]!.lengthSteps = 32;
    applyEuclid(s, 0, 't1', 3, 8, 0, 100);
    const p = s.blocks[0]!.parts.find((x) => x.trackId === 't1')!;
    expect(p.steps.map((x) => x.i)).toEqual([0, 3, 6, 8, 11, 14, 16, 19, 22, 24, 27, 30]);
    expect(p.steps[0]!.vel).toBe(115);
    expect(p.steps[1]!.vel).toBe(100);
  });
  it('drum roles from kit pieces and names', () => {
    const s = newSong();
    expect(s.tracks.slice(0, 5).map(drumRole)).toEqual(['kick', 'snare', 'hat', 'openHat', 'crash']);
    expect(drumRole(s.tracks.find((t) => t.name === 'Acoustic Grand Piano')!)).toBe('none');
  });
  it('FILL makes "<name> Fill" with a snare roll in the last two beats and a crash on step 1', () => {
    const s = newSong();
    s.blocks[0]!.lengthSteps = 16;
    for (const i of [0, 4, 8, 12]) toggleStep(s, 0, 't1', i, 100);
    for (const i of [4, 12]) toggleStep(s, 0, 't2', i, 100);
    for (let i = 0; i < 16; i += 2) toggleStep(s, 0, 't3', i, 80);
    const nb = makeFill(s, 0);
    expect(s.blocks[nb]!.name).toBe(`${s.blocks[0]!.name} Fill`);
    expect(steps(s, nb, 't2')).toEqual([4, 8, 9, 10, 11, 12, 13, 14, 15]);
    expect(steps(s, nb, 't1')).toEqual([0, 4, 8]);
    expect(steps(s, nb, 't3')).toEqual([0, 2, 4, 6]);
    expect(steps(s, nb, 't5')).toEqual([0]); // the crash
    expect(steps(s, 0, 't2')).toEqual([4, 12]); // the original is untouched
  });
  it('VARIATION changes the drums, the same way for the same seed', () => {
    const base = newSong();
    base.blocks[0]!.lengthSteps = 32;
    for (const i of [0, 6, 16, 22]) toggleStep(base, 0, 't1', i, 100);
    for (const i of [4, 12, 20, 28]) toggleStep(base, 0, 't2', i, 100);
    for (let i = 0; i < 32; i += 2) toggleStep(base, 0, 't3', i, 80);
    const a = structuredClone(base),
      b = structuredClone(base);
    const na = makeVariation(a, 0, 3),
      nb = makeVariation(b, 0, 3);
    expect(a.blocks[na]!.name).toMatch(/ Var$/);
    expect(JSON.stringify(a.blocks[na]!.parts)).toBe(JSON.stringify(b.blocks[nb]!.parts));
    expect(JSON.stringify(a.blocks[na]!.parts)).not.toBe(JSON.stringify(base.blocks[0]!.parts));
  });
});

describe('ARP (same rules as Windows)', () => {
  const chord = [60, 64, 67].map((pitch, order) => ({ start: 0, length: 1920, pitch, vel: 100, order }));
  it('UP 1/16 over a held C major chord, restarting on a new chord', () => {
    const out = arpRender(chord, { ...defaultArp(), on: true }, 960, 1);
    expect(out.map((o) => o.pitch)).toEqual([60, 64, 67, 60]);
    expect(out.map((o) => o.tick)).toEqual([0, 240, 480, 720]);
    expect(out[0]!.length).toBe(192); // gate 80 %
  });
  it('DOWN, UP-DOWN over two octaves, CHORD and LATCH', () => {
    expect(arpRender(chord, { ...defaultArp(), mode: 1 }, 960, 1).map((o) => o.pitch)).toEqual([
      67, 64, 60, 67,
    ]);
    expect(
      arpRender(chord, { ...defaultArp(), mode: 2, octaves: 2 }, 240 * 8, 1).map((o) => o.pitch),
    ).toEqual([60, 64, 67, 72, 76, 79, 76, 72]);
    expect(arpRender(chord, { ...defaultArp(), mode: 6, rate: 0 }, 1920, 1).length).toBe(6);
    const short = chord.map((h) => ({ ...h, length: 240 }));
    expect(arpRender(short, { ...defaultArp() }, 960, 1).length).toBe(1);
    expect(arpRender(short, { ...defaultArp(), latch: true }, 960, 1).length).toBe(4);
  });
});

describe('FREEZE / BOUNCE IN PLACE render copy', () => {
  it('only the track sounds, at the master level, without master automation', () => {
    const s = newSong();
    s.arrange.automation.push(
      { target: 'master.fader', points: [[0, 0]] },
      { target: 't10.fader', points: [[0, 0.2]] },
      { target: 't11.pan', points: [[0, 0]] },
    );
    const c = soloCopy(s, 't10', 'freeze');
    expect(c.tracks.filter((t) => !t.mute).map((t) => t.id)).toEqual(['t10']);
    expect(c.arrange.automation.map((a) => a.target)).toEqual(['t11.pan']);
    expect(soloCopy(s, 't10', 'bounceInPlace').arrange.automation.map((a) => a.target)).toEqual([
      't10.fader',
      't11.pan',
    ]);
  });
});
