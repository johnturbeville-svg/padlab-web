/**
 * BOUNCE file writers (W10): WAV (16/24-bit PCM, 32-bit float), MP3 (LAME, loaded only when needed),
 * TPDF dither when reducing to 16-bit, ID3v2.3 tags with cover art, and a WAV LIST/INFO chunk.
 */

export interface Tags {
  title?: string;
  artist?: string;
  key?: string;
  bpm?: number;
  cover?: Uint8Array;
  software?: string;
}

/** Triangular (TPDF) dither: the sum of two uniform randoms, ±1 LSB peak. Seeded, so bounces are repeatable. */
export function toInt16(channels: Float32Array[], dither = true, seed = 0x9e3779b9): Int16Array[] {
  let r = seed >>> 0;
  const rnd = () => {
    r = (Math.imul(r, 1664525) + 1013904223) >>> 0;
    return r / 4294967296;
  };
  return channels.map((x) => {
    const out = new Int16Array(x.length);
    for (let i = 0; i < x.length; i++) {
      const d = dither ? rnd() - rnd() : 0;
      const v = Math.round(x[i]! * 32767 + d);
      out[i] = v > 32767 ? 32767 : v < -32768 ? -32768 : v;
    }
    return out;
  });
}

const ascii = (s: string) => new TextEncoder().encode(s);

/** RIFF LIST/INFO chunk (INAM title, IART artist, ISFT software) — what Windows Explorer shows. */
function infoChunk(t: Tags): Uint8Array {
  const items: [string, string][] = [];
  if (t.title) items.push(['INAM', t.title]);
  if (t.artist) items.push(['IART', t.artist]);
  items.push(['ISFT', t.software ?? 'PADLAB by VR.FX']);
  const parts = items.map(([id, v]) => {
    const b = ascii(v + '\0'),
      pad = b.length & 1,
      c = new Uint8Array(8 + b.length + pad),
      dv = new DataView(c.buffer);
    c.set(ascii(id), 0);
    dv.setUint32(4, b.length, true);
    c.set(b, 8);
    return c;
  });
  const size = 4 + parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(8 + size),
    dv = new DataView(out.buffer);
  out.set(ascii('LIST'), 0);
  dv.setUint32(4, size, true);
  out.set(ascii('INFO'), 8);
  let o = 12;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** WAV file: 16 / 24-bit integer PCM or 32-bit float. 16-bit is dithered. */
export function encodeWav(
  channels: Float32Array[],
  sampleRate: number,
  bits: 16 | 24 | 32,
  tags: Tags = {},
): Uint8Array {
  const ch = channels.length,
    n = channels[0]!.length,
    bps = bits / 8,
    dataBytes = n * ch * bps;
  const info = infoChunk(tags);
  const out = new Uint8Array(44 + dataBytes + info.length),
    dv = new DataView(out.buffer);
  out.set(ascii('RIFF'), 0);
  dv.setUint32(4, out.length - 8, true);
  out.set(ascii('WAVEfmt '), 8);
  dv.setUint32(16, 16, true);
  dv.setUint16(20, bits === 32 ? 3 : 1, true);
  dv.setUint16(22, ch, true);
  dv.setUint32(24, sampleRate, true);
  dv.setUint32(28, sampleRate * ch * bps, true);
  dv.setUint16(32, ch * bps, true);
  dv.setUint16(34, bits, true);
  out.set(ascii('data'), 36);
  dv.setUint32(40, dataBytes, true);
  let o = 44;
  if (bits === 16) {
    const ints = toInt16(channels, true);
    for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++, o += 2) dv.setInt16(o, ints[c]![i]!, true);
  } else if (bits === 24) {
    // 24-bit keeps 8 more bits than a 16-bit dither would reach, so it is written without dither.
    for (let i = 0; i < n; i++)
      for (let c = 0; c < ch; c++, o += 3) {
        let v = Math.round(channels[c]![i]! * 8388607);
        v = v > 8388607 ? 8388607 : v < -8388608 ? -8388608 : v;
        out[o] = v & 255;
        out[o + 1] = (v >> 8) & 255;
        out[o + 2] = (v >> 16) & 255;
      }
  } else
    for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++, o += 4) dv.setFloat32(o, channels[c]![i]!, true);
  out.set(info, o);
  return out;
}

