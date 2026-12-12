/**
 * EXPORT: FLAC and AIFF writers (Windows EXPORT rows 3 and 4). FLAC is lossless: fixed-predictor subframes (orders
 * 0–4, or CONSTANT for silence), partitioned Rice coding, the best stereo decorrelation per frame, Vorbis comments
 * and the cover as a PICTURE block. MD5 is left as zero ("not computed"), which every decoder accepts.
 */
import { toInt16, type Tags } from './encode';

const ascii = (s: string) => new TextEncoder().encode(s);

class Bits {
  buf = new Uint8Array(1 << 20);
  pos = 0;
  private acc = 0; // pending bits (fewer than 8 between calls)
  private n = 0;
  private room(k: number) {
    if (this.pos + k <= this.buf.length) return;
    const b = new Uint8Array(Math.max(this.buf.length * 2, this.pos + k));
    b.set(this.buf.subarray(0, this.pos));
    this.buf = b;
  }
  /** `n` bits of a non-negative value (any n up to 53). */
  bits(v: number, n: number) {
    while (n > 24) {
      n -= 24;
      this.bits(Math.floor(v / 2 ** n) & 0xffffff, 24);
      v %= 2 ** n;
    }
    this.room(4);
    const acc = ((this.acc << n) | v) >>> 0;
    let k = this.n + n;
    while (k >= 8) {
      k -= 8;
      this.buf[this.pos++] = (acc >>> k) & 255;
    }
    this.acc = acc & ((1 << k) - 1);
    this.n = k;
  }
  signed(v: number, n: number) {
    this.bits(v < 0 ? v + 2 ** n : v, n);
  }
  /** q zero bits, then a one. */
  unary(q: number) {
    while (q > 24) {
      this.bits(0, 24);
      q -= 24;
    }
    this.bits(1, q + 1);
  }
  align() {
    if (this.n) this.bits(0, 8 - this.n);
  }
  bytes(b: Uint8Array) {
    this.align();
    this.room(b.length);
    this.buf.set(b, this.pos);
    this.pos += b.length;
  }
}

const CRC8 = new Uint8Array(256);
const CRC16 = new Uint16Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 0x80 ? ((c << 1) ^ 0x07) & 0xff : (c << 1) & 0xff;
  CRC8[i] = c;
  let d = i << 8;
  for (let k = 0; k < 8; k++) d = d & 0x8000 ? ((d << 1) ^ 0x8005) & 0xffff : (d << 1) & 0xffff;
  CRC16[i] = d;
}
const crc8 = (b: Uint8Array) => b.reduce((c, x) => CRC8[c ^ x]!, 0);
const crc16 = (b: Uint8Array) => b.reduce((c, x) => ((c << 8) & 0xffff) ^ CRC16[(c >> 8) ^ x]!, 0);

/** Residuals of the fixed predictor of `order` (FLAC's orders 0–4). */
function residual(x: Int32Array, order: number): Int32Array {
  const n = x.length,
    r = new Int32Array(n - order);
  if (order === 0) r.set(x);
  else if (order === 1) for (let i = 1; i < n; i++) r[i - 1] = x[i]! - x[i - 1]!;
  else if (order === 2) for (let i = 2; i < n; i++) r[i - 2] = x[i]! - 2 * x[i - 1]! + x[i - 2]!;
  else if (order === 3)
    for (let i = 3; i < n; i++) r[i - 3] = x[i]! - 3 * x[i - 1]! + 3 * x[i - 2]! - x[i - 3]!;
  else
    for (let i = 4; i < n; i++) r[i - 4] = x[i]! - 4 * x[i - 1]! + 6 * x[i - 2]! - 4 * x[i - 3]! + x[i - 4]!;
  return r;
}
const zig = (v: number) => (v >= 0 ? 2 * v : -2 * v - 1);

/** Rice parameter and estimated bits for `n` values summing to `sum` (the usual FLAC estimate). */
function rice(n: number, sum: number): [number, number] {
  let bk = 0,
    bc = Infinity;
  for (let k = 0; k <= 30; k++) {
    const c = n * (k + 1) + sum / 2 ** k;
    if (c < bc) [bc, bk] = [c, k];
  }
  return [bk, bc];
}

