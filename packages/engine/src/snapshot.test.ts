import { describe, expect, it } from 'vitest';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addBus, ensureConsole, newSong } from '@padlab/model';
import { buildSnapshot, VoiceKind, voiceKindFor } from './snapshot';

const fixtureSong = () => {
  const s = newSong();
  const b = s.blocks[0]!;
  const step = (i: number) => ({ i, vel: 100, chance: 100, ratchet: 1, nudgeMs: 0 });
  b.parts.push({ trackId: 't1', steps: [0, 4, 8, 12].map(step), notes: [] });
  b.parts.push({ trackId: 't2', steps: [4, 12].map(step), notes: [] });
  return s;
};

describe('engine snapshot', () => {
  it('has the header, tracks and sorted events the engine expects', () => {
    const buf = buildSnapshot(fixtureSong());
    const u = new Uint32Array(buf),
      f = new Float32Array(buf);
    expect(u[0]).toBe(0x4e534450);
    expect(f[2]).toBe(120);
    expect([u[4], u[5], u[6], u[7]]).toEqual([16, 1, 0, 6]); // the 16 starter tracks
    const evBase = 12 + 16 * 24 + 4;
    const ticks = Array.from({ length: 6 }, (_, i) => u[evBase + i * 8 + 1]);
    expect(ticks).toEqual([0, 960, 960, 1920, 2880, 2880]);
  });

  it('solo wins over mute when deciding what is audible', () => {
    const s = fixtureSong();
    s.tracks[1]!.solo = true;
    const u = new Uint32Array(buildSnapshot(s));
    expect(u[12 + 1]! & 1).toBe(0); // kick not audible
    expect(u[12 + 24 + 1]! & 1).toBe(1); // snare soloed
  });

  it('sends GM programs to the synth engine and Kit 2 to 808 synthesis when no library slot is given', () => {
    const s = newSong();
    expect(s.tracks.map((t) => voiceKindFor(t.instrument, t.kitPiece))).toEqual([
      VoiceKind.kick,
      VoiceKind.snare,
      VoiceKind.hat,
      VoiceKind.openHat,
      VoiceKind.cymbal,
      VoiceKind.sub,
      ...Array(10).fill(VoiceKind.synth),
    ]);
    expect(voiceKindFor({ type: 'kit', id: 'kit2:36' })).toBe(VoiceKind.drumSynth);
  });

  it('writes the fixture the native engine test reads', () => {
    const out = resolve(
      dirname(fileURLToPath(import.meta.url)),
      '../../dsp/tests/fixtures/ts_default_song.snap',
    );
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, new Uint8Array(buildSnapshot(fixtureSong())));
  });
});

describe('library slots', () => {
  it('a track with a loaded library instrument plays the sampler at that slot', () => {
    const s = newSong();
    const u = new Uint32Array(buildSnapshot(s, (i) => (i.type === 'gm' && i.program === 1 ? 3 : undefined)));
    const piano = 12 + 8 * 24; // t9 Acoustic Grand Piano
    expect(u[piano]).toBe(VoiceKind.sampler);
    expect(u[piano + 10]).toBe(3);
    expect(u[12]).toBe(VoiceKind.kick); // others unchanged
  });
});

