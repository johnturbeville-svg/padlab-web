/** Messages between the main thread (bridge) and the audio thread (worklet). */
export type ToEngine =
  | { type: 'snapshot'; bytes: ArrayBuffer }
  | { type: 'play'; mode: 'block' | 'song'; block: number; startTick: number; countIn: boolean }
  | { type: 'stop' }
  | { type: 'block'; block: number }
  | { type: 'loop'; on: boolean; startBar: number; endBar: number }
  | { type: 'metronome'; on: boolean }
  /** FINISH listening checks (live only): 1 MONO CHECK, 2 SMALL SPEAKER, 4 MIX ONLY. */
  | { type: 'monitor'; flags: number }
  | { type: 'resetLoudness' }
  | { type: 'noteOn'; track: number; pitch: number; velocity: number }
  | { type: 'noteOff'; track: number; pitch: number }
  /** LIVE PADS Note Repeat / ARP: slot 0–7 plays `pitches` in turn (all at once with `chord`) every `rateTicks`. */
  | {
      type: 'repeat';
      slot: number;
      track: number;
      velocity: number;
      rateTicks: number;
      pitches: number[];
      chord: boolean;
      gate: number;
    }
  | { type: 'repeatStop'; slot: number }
  | {
      type: 'instrument';
      slot: number;
      firstSample: number;
      /** All samples back to back (16-bit); `samples` gives each one's offset in 16-bit values. */
      pcm: ArrayBuffer;
      samples: { offset: number; frames: number; channels: number }[];
      def: ArrayBuffer;
    }
  | { type: 'unloadInstrument'; slot: number }
  | { type: 'ping'; id: number }
  /** One decoded audio file for ARRANGE audio clips. */
  | { type: 'sample'; slot: number; pcm: ArrayBuffer; frames: number; channels: number };

export type FromEngine =
  | { type: 'ready'; mode: 'wasm' | 'fallback'; version?: number; reason?: string }
  | { type: 'status'; data: Float32Array }
  | { type: 'instrumentLoaded'; slot: number; ok: boolean }
  | { type: 'sampleLoaded'; slot: number; ok: boolean }
  | { type: 'pong'; id: number }
  | { type: 'error'; message: string };

export interface ProcessorOptions {
  wasm?: ArrayBuffer;
  status?: SharedArrayBuffer;
}

/** Status layout — mirrors StatusIndex in packages/dsp/src/engine/engine.h. */
export const ST = {
  playing: 0,
  mode: 1,
  songTick: 2,
  bar: 3,
  beat: 4,
  step: 5,
  countIn: 6,
  sampleRate: 7,
  masterPeakL: 8,
  masterPeakR: 9,
  masterRms: 10,
  truePeak: 11,
  lufsM: 12,
  lufsS: 13,
  lufsI: 14,
  blockIndex: 15,
  tracks: 32,
  /** Peaks of the drums bus, return A, return B, then user buses 1–8. */
  buses: 32 + 64 * 2,
  /** Notes REPEAT / ARP fired: count, then a ring of 16 × [track, pitch, song tick or −1]. */
  live: 32 + 64 * 2 + 12,
  liveRing: 16,
  size: 32 + 64 * 2 + 12 + 1 + 16 * 3,
} as const;