/** Best Rice partitioning of a residual: estimated bits, partition order and one parameter per partition. */
function plan(res: Int32Array, blockSize: number, order: number) {
  let maxP = 0;
  while (maxP < 6 && blockSize % (1 << (maxP + 1)) === 0 && blockSize >> (maxP + 1) > order) maxP++;
  // sums of the finest partitions, merged pairwise for coarser orders
  let sums: number[] = [];
  let lens: number[] = [];
  const len = blockSize >> maxP;
  for (let q = 0, i = 0; q < 1 << maxP; q++) {
    const n = q === 0 ? len - order : len;
    let sum = 0;
    for (const end = i + n; i < end; i++) sum += zig(res[i]!);
    sums.push(sum);
    lens.push(n);
  }
  let best = { cost: Infinity, p: 0, ks: [] as number[] };
  for (let p = maxP; p >= 0; p--) {
    let cost = 6;
    const ks: number[] = [];
    sums.forEach((sum, q) => {
      const [k, c] = rice(lens[q]!, sum);
      ks.push(k);
      cost += 5 + c;
    });
    if (cost < best.cost) best = { cost, p, ks };
    sums = sums.filter((_, q) => q % 2 === 0).map((v, q) => v + sums[2 * q + 1]!);
    lens = lens.filter((_, q) => q % 2 === 0).map((v, q) => v + lens[2 * q + 1]!);
  }
  return best;
}

/** The cheapest subframe for one channel: CONSTANT, or FIXED order 0–4 with its residual plan. */
function choose(x: Int32Array, bps: number) {
  if (x.every((v) => v === x[0]))
    return { cost: 8 + bps, constant: true as const, order: 0, res: x, p: 0, ks: [] };
  let best = { cost: Infinity, constant: false as const, order: 0, res: x, p: 0, ks: [] as number[] };
  for (let order = 0; order <= Math.min(4, x.length - 1); order++) {
    const res = residual(x, order);
    const pl = plan(res, x.length, order);
    const cost = 8 + order * bps + pl.cost;
    if (cost < best.cost) best = { cost, constant: false, order, res, p: pl.p, ks: pl.ks };
  }
  return best;
}

function writeSubframe(w: Bits, x: Int32Array, bps: number, s: ReturnType<typeof choose>) {
  w.bits(0, 1);
  if (s.constant) {
    w.bits(0, 6);
    w.bits(0, 1);
    w.signed(x[0]!, bps);
    return;
  }
  w.bits(0b001000 | s.order, 6);
  w.bits(0, 1);
  for (let i = 0; i < s.order; i++) w.signed(x[i]!, bps);
  w.bits(1, 2); // RICE2: 5-bit parameters
  w.bits(s.p, 4);
  const len = x.length >> s.p;
  let i = 0;
  for (let q = 0; q < 1 << s.p; q++) {
    const k = s.ks[q]!,
      n = q === 0 ? len - s.order : len;
    w.bits(k, 5);
    for (const end = i + n; i < end; i++) {
      const u = zig(s.res[i]!),
        q = Math.floor(u / 2 ** k);
      w.unary(q);
      if (k) w.bits(u - q * 2 ** k, k);
    }
  }
}

function utf8Number(n: number): number[] {
  if (n < 0x80) return [n];
  if (n < 0x800) return [0xc0 | (n >> 6), 0x80 | (n & 63)];
  if (n < 0x10000) return [0xe0 | (n >> 12), 0x80 | ((n >> 6) & 63), 0x80 | (n & 63)];
  return [0xf0 | (n >> 18), 0x80 | ((n >> 12) & 63), 0x80 | ((n >> 6) & 63), 0x80 | (n & 63)];
}

const BLOCK = 4096;

