/**
 * The PADLAB sound library manifest. Written by tools/soundlib/build.ts, read by the app (packages/engine)
 * and — later — the native app, so both play the same sounds.
 */
export const LIBRARY_FORMAT = 1;
/** John's cap on the whole downloadable library (decision, W04). */
export const LIBRARY_BUDGET_BYTES = 350 * 1024 * 1024;

export type Family =
  | 'piano'
  | 'chromatic'
  | 'organ'
  | 'guitar'
  | 'bass'
  | 'strings'
  | 'ensemble'
  | 'brass'
  | 'reed'
  | 'pipe'
  | 'lead'
  | 'pad'
  | 'fx'
  | 'ethnic'
  | 'percussive'
  | 'sfx'
  | 'drums';

export interface Envelope {
  attack: number;
  decay: number;
  sustain: number;
  release: number;
}

export interface Zone {
  /** Index into the instrument's samples. */
  s: number;
  lokey: number;
  hikey: number;
  root: number;
  lovel: number;
  hivel: number;
  /** Round robin: this zone plays on pass rr of rrCount (1-based). */
  rr: number;
  rrCount: number;
  trigger: 'attack' | 'release';
  tune: number; // cents
  gainDb: number;
  pan: number; // −1…1
  loopStart?: number;
  loopEnd?: number; // frames at 48 kHz
  /** Choke: a note in group `offBy` silences voices of this zone's `group` (closed hat chokes open hat). */
  group?: number;
  offBy?: number;
}

export interface SampleRef {
  pack: number;
  offset: number;
  bytes: number;
  frames: number;
  channels: 1 | 2;
}

export interface InstrumentEntry {
  id: string;
  name: string;
  family: Family;
  /** GM programs (1-based) this instrument answers to; drum kits use [] and `kit`. */
  gm: number[];
  kit?: number;
  /** PADLAB drums: the GM drum note this one-shot sound is (picking it sets the track's kit piece). */
  piece?: number;
  source: string;
  license: 'CC0-1.0' | 'CC-BY-3.0' | 'CC-BY-4.0' | 'Public Domain';
  credit: string;
  envelope: Envelope;
  /** Velocity → gain curve exponent (1 = linear amplitude, 2 = SFZ-like). */
  velCurve: number;
  packs: { file: string; bytes: number }[];
  samples: SampleRef[];
  zones: Zone[];
  /** Memory once decoded (16-bit, 48 kHz) — what the engine must hold while the instrument is loaded. */
  ramBytes: number;
}

export interface Manifest {
  format: number;
  built: string;
  budgetBytes: number;
  totalBytes: number;
  instruments: InstrumentEntry[];
}
