/**
 * Sound library client (W04): reads manifest.json, downloads an instrument's packs once (kept in the browser's
 * Cache Storage so it works offline), decodes the Opus samples and hands them to the engine.
 */
import type { InstrumentEntry, Manifest } from '@padlab/soundlib';
import type { Instrument } from '@padlab/model';

const CACHE_NAME = 'padlab-sounds-v1';

export interface DecodedInstrument {
  entry: InstrumentEntry;
  /** Every sample's 16-bit interleaved PCM at the engine's sample rate, back to back in one buffer. */
  pcm: Int16Array;
  /** Where each manifest sample sits in `pcm` (offset in 16-bit values). */
  samples: { offset: number; frames: number; channels: number }[];
  /** Engine rate ÷ 48 kHz — loop points in the manifest are at 48 kHz. */
  rateRatio: number;
}

const DECODED_DIR = 'sound-cache';

export type Progress = (loadedBytes: number, totalBytes: number) => void;

export class SoundLibrary {
  manifest: Manifest | null = null;

  constructor(readonly baseUrl: string) {}

  async loadManifest(): Promise<Manifest | null> {
    if (this.manifest) return this.manifest;
    try {
      const res = await fetch(new URL('manifest.json', this.baseUrl), { cache: 'no-cache' });
      if (!res.ok) return null;
      this.manifest = (await res.json()) as Manifest;
      return this.manifest;
    } catch {
      return null;
    }
  }

  get(id: string): InstrumentEntry | undefined {
    return this.manifest?.instruments.find((i) => i.id === id);
  }

  /** The library instrument for a track's instrument setting, if the library has one. */
  forInstrument(inst: Instrument): InstrumentEntry | undefined {
    const list = this.manifest?.instruments ?? [];
    if (inst.type === 'sampler') return list.find((i) => i.id === inst.id);
    if (inst.id === 'gm-perc') return list.find((i) => i.kit === 1);
    if (inst.type === 'kit') {
      const kit = Number(/^kit(\d+)/.exec(inst.id)?.[1] ?? 1);
      // Kit 4 (brushes) has no free recordings yet: it falls back to Kit 1.
      return list.find((i) => i.kit === kit) ?? (kit === 2 ? undefined : list.find((i) => i.kit === 1));
    }
    if (inst.type === 'gm' && inst.id === 'gm') return list.find((i) => i.gm.includes(inst.program ?? 1));
    return undefined;
  }

  downloadBytes(entry: InstrumentEntry): number {
    return entry.packs.reduce((n, p) => n + p.bytes, 0);
  }

  private async fetchPack(file: string, onBytes: (n: number) => void): Promise<ArrayBuffer> {
    const url = new URL(file, this.baseUrl);
    url.searchParams.set('v', this.manifest?.built ?? '0');
    const cache = 'caches' in globalThis ? await caches.open(CACHE_NAME) : null;
    const hit = await cache?.match(url);
    if (hit) {
      const b = await hit.arrayBuffer();
      onBytes(b.byteLength);
      return b;
    }
    const res = await fetch(url);
    if (!res.ok || !res.body) throw new Error(`Could not download ${file} (${res.status}).`);
    const reader = res.body.getReader();
    const parts: Uint8Array[] = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      got += value.byteLength;
      onBytes(value.byteLength);
    }
    const out = new Uint8Array(got);
    let o = 0;
    for (const p of parts) {
      out.set(p, o);
      o += p.byteLength;
    }
    await cache?.put(
      url,
      new Response(out.slice().buffer, { headers: { 'Content-Type': 'application/octet-stream' } }),
    );
    return out.buffer;
  }

  /**
   * Downloads (or reads from the offline cache) and decodes every sample of an instrument.
   * Decoded audio is also kept in the browser's private storage, so the next load skips decoding entirely
   * (decoding is most of the wait: about 3.5 s for the grand piano).
   */
  async decode(
    entry: InstrumentEntry,
    ctx: BaseAudioContext,
    onProgress?: Progress,
  ): Promise<DecodedInstrument> {
    const rateRatio = ctx.sampleRate / 48000;
    const key = `${entry.id}-${(this.manifest?.built ?? '0').replace(/\W/g, '')}-${ctx.sampleRate}`;
    const cached = await readDecoded(key);
    if (cached) {
      const total = this.downloadBytes(entry);
      onProgress?.(total, total);
      return { entry, ...cached, rateRatio };
    }

    const total = this.downloadBytes(entry);
    let loaded = 0;
    const packs = await Promise.all(
      entry.packs.map((p) =>
        this.fetchPack(p.file, (n) => {
          loaded += n;
          onProgress?.(Math.min(loaded, total), total);
        }),
      ),
    );
    const buffers = await Promise.all(
      entry.samples.map((s) => ctx.decodeAudioData(packs[s.pack]!.slice(s.offset, s.offset + s.bytes))),
    );
    const samples: DecodedInstrument['samples'] = [];
    let size = 0;
    for (const a of buffers) {
      const ch = Math.min(2, a.numberOfChannels);
      samples.push({ offset: size, frames: a.length, channels: ch });
      size += a.length * ch;
    }
    const pcm = new Int16Array(size);
    buffers.forEach((a, k) => {
      const { offset, frames, channels: ch } = samples[k]!;
      for (let c = 0; c < ch; c++) {
        const src = a.getChannelData(c);
        for (let i = 0, j = offset + c; i < frames; i++, j += ch) {
          const v = src[i]!;
          pcm[j] = v >= 1 ? 32767 : v <= -1 ? -32768 : (v * 32767) | 0;
        }
      }
    });
    // Save before returning: the engine takes ownership of this buffer when the instrument is loaded.
    await writeDecoded(key, pcm, samples);
    return { entry, pcm, samples, rateRatio };
  }
}