/** Integer samples at 16 bits (dithered) or 24 bits. */
function toInts(channels: Float32Array[], bits: 16 | 24): Int32Array[] {
  if (bits === 16) return toInt16(channels, true).map((c) => Int32Array.from(c));
  return channels.map((x) =>
    Int32Array.from(x, (v) => Math.max(-8388608, Math.min(8388607, Math.round(v * 8388607)))),
  );
}

/** FLAC file, 16 or 24-bit, mono or stereo. Yields to the page every 64 frames so it stays responsive. */
export async function encodeFlac(
  channels: Float32Array[],
  sampleRate: number,
  bits: 16 | 24,
  tags: Tags = {},
  onProgress?: (f: number) => void,
): Promise<Uint8Array> {
  const ch = Math.min(2, channels.length);
  const x = toInts(channels.slice(0, ch), bits);
  const total = x[0]!.length;
  const w = new Bits();
  w.bytes(ascii('fLaC'));
  // metadata: STREAMINFO, VORBIS_COMMENT, PICTURE (the last block sets the "last" flag)
  const blocks: [number, Uint8Array][] = [];
  const si = new Bits();
  si.bits(BLOCK, 16);
  si.bits(BLOCK, 16);
  si.bits(0, 24);
  si.bits(0, 24);
  si.bits(sampleRate, 20);
  si.bits(ch - 1, 3);
  si.bits(bits - 1, 5);
  si.bits(total, 36);
  si.bytes(new Uint8Array(16));
  blocks.push([0, si.buf.slice(0, si.pos)]);
  const comments = [
    tags.title && `TITLE=${tags.title}`,
    tags.artist && `ARTIST=${tags.artist}`,
    tags.bpm && `BPM=${Math.round(tags.bpm)}`,
    tags.key && `INITIALKEY=${tags.key}`,
  ].filter(Boolean) as string[];
  const vendor = ascii(tags.software ?? 'PADLAB by VR.FX');
  const vc = [vendor, ...comments.map(ascii)];
  const vb = new Uint8Array(8 + vc.reduce((n, b) => n + 4 + b.length, 0) - 4);
  const vd = new DataView(vb.buffer);
  let o = 0;
  vd.setUint32(o, vendor.length, true);
  vb.set(vendor, (o += 4));
  o += vendor.length;
  vd.setUint32(o, comments.length, true);
  o += 4;
  for (const c of vc.slice(1)) {
    vd.setUint32(o, c.length, true);
    vb.set(c, o + 4);
    o += 4 + c.length;
  }
  blocks.push([4, vb]);
  if (tags.cover?.length) {
    const mime = ascii(tags.cover[0] === 0x89 ? 'image/png' : 'image/jpeg');
    const pb = new Bits();
    pb.bits(3, 32); // front cover
    pb.bits(mime.length, 32);
    pb.bytes(mime);
    pb.bits(0, 32); // no description
    for (let i = 0; i < 4; i++) pb.bits(0, 32); // width, height, depth, colours: not given
    pb.bits(tags.cover.length, 32);
    pb.bytes(tags.cover);
    blocks.push([6, pb.buf.slice(0, pb.pos)]);
  }
  blocks.forEach(([type, b], i) => {
    w.bits(i === blocks.length - 1 ? 1 : 0, 1);
    w.bits(type, 7);
    w.bits(b.length, 24);
    w.bytes(b);
  });
  const rateCode = sampleRate === 44100 ? 9 : sampleRate === 48000 ? 10 : sampleRate === 96000 ? 11 : 0;
  for (let f = 0, start = 0; start < total; f++, start += BLOCK) {
    if (f % 64 === 63) {
      onProgress?.(start / total);
      await new Promise((res) => setTimeout(res, 0));
    }
    const n = Math.min(BLOCK, total - start);
    const frameStart = w.pos;
    w.bits(0xfff8, 16); // sync, fixed block size
    const sizeCode = n === BLOCK ? 12 : 7; // 4096, or "16-bit size − 1 follows"
    // stereo: pick the cheapest of left/right, left/side, right/side, mid/side
    const parts = x.map((c) => c.subarray(start, start + n));
    let assign = ch - 1,
      chosen = parts.map((p) => choose(p, bits)),
      data = parts,
      sizes: number[] = parts.map(() => bits);
    if (ch === 2) {
      const [l, r] = parts as [Int32Array, Int32Array];
      const side = l.map((v, i) => v - r[i]!),
        mid = l.map((v, i) => (v + r[i]!) >> 1);
      const cS = choose(side, bits + 1),
        cM = choose(mid, bits);
      const [cL, cR] = chosen as [ReturnType<typeof choose>, ReturnType<typeof choose>];
      const options: [number, Int32Array[], ReturnType<typeof choose>[], number[]][] = [
        [1, [l, r], [cL, cR], [bits, bits]],
        [8, [l, side], [cL, cS], [bits, bits + 1]],
        [9, [side, r], [cS, cR], [bits + 1, bits]],
        [10, [mid, side], [cM, cS], [bits, bits + 1]],
      ];
      const best = options.reduce((a, b) =>
        b[2][0]!.cost + b[2][1]!.cost < a[2][0]!.cost + a[2][1]!.cost ? b : a,
      );
      [assign, data, chosen, sizes] = best;
    }
    w.bits(sizeCode, 4);
    w.bits(rateCode, 4);
    w.bits(assign, 4);
    w.bits(bits === 16 ? 4 : 6, 3);
    w.bits(0, 1);
    for (const b of utf8Number(f)) w.bits(b, 8);
    if (sizeCode === 7) w.bits(n - 1, 16);
    w.bits(crc8(w.buf.subarray(frameStart, w.pos)), 8);
    data.forEach((d, i) => writeSubframe(w, d, sizes[i]!, chosen[i]!));
    w.align();
    w.bits(crc16(w.buf.subarray(frameStart, w.pos)), 16);
  }
  return w.buf.slice(0, w.pos);
}