describe('ARRANGE in the snapshot (W07)', () => {
  it('a re-voiced Block plays its part on an extra track with the new sound', () => {
    const s = newSong();
    s.blocks[0]!.parts.push({
      trackId: 't10',
      steps: [{ i: 0, vel: 100, chance: 100, ratchet: 1, nudgeMs: 0 }],
      notes: [],
    });
    s.blocks[0]!.voicing = { t10: 'gm:5' };
    const u = new Uint32Array(buildSnapshot(s)),
      f = new Float32Array(u.buffer);
    expect(u[4]).toBe(17); // 16 tracks + 1 voiced copy
    const extra = 12 + 16 * 24;
    expect(u[extra + 10]).toBe(5); // GM program 5 on the copy
    expect(f[extra + 2]).toBeCloseTo(f[12 + 9 * 24 + 2]!); // same fader as its track
    const ev = 12 + 17 * 24 + 4;
    expect(u[ev]).toBe(16); // the step plays on the copy
  });

  it('writes audio clips and automation lanes', () => {
    const s = newSong();
    s.tracks.push({
      ...s.tracks[0]!,
      id: 'a1',
      name: 'Vocal',
      instrument: { type: 'audio', id: 'audio' },
      kitId: undefined,
    });
    s.arrange.lanes.push({ id: 'A1', name: 'Vocal', type: 'audio', trackId: 'a1' });
    s.arrange.clips.push({
      laneId: 'A1',
      audio: 'audio/vox.wav',
      startBar: 2,
      lengthBars: 1,
      gainDb: -6,
      fadeIn: 1,
      reverse: true,
    });
    s.arrange.automation.push({
      target: 't1.fader',
      points: [
        [4, 1],
        [0, 0],
      ],
    });
    const u = new Uint32Array(buildSnapshot(s, { audioSlot: () => 12300 })),
      f = new Float32Array(u.buffer);
    expect([u[8], u[9], u[10]]).toEqual([1, 1, 2]);
    const a = 12 + 17 * 24 + 1 * 4; // no block clips, no events
    expect([u[a], u[a + 1], u[a + 2], u[a + 3]]).toEqual([16, 12300, 2 * 3840, 3840]);
    expect(f[a + 5]).toBeCloseTo(0.501, 2);
    expect(u[a + 6]).toBe(960);
    expect(u[a + 9]).toBe(1);
    const lane = a + 12,
      pts = lane + 4;
    expect([u[lane], u[lane + 1], u[lane + 3]]).toEqual([0, 0, 2]);
    expect([u[pts], f[pts + 1], u[pts + 2], f[pts + 3]]).toEqual([0, -60, 3840, 6]); // sorted; 0 → −60 dB, 1 → +6 dB
  });
});

describe('MIXER in the snapshot (v6)', () => {
  it('writes user buses, routes, insert MIX, MONO BASS and the mid sweep where the engine reads them', () => {
    const s = newSong();
    ensureConsole(s);
    addBus(s);
    const id = addBus(s);
    const bus = s.console.buses![1]!;
    bus.fader = -6;
    bus.inserts.push({ type: 'stock', id: 'comp', bypass: false, mix: 0.25 });
    s.tracks[0]!.route = `bus:${id}`;
    s.tracks[0]!.eq = { low: 0, mid: 3, high: 0, midHz: 2500 };
    s.tracks[1]!.sound = { tune: -2, attack: 0, release: 1.5 }; // EDIT SOUND
    s.console.master!.monoBass = true;
    s.console.drums!.mute = true;
    const buf = buildSnapshot(s);
    const u = new Uint32Array(buf),
      f = new Float32Array(buf);
    expect(u[1]).toBe(6);
    const nt = u[4]!;
    expect(u[12 + 16]).toBe(2 + 1); // track 0 → user bus 1
    expect(f[12 + 17]).toBeCloseTo(2500);
    // EDIT SOUND words: tune as is, times + 1 (0 = the sound's own), decay 0 = own
    expect([...f.slice(12 + 24 + 18, 12 + 24 + 24)]).toEqual([-2, 1, 0, 0, 2.5, 0]);
    // console block sits right before the inserts (16 words each)
    const ni = u[11]!,
      insStart = u.length - ni * 16,
      con = insStart - (56 + 32);
    expect(u[con + 32 + 5]).toBe(1); // MONO BASS flag
    expect(f[con + 40]).toBe(-200); // muted drums bus
    expect(u[con + 41]).toBe(2); // two user buses
    expect(f[con + 56 + 4]).toBe(-6); // bus 2 fader
    const ins = Array.from({ length: ni }, (_, i) => insStart + i * 16).find((w) => u[w] === 66 + 1)!;
    expect(f[ins + 12]).toBeCloseTo(0.25);
    expect(nt).toBe(s.tracks.length);
  });
});