async function decodedDir(): Promise<FileSystemDirectoryHandle | null> {
  try {
    return await (await navigator.storage.getDirectory()).getDirectoryHandle(DECODED_DIR, { create: true });
  } catch {
    return null;
  }
}

async function readDecoded(key: string): Promise<Pick<DecodedInstrument, 'pcm' | 'samples'> | null> {
  const dir = await decodedDir();
  if (!dir) return null;
  try {
    const head = JSON.parse(
      await (await (await dir.getFileHandle(`${key}.json`)).getFile()).text(),
    ) as DecodedInstrument['samples'];
    const file = await (await dir.getFileHandle(`${key}.pcm`)).getFile();
    const last = head[head.length - 1];
    const expected = last ? (last.offset + last.frames * last.channels) * 2 : 0;
    if (!expected || file.size !== expected) return null; // incomplete or damaged: decode again
    return { pcm: new Int16Array(await file.arrayBuffer()), samples: head };
  } catch {
    return null;
  }
}

async function writeDecoded(key: string, pcm: Int16Array, samples: DecodedInstrument['samples']) {
  const dir = await decodedDir();
  if (!dir) return;
  try {
    // Remove older decodes of the same instrument (a different library build or sample rate).
    const id = key.slice(0, key.lastIndexOf('-', key.lastIndexOf('-') - 1));
    for await (const name of (dir as unknown as { keys(): AsyncIterable<string> }).keys())
      if (name.startsWith(`${id}-`) && !name.startsWith(key)) await dir.removeEntry(name);
    const w = await (await dir.getFileHandle(`${key}.pcm`, { create: true })).createWritable();
    await w.write(pcm as unknown as BufferSource);
    await w.close();
    // The header is written last, so a half-written cache is never used.
    const h = await (await dir.getFileHandle(`${key}.json`, { create: true })).createWritable();
    await h.write(JSON.stringify(samples));
    await h.close();
  } catch {
    /* storage full or unavailable: decode again next time */
  }
}

/** The engine's binary instrument definition (layout in packages/dsp/src/engine/sampler.h). */
export function instrumentDefinition(d: DecodedInstrument, firstSample: number): ArrayBuffer {
  const e = d.entry;
  const buf = new ArrayBuffer((7 + e.zones.length * 16) * 4);
  const u = new Uint32Array(buf),
    f = new Float32Array(buf);
  f[0] = e.envelope.attack;
  f[1] = e.envelope.decay;
  f[2] = e.envelope.sustain;
  f[3] = e.envelope.release;
  f[4] = e.velCurve;
  u[5] = e.kit || e.piece ? 1 : 0; // drum kits and PADLAB drums are one-shot
  u[6] = e.zones.length;
  e.zones.forEach((z, i) => {
    const w = 7 + i * 16;
    u[w] = firstSample + z.s;
    u[w + 1] = z.lokey;
    u[w + 2] = z.hikey;
    u[w + 3] = z.root;
    u[w + 4] = z.lovel;
    u[w + 5] = z.hivel;
    u[w + 6] = z.rr;
    u[w + 7] = z.rrCount;
    u[w + 8] = z.trigger === 'release' ? 1 : 0;
    u[w + 9] = z.group === undefined ? 0 : z.group + 1;
    u[w + 10] = z.offBy === undefined ? 0 : z.offBy + 1;
    f[w + 11] = z.tune;
    f[w + 12] = z.gainDb;
    f[w + 13] = z.pan;
    const frames = d.samples[z.s]?.frames ?? 0;
    if (z.loopStart !== undefined && z.loopEnd !== undefined) {
      u[w + 14] = Math.round(z.loopStart * d.rateRatio);
      u[w + 15] = Math.min(frames - 2, Math.round(z.loopEnd * d.rateRatio));
    }
  });
  return buf;
}
