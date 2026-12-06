import { describe, expect, it } from 'vitest';
import { integratedLufs, truePeakDb } from './loudness';

const sine = (hz: number, amp: number, secs: number, sr = 48000, phase = 0) => {
  const x = new Float32Array(Math.round(secs * sr));
  for (let i = 0; i < x.length; i++) x[i] = amp * Math.sin((2 * Math.PI * hz * i) / sr + phase);
  return x;
};

describe('loudness (BS.1770)', () => {
  it('a full-scale 1 kHz sine in one channel reads −3.01 LUFS (EBU Tech 3341)', () => {
    expect(integratedLufs([sine(1000, 1, 5)], 48000)).toBeCloseTo(-3.01, 1);
  });
  it('the same sine in both channels adds 3 LU; −20 dBFS stereo reads −20 LUFS at 44.1 kHz', () => {
    expect(integratedLufs([sine(1000, 1, 5), sine(1000, 1, 5)], 48000)).toBeCloseTo(0, 1);
    expect(integratedLufs([sine(1000, 0.1, 5, 44100), sine(1000, 0.1, 5, 44100)], 44100)).toBeCloseTo(-20, 1);
  });
  it('silence is −Infinity; true peak sees between samples', () => {
    expect(integratedLufs([new Float32Array(48000)], 48000)).toBe(-Infinity);
    // fs/8 sine offset by π/8: samples peak at 0.924 (−0.69 dB), the wave itself at 1.0
    const x = sine(6000, 1, 0.1, 48000, Math.PI / 8);
    expect(Math.max(...x)).toBeLessThan(0.93);
    expect(truePeakDb([x])).toBeGreaterThan(-0.3);
  });
});