/** AIFF file (big-endian PCM), 16 or 24-bit, with NAME and AUTH chunks for the title and artist. */
export function encodeAiff(
  channels: Float32Array[],
  sampleRate: number,
  bits: 16 | 24,
  tags: Tags = {},
): Uint8Array {
  const ch = channels.length;
  const x = toInts(channels, bits);
  const n = x[0]!.length,
    bps = bits / 8;
  const text = (id: string, s?: string) => {
    if (!s) return new Uint8Array(0);
    const b = ascii(s),
      pad = b.length & 1,
      c = new Uint8Array(8 + b.length + pad);
    c.set(ascii(id), 0);
    new DataView(c.buffer).setUint32(4, b.length);
    c.set(b, 8);
    return c;
  };
  const name = text('NAME', tags.title),
    auth = text('AUTH', tags.artist);
  const ssnd = 8 + 8 + n * ch * bps;
  const size = 4 + 26 + name.length + auth.length + ssnd;
  const out = new Uint8Array(8 + size),
    dv = new DataView(out.buffer);
  out.set(ascii('FORM'), 0);
  dv.setUint32(4, size);
  out.set(ascii('AIFFCOMM'), 8);
  dv.setUint32(16, 18);
  dv.setUint16(20, ch);
  dv.setUint32(22, n);
  dv.setUint16(26, bits);
  // sample rate as an 80-bit extended float
  const e = Math.floor(Math.log2(sampleRate));
  dv.setUint16(28, 16383 + e);
  dv.setUint32(30, sampleRate * 2 ** (31 - e));
  dv.setUint32(34, 0);
  let o = 38;
  out.set(name, o);
  o += name.length;
  out.set(auth, o);
  o += auth.length;
  out.set(ascii('SSND'), o);
  dv.setUint32(o + 4, ssnd - 8);
  dv.setUint32(o + 8, 0);
  dv.setUint32(o + 12, 0);
  o += 16;
  for (let i = 0; i < n; i++)
    for (let c = 0; c < ch; c++) {
      const v = x[c]![i]!;
      if (bits === 16) {
        dv.setInt16(o, v);
        o += 2;
      } else {
        out[o++] = (v >> 16) & 255;
        out[o++] = (v >> 8) & 255;
        out[o++] = v & 255;
      }
    }
  return out;
}