/** ID3v2.3 tag: TIT2 title, TPE1 artist, TKEY key, TBPM tempo, TSSE software, APIC front cover (PNG/JPEG). */
export function id3(t: Tags): Uint8Array {
  const frames: Uint8Array[] = [];
  const frame = (id: string, body: Uint8Array) => {
    const f = new Uint8Array(10 + body.length),
      dv = new DataView(f.buffer);
    f.set(ascii(id), 0);
    dv.setUint32(4, body.length);
    f.set(body, 10);
    frames.push(f);
  };
  // Text frames in UTF-16 with BOM (encoding 1) so any title survives.
  const text = (id: string, v: string) => {
    const b = new Uint8Array(3 + v.length * 2);
    b[0] = 1;
    b[1] = 0xff;
    b[2] = 0xfe;
    for (let i = 0; i < v.length; i++) {
      const c = v.charCodeAt(i);
      b[3 + i * 2] = c & 255;
      b[4 + i * 2] = c >> 8;
    }
    frame(id, b);
  };
  if (t.title) text('TIT2', t.title);
  if (t.artist) text('TPE1', t.artist);
  if (t.key) text('TKEY', t.key);
  if (t.bpm) text('TBPM', String(Math.round(t.bpm)));
  text('TSSE', t.software ?? 'PADLAB by VR.FX');
  if (t.cover?.length) {
    const png = t.cover[0] === 0x89 && t.cover[1] === 0x50;
    const mime = ascii(png ? 'image/png' : 'image/jpeg');
    const b = new Uint8Array(1 + mime.length + 1 + 1 + 1 + t.cover.length);
    let o = 0;
    b[o++] = 0;
    b.set(mime, o);
    o += mime.length;
    b[o++] = 0;
    b[o++] = 3;
    /* front cover */ b[o++] = 0;
    /* empty description */ b.set(t.cover, o);
    frame('APIC', b);
  }
  const size = frames.reduce((n, f) => n + f.length, 0);
  const out = new Uint8Array(10 + size);
  out.set(ascii('ID3'), 0);
  out[3] = 3;
  out[4] = 0;
  out[5] = 0;
  out[6] = (size >> 21) & 127;
  out[7] = (size >> 14) & 127;
  out[8] = (size >> 7) & 127;
  out[9] = size & 127; // syncsafe
  let o = 10;
  for (const f of frames) {
    out.set(f, o);
    o += f.length;
  }
  return out;
}

/** MP3 (CBR, LAME). Input is dithered to 16-bit first. 44.1 or 48 kHz only. */
export async function encodeMp3(
  channels: Float32Array[],
  sampleRate: number,
  kbps: number,
  tags: Tags = {},
  onProgress?: (f: number) => void,
): Promise<Uint8Array> {
  const { Mp3Encoder } = await import('@breezystack/lamejs');
  const [l, r] = toInt16(channels.length > 1 ? channels : [channels[0]!, channels[0]!], true);
  const enc = new Mp3Encoder(2, sampleRate, kbps);
  const parts: Uint8Array[] = [id3(tags)];
  const step = 1152 * 64;
  for (let i = 0; i < l!.length; i += step) {
    const b = enc.encodeBuffer(l!.subarray(i, i + step), r!.subarray(i, i + step));
    if (b.length) parts.push(new Uint8Array(b));
    onProgress?.(Math.min(1, (i + step) / l!.length));
    if ((i / step) % 8 === 7) await new Promise((res) => setTimeout(res, 0)); // keep the page responsive
  }
  parts.push(new Uint8Array(enc.flush()));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
