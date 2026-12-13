/**
 * Renders a short demo of each library instrument through the real PADLAB engine (padlab_dsp.wasm) to WAV files
 * in sound-library/audition/, so instruments can be checked by ear without opening the app.
 *   pnpm soundlib:audition [id …]
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Manifest } from '@padlab/soundlib';
import { instrumentDefinition, type DecodedInstrument } from '../../packages/engine/src/library';
import { buildSnapshot } from '../../packages/engine/src/snapshot';
import { newSong } from '../../packages/model/src';

const ROOT = resolve(import.meta.dirname, '../..');
const LIB = join(ROOT, 'sound-library');
const SR = 48000;
const manifest = JSON.parse(readFileSync(join(LIB, 'manifest.json'), 'utf8')) as Manifest;
const only = process.argv.slice(2);

interface Dsp {
  memory: WebAssembly.Memory;
  _initialize?: () => void;
  pd_init(sr: number): void;
  pd_alloc(n: number): number;
  pd_set_sample(i: number, p: number, f: number, c: number): void;
  pd_load_instrument(id: number, p: number, n: number): number;
  pd_snapshot_buffer(): number;
  pd_load_snapshot(n: number): number;
  pd_note_on(t: number, p: number, v: number): void;
  pd_note_off(t: number, p: number): void;
  pd_process(n: number): number;
  pd_out_left(): number;
  pd_out_right(): number;
}

/** A one-track song playing the instrument, as the app's own snapshot (the engine's current layout). */
function snapshotFor(e: Manifest['instruments'][number], slot: number): Uint8Array {
  const song = newSong();
  song.tracks = [
    { ...song.tracks[0]!, instrument: { type: 'sampler', id: e.id }, pitched: !(e.kit || e.piece) },
  ];
  song.blocks[0]!.parts = [];
  return new Uint8Array(buildSnapshot(song, { sampleRate: SR, resolve: () => slot }));
}

function wav(L: Float32Array, R: Float32Array): Buffer {
  const n = L.length,
    b = Buffer.alloc(44 + n * 4);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + n * 4, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(2, 22);
  b.writeUInt32LE(SR, 24);
  b.writeUInt32LE(SR * 4, 28);
  b.writeUInt16LE(4, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(L[i]! * 32767))), 44 + i * 4);
    b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(R[i]! * 32767))), 46 + i * 4);
  }
  return b;
}

const wasm = readFileSync(join(ROOT, 'apps/web/public/dsp/padlab_dsp.wasm'));
mkdirSync(join(LIB, 'audition'), { recursive: true });
for (const e of manifest.instruments.filter((i) => !only.length || only.includes(i.id))) {
  const stubs = new Proxy({}, { get: () => () => 0 }); // as the worklet does: some builds import WASI
  const ex = new WebAssembly.Instance(new WebAssembly.Module(wasm), {
    wasi_snapshot_preview1: stubs,
    env: stubs,
  }).exports as unknown as Dsp;
  ex._initialize?.();
  ex.pd_init(SR);
  const packs = e.packs.map((p) => readFileSync(join(LIB, p.file)));
  const samples = e.samples.map((s) => {
    const opus = packs[s.pack]!.subarray(s.offset, s.offset + s.bytes);
    const raw = execFileSync(
      'ffmpeg',
      ['-v', 'error', '-i', '-', '-ar', String(SR), '-ac', String(s.channels), '-f', 's16le', '-'],
      { input: opus, maxBuffer: 1 << 28 },
    );
    const data = new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
    return { data, frames: data.length / s.channels, channels: s.channels };
  });
  let size = 0;
  const table = samples.map((s) => {
    const t = { offset: size, frames: s.frames, channels: s.channels };
    size += s.data.length;
    return t;
  });
  const pcm = new Int16Array(size);
  samples.forEach((s, i) => pcm.set(s.data, table[i]!.offset));
  const decoded: DecodedInstrument = { entry: e, pcm, samples: table, rateRatio: 1 };
  const base = ex.pd_alloc(pcm.byteLength);
  new Int16Array(ex.memory.buffer, base, pcm.length).set(pcm);
  table.forEach((t, i) => ex.pd_set_sample(i, base + t.offset * 2, t.frames, t.channels));
  const def = new Uint8Array(instrumentDefinition(decoded, 0));
  const dp = ex.pd_alloc(def.length);
  new Uint8Array(ex.memory.buffer, dp, def.length).set(def);
  if (!ex.pd_load_instrument(1, dp, def.length)) throw new Error(`${e.id}: engine rejected the instrument`);
  const snap = snapshotFor(e, 1);
  new Uint8Array(ex.memory.buffer, ex.pd_snapshot_buffer(), snap.length).set(snap);
  if (!ex.pd_load_snapshot(snap.length)) throw new Error(`${e.id}: engine rejected the song snapshot`);

  // Drums: a groove of the kit's notes; a PADLAB drum: four hits, soft to hard; pitched: a soft-to-loud scale then a chord.
  const events: [number, 'on' | 'off', number, number][] = [];
  if (e.piece) [0.25, 0.5, 0.75, 1].forEach((v, i) => events.push([i * 0.7, 'on', e.piece!, v]));
  else if (e.kit) {
    const notes = [...new Set(e.zones.map((z) => z.lokey))];
    notes.forEach((n, i) => events.push([i * 0.35, 'on', n, 0.8]));
  } else {
    const keys = [...new Set(e.zones.map((z) => z.root))].sort((a, b) => a - b);
    const mid = keys[Math.floor(keys.length / 2)] ?? 60;
    [0, 2, 4, 5, 7, 9, 11, 12].forEach((d, i) => {
      events.push([i * 0.4, 'on', mid + d, 0.25 + i * 0.1]);
      events.push([i * 0.4 + 0.35, 'off', mid + d, 0]);
    });
    [0, 4, 7, 12].forEach((d) => {
      events.push([3.4, 'on', mid - 12 + d, 0.8]);
      events.push([5.4, 'off', mid - 12 + d, 0]);
    });
  }
  events.sort((a, b) => a[0] - b[0]);
  const secs = (events.at(-1)?.[0] ?? 0) + 2.5,
    total = Math.ceil((secs * SR) / 128) * 128;
  const L = new Float32Array(total),
    R = new Float32Array(total);
  let ev = 0;
  for (let pos = 0; pos < total; pos += 128) {
    while (ev < events.length && events[ev]![0] * SR <= pos) {
      const [, k, n, v] = events[ev++]!;
      if (k === 'on') ex.pd_note_on(0, n, v);
      else ex.pd_note_off(0, n);
    }
    ex.pd_process(128);
    L.set(new Float32Array(ex.memory.buffer, ex.pd_out_left(), 128), pos);
    R.set(new Float32Array(ex.memory.buffer, ex.pd_out_right(), 128), pos);
  }
  let peak = 0;
  for (let i = 0; i < total; i++) peak = Math.max(peak, Math.abs(L[i]!), Math.abs(R[i]!));
  writeFileSync(join(LIB, 'audition', `${e.id}.wav`), wav(L, R));
  console.log(
    `♪ ${e.id.padEnd(16)} ${secs.toFixed(1)} s, peak ${(20 * Math.log10(peak || 1e-9)).toFixed(1)} dBFS`,
  );
  if (peak < 1e-4) throw new Error(`${e.id}: the render is silent`); // this tool once made silence for months
}
