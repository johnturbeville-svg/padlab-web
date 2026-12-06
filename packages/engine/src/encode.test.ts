import { describe, expect, it } from 'vitest';
import { encodeMp3, encodeWav, id3, toInt16 } from './encode';

const sine = (n: number, amp = 0.5) =>
  Float32Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * 1000 * i) / 48000));

describe('BOUNCE encoders', () => {
  it('writes a valid 24-bit stereo WAV whose samples read back exactly', () => {
    const l = sine(4800),
      r = sine(4800, 0.25);
    const w = encodeWav([l, r], 48000, 24, { title: 'Demo', artist: 'John' });
    const dv = new DataView(w.buffer);
    expect(new TextDecoder().decode(w.subarray(0, 4))).toBe('RIFF');
    expect(dv.getUint32(4, true)).toBe(w.length - 8);
    expect([
      dv.getUint16(22, true),
      dv.getUint32(24, true),
      dv.getUint16(34, true),
      dv.getUint32(40, true),
    ]).toEqual([2, 48000, 24, 4800 * 6]);
    const at = (i: number) => {
      const o = 44 + i * 6;
      let v = w[o]! | (w[o + 1]! << 8) | (w[o + 2]! << 16);
      if (v & 0x800000) v -= 0x1000000;
      return v / 8388607;
    };
    expect(Math.abs(at(123) - l[123]!)).toBeLessThan(1e-6);
    expect(new TextDecoder().decode(w.subarray(44 + 4800 * 6, 44 + 4800 * 6 + 4))).toBe('LIST');
  });
  it('16-bit dither is triangular, at most ±1 LSB, and the same every time', () => {
    const silent = new Float32Array(100000);
    const [a] = toInt16([silent]);
    const [b] = toInt16([silent]);
    expect(Math.max(...a!)).toBeLessThanOrEqual(1);
    expect(Math.min(...a!)).toBeGreaterThanOrEqual(-1);
    expect(a).toEqual(b);
    const zeros = a!.filter((v) => v === 0).length / a!.length;
    expect(zeros).toBeGreaterThan(0.72);
    expect(zeros).toBeLessThan(0.78); // TPDF ±1 LSB rounds to 0 three times in four
  });
  it('ID3v2.3 tag has a syncsafe size and the frames asked for', () => {
    const t = id3({
      title: 'Demo Groove',
      artist: 'John',
      key: 'Am',
      bpm: 120,
      cover: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]),
    });
    expect(new TextDecoder().decode(t.subarray(0, 3))).toBe('ID3');
    expect(t[3]).toBe(3);
    const size = (t[6]! << 21) | (t[7]! << 14) | (t[8]! << 7) | t[9]!;
    expect(size).toBe(t.length - 10);
    const s = new TextDecoder('latin1').decode(t);
    for (const f of ['TIT2', 'TPE1', 'TKEY', 'TBPM', 'TSSE', 'APIC', 'image/png']) expect(s).toContain(f);
  });
  it('MP3 320 starts with the ID3 tag and then MPEG frame sync', async () => {
    const m = await encodeMp3([sine(48000), sine(48000)], 48000, 320, { title: 'x' });
    const tagLen = 10 + ((m[6]! << 21) | (m[7]! << 14) | (m[8]! << 7) | m[9]!);
    expect(m[tagLen]).toBe(0xff);
    expect(m[tagLen + 1]! & 0xe0).toBe(0xe0);
    expect((m[tagLen + 2]! >> 4) & 15).toBe(14); // bitrate index 14 = 320 kbps (MPEG-1 Layer III)
    expect(m.length).toBeGreaterThan(38000); // ~1 s at 320 kbps
  });
});
