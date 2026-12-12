import { describe, expect, it } from 'vitest';
import { encodeAiff, encodeFlac } from './flac';

/** A minimal FLAC decoder (CONSTANT / VERBATIM / FIXED, Rice and Rice2, all stereo modes) to prove the round trip. */
function decodeFlac(b: Uint8Array) {
  let pos = 0,
    bit = 0;
  const read = (n: number) => {
    let v = 0;
    for (let i = 0; i < n; i++) {
      v = v * 2 + ((b[pos]! >> (7 - bit)) & 1);
      if (++bit === 8) {
        bit = 0;
        pos++;
      }
    }
    return v;
  };
  const sread = (n: number) => {
    const v = read(n);
    return v >= 2 ** (n - 1) ? v - 2 ** n : v;
  };
  const align = () => {
    if (bit) {
      bit = 0;
      pos++;
    }
  };
  expect(String.fromCharCode(...b.subarray(0, 4))).toBe('fLaC');
  pos = 4;
  let last = 0,
    rate = 0,
    ch = 0,
    bps = 0,
    total = 0;
  const comments: string[] = [];
  while (!last) {
    last = read(1);
    const type = read(7),
      len = read(24),
      start = pos;
    if (type === 0) {
      read(16);
      read(16);
      read(24);
      read(24);
      rate = read(20);
      ch = read(3) + 1;
      bps = read(5) + 1;
      total = read(36);
    }
    if (type === 4) {
      const dv = new DataView(b.buffer, b.byteOffset + start);
      let o = 4 + dv.getUint32(0, true);
      const n = dv.getUint32(o, true);
      o += 4;
      for (let i = 0; i < n; i++) {
        const l = dv.getUint32(o, true);
        comments.push(new TextDecoder().decode(b.subarray(start + o + 4, start + o + 4 + l)));
        o += 4 + l;
      }
    }
    pos = start + len;
    bit = 0;
  }
  const out = Array.from({ length: ch }, () => [] as number[]);
  while (pos < b.length) {
    expect(read(16)).toBe(0xfff8);
    const sizeCode = read(4);
    read(4);
    const assign = read(4);
    read(3);
    read(1);
    const first = read(8);
    const extra = first < 0x80 ? 0 : first < 0xe0 ? 1 : first < 0xf0 ? 2 : 3;
    read(8 * extra);
    const n = sizeCode === 12 ? 4096 : sizeCode === 7 ? read(16) + 1 : 0;
    read(8); // crc8
    const chans: number[][] = [];
    for (let c = 0; c < ch; c++) {
      const sb =
        bps + ((assign === 8 && c === 1) || (assign === 9 && c === 0) || (assign === 10 && c === 1) ? 1 : 0);
      read(1);
      const type = read(6);
      read(1);
      const x: number[] = [];
      if (type === 0) {
        const v = sread(sb);
        for (let i = 0; i < n; i++) x.push(v);
      } else if (type === 1) for (let i = 0; i < n; i++) x.push(sread(sb));
      else {
        const order = type & 7;
        for (let i = 0; i < order; i++) x.push(sread(sb));
        const method = read(2),
          pbits = method === 1 ? 5 : 4;
        const p = read(4);
        const res: number[] = [];
        for (let q = 0; q < 1 << p; q++) {
          const k = read(pbits);
          const cnt = (n >> p) - (q === 0 ? order : 0);
          for (let i = 0; i < cnt; i++) {
            let qv = 0;
            while (read(1) === 0) qv++;
            const u = qv * 2 ** k + read(k);
            res.push(u % 2 ? -(u + 1) / 2 : u / 2);
          }
        }
        const coef = [[], [1], [2, -1], [3, -3, 1], [4, -6, 4, -1]][order]!;
        for (const r of res) {
          const i = x.length;
          x.push(r + coef.reduce((s, c, j) => s + c * x[i - 1 - j]!, 0));
        }
      }
      chans.push(x);
    }
    const [a, s] = chans as [number[], number[]];
    for (let i = 0; i < n; i++) {
      const l =
        assign === 8
          ? a[i]!
          : assign === 9
            ? a[i]! + s[i]!
            : assign === 10
              ? (a[i]! * 2 + (s[i]! & 1) + s[i]!) / 2
              : a[i]!;
      const r =
        assign === 8
          ? a[i]! - s[i]!
          : assign === 9
            ? s[i]!
            : assign === 10
              ? l - s[i]!
              : (chans[1] ?? chans[0]!)[i]!;
      out[0]!.push(l);
      if (ch > 1) out[1]!.push(r);
    }
    align();
    read(16); // crc16
  }
  return { rate, ch, bps, total, out, comments };
}

const tone = (n: number, f: number, amp: number) =>
  Float32Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * f * i) / 48000));

describe('EXPORT: FLAC and AIFF', () => {
  it('FLAC 24-bit stereo decodes back to the same samples, with tags', async () => {
    const n = 4096 * 2 + 1000; // two full frames and a short one
    const l = tone(n, 440, 0.5);
    const r = Float32Array.from(l, (v, i) => (i > 5000 ? 0 : v * 0.8)); // a silent tail: CONSTANT subframes
    const f = await encodeFlac([l, r], 48000, 24, { title: 'Demo', artist: 'John', bpm: 92 });
    const d = decodeFlac(f);
    expect([d.rate, d.ch, d.bps, d.total]).toEqual([48000, 2, 24, n]);
    const want = (x: Float32Array) => Array.from(x, (v) => Math.round(v * 8388607) || 0); // no -0
    expect(d.out[0]).toEqual(want(l));
    expect(d.out[1]).toEqual(want(r));
    expect(d.comments).toEqual(['TITLE=Demo', 'ARTIST=John', 'BPM=92']);
    expect(f.length).toBeLessThan(n * 2 * 3 * 0.7); // smaller than the PCM
  });
  it('FLAC 16-bit mono works too', async () => {
    const x = tone(3000, 1000, 0.25);
    const d = decodeFlac(await encodeFlac([x], 44100, 16));
    expect([d.ch, d.bps, d.total, d.rate]).toEqual([1, 16, 3000, 44100]);
    expect(Math.max(...d.out[0]!.map((v, i) => Math.abs(v - x[i]! * 32767)))).toBeLessThanOrEqual(2); // dither
  });
  it('AIFF: header, extended sample rate and big-endian samples', () => {
    const a = encodeAiff([new Float32Array([0.5, -0.5]), new Float32Array([0, 1])], 44100, 24, {
      title: 'Hi',
    });
    const dv = new DataView(a.buffer);
    expect(String.fromCharCode(...a.subarray(0, 4), ...a.subarray(8, 16))).toBe('FORMAIFFCOMM');
    expect(dv.getUint32(4)).toBe(a.length - 8);
    expect([dv.getUint16(20), dv.getUint32(22), dv.getUint16(26)]).toEqual([2, 2, 24]);
    expect([dv.getUint16(28), dv.getUint32(30)]).toEqual([0x400e, 0xac440000]); // 44100 Hz
    const ssnd = a.length - 12; // last 2 frames × 2 channels × 3 bytes
    expect([...a.subarray(ssnd, ssnd + 3)]).toEqual([0x40, 0, 0]); // +0.5
  });
});
