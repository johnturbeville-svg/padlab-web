// The main-thread side: owns the AudioContext, loads padlab_dsp.wasm and talks to the worklet.
import processorUrl from './worklet/padlab-processor.ts?worker&url';
import type { Song } from '@padlab/model';
import { ST, type FromEngine, type ToEngine } from './protocol';
import { buildSnapshot, type SnapshotOptions } from './snapshot';
import { instrumentDefinition, type DecodedInstrument } from './library';

export interface EngineInfo {
  mode: 'wasm' | 'fallback';
  version?: number;
  reason?: string;
  /** Output latency in milliseconds (base + output), as reported by the browser. */
  latencyMs: number;
  sampleRate: number;
  crossOriginIsolated: boolean;
  sharedStatus: boolean;
}

/** One reading of the engine's status (read once per screen refresh). */
export interface EngineStatus {
  playing: boolean;
  mode: 'block' | 'song';
  songTick: number;
  bar: number;
  beat: number;
  step: number;
  /** 4-3-2-1 during count-in, else 0. */
  countIn: number;
  masterPeakDb: number;
  truePeakDb: number;
  lufsM: number;
  lufsS: number;
  lufsI: number;
  trackPeak(trackIndex: number): number;
  /** 0 drums bus, 1 return A, 2 return B, 3 + k user bus k (linear peak). */
  busPeak(i: number): number;
  /** Linear master peak, and per side. */
  masterPeak: number;
  masterPeakL: number;
  masterPeakR: number;
  /** Linear master RMS (both sides). */
  masterRms: number;
  /** How many notes REPEAT / ARP have fired so far, and the k-th of them (kept for the last 16). */
  liveCount: number;
  liveFired(k: number): { track: number; pitch: number; tick: number } | undefined;
}

export interface RepeatOptions {
  track: number;
  /** Played in turn (all at once with `chord`); 1 pitch = Note Repeat. Up to 32. */
  pitches: number[];
  rateTicks: number;
  velocity?: number;
  chord?: boolean;
  /** Note length as a part of the step, 0–1. */
  gate?: number;
}

/** The master output, left and right, for spectrum / scope meters (live engine only). */
export interface MasterAnalysers {
  left: AnalyserNode;
  right: AnalyserNode;
}

export interface PlayOptions {
  mode: 'block' | 'song';
  block: number;
  startTick?: number;
  countIn?: boolean;
}

export interface Engine {
  readonly context: BaseAudioContext;
  readonly info: EngineInfo;
  /** Sends the song; `resolve` says which tracks play a loaded library instrument (engine slot). */
  setSong(song: Song, opts?: SnapshotOptions): void;
  /** Hands a decoded library instrument to the engine; resolves with its engine slot. */
  loadInstrument(d: DecodedInstrument): Promise<number>;
  /** Hands decoded audio (16-bit interleaved) to the engine for ARRANGE audio clips; resolves with its sample slot. */
  loadAudio(pcm: Int16Array, frames: number, channels: number): Promise<number>;
  /** Resolves once the engine has handled every message sent so far (use before an offline render starts). */
  flush(): Promise<void>;
  play(opts: PlayOptions): void;
  stop(): void;
  setBlock(index: number): void;
  setLoop(on: boolean, startBar: number, endBar: number): void;
  setMetronome(on: boolean): void;
  resetLoudness(): void;
  noteOn(track: number, pitch: number, velocity?: number): void;
  noteOff(track: number, pitch: number): void;
  /** LIVE PADS Note Repeat / live ARP in engine slot 0–7 (engine-timed, on the beat while playing). */
  repeatStart(slot: number, o: RepeatOptions): void;
  repeatStop(slot: number): void;
  /** FINISH listening checks (never in EXPORT): 1 MONO CHECK, 2 SMALL SPEAKER, 4 MIX ONLY. */
  setMonitor(flags: number): void;
  status(): EngineStatus;
  /** Undefined for offline renders. */
  readonly analysers?: MasterAnalysers;
  onError(fn: (message: string) => void): void;
  close(): Promise<void>;
}

const toDb = (x: number) => (x > 1e-6 ? 20 * Math.log10(x) : -120);

/**
 * Starts the engine in an AudioWorklet. Pass an OfflineAudioContext to render faster than real time
 * (FINISH analysis, BOUNCE): load the song, play, then call context.startRendering().
 */
export async function createEngine(
  wasmUrl = '/dsp/padlab_dsp.wasm',
  offline?: OfflineAudioContext,
): Promise<Engine> {
  const context: BaseAudioContext = offline ?? new AudioContext({ latencyHint: 'interactive' });
  if (!offline) await (context as AudioContext).resume();
  await context.audioWorklet.addModule(processorUrl);

  let wasm: ArrayBuffer | undefined;
  try {
    const res = await fetch(wasmUrl);
    const type = res.headers.get('content-type') ?? '';
    if (res.ok && !type.includes('text/html')) wasm = await res.arrayBuffer();
  } catch {
    wasm = undefined;
  }

  const isolated = !offline && globalThis.crossOriginIsolated === true;
  const sharedBuf = isolated ? new SharedArrayBuffer(ST.size * 4) : undefined;
  let statusData: Float32Array<ArrayBufferLike> = sharedBuf
    ? new Float32Array(sharedBuf)
    : new Float32Array(ST.size);

  const node = new AudioWorkletNode(context, 'padlab-engine', {
    numberOfInputs: 0,
    numberOfOutputs: 1,
    outputChannelCount: [2],
    processorOptions: { wasm, status: sharedBuf },
  });
  node.connect(context.destination);
  // MIXER master meter styles read these (spectrum, scope, spectrogram); analysers cost nothing until read.
  let analysers: MasterAnalysers | undefined;
  if (!offline) {
    const split = context.createChannelSplitter(2);
    const mk = () => {
      const a = context.createAnalyser();
      a.fftSize = 4096;
      a.smoothingTimeConstant = 0.6;
      return a;
    };
    analysers = { left: mk(), right: mk() };
    node.connect(split);
    split.connect(analysers.left, 0);
    split.connect(analysers.right, 1);
  }

  const errorHandlers: Array<(m: string) => void> = [];
  const loadWaiters = new Map<number, (ok: boolean) => void>();
  const pongs = new Map<number, () => void>();
  let nextPing = 1;
  const ready = await new Promise<Extract<FromEngine, { type: 'ready' }>>((resolve) => {
    node.port.onmessage = (e: MessageEvent<FromEngine>) => {
      const m = e.data;
      if (m.type === 'ready') resolve(m);
      else if (m.type === 'status') statusData = m.data;
      else if (m.type === 'error') errorHandlers.forEach((h) => h(m.message));
      else if (m.type === 'pong') {
        pongs.get(m.id)?.();
        pongs.delete(m.id);
      } else if (m.type === 'instrumentLoaded' || m.type === 'sampleLoaded') {
        loadWaiters.get(m.slot)?.(m.ok);
        loadWaiters.delete(m.slot);
      }
    };
  });

  const info: EngineInfo = {
    mode: ready.mode,
    version: ready.version,
    reason: ready.reason,
    latencyMs: offline
      ? 0
      : Math.round(
          (((context as AudioContext).baseLatency || 0) + ((context as AudioContext).outputLatency || 0)) *
            1000,
        ),
    sampleRate: context.sampleRate,
    crossOriginIsolated: isolated,
    sharedStatus: !!sharedBuf,
  };
  const send = (m: ToEngine, transfer?: Transferable[]) => node.port.postMessage(m, transfer ?? []);
  const slots = new Map<string, number>();
  let nextSample = 0;
  let nextAudio = 12288; // sample slots from here up hold audio files (sampler.h kMaxSamples = 16384)

  return {
    context,
    info,
    analysers,
    setSong(song, opts) {
      const bytes = buildSnapshot(song, { sampleRate: context.sampleRate, ...opts });
      send({ type: 'snapshot', bytes }, [bytes]);
    },
    flush() {
      const id = nextPing++;
      return new Promise<void>((resolve) => {
        pongs.set(id, resolve);
        send({ type: 'ping', id });
      });
    },
    loadAudio(pcm, frames, channels) {
      const slot = nextAudio++;
      const buf = (
        pcm.byteOffset === 0 && pcm.byteLength === pcm.buffer.byteLength ? pcm.buffer : pcm.slice().buffer
      ) as ArrayBuffer;
      return new Promise<number>((resolve, reject) => {
        loadWaiters.set(slot, (ok) =>
          ok ? resolve(slot) : reject(new Error('Not enough memory for this audio file.')),
        );
        send({ type: 'sample', slot, pcm: buf, frames, channels }, [buf]);
      });
    },
    loadInstrument(d) {
      const id = d.entry.id;
      const slot = slots.get(id) ?? slots.size + 1; // slot 0 is never used
      slots.set(id, slot);
      const firstSample = nextSample;
      nextSample += d.samples.length;
      const def = instrumentDefinition(d, firstSample);
      // Copy if the PCM is a view on a larger buffer, so exactly the instrument's bytes are transferred.
      const pcm = (
        d.pcm.byteOffset === 0 && d.pcm.byteLength === d.pcm.buffer.byteLength
          ? d.pcm.buffer
          : d.pcm.slice().buffer
      ) as ArrayBuffer;
      return new Promise<number>((resolve, reject) => {
        loadWaiters.set(slot, (ok) =>
          ok ? resolve(slot) : reject(new Error(`The engine could not load ${d.entry.name}.`)),
        );
        send({ type: 'instrument', slot, firstSample, pcm, samples: d.samples, def }, [def, pcm]);
      });
    },
    play({ mode, block, startTick = 0, countIn = false }) {
      if (!offline) void (context as AudioContext).resume();
      send({ type: 'play', mode, block, startTick, countIn });
    },
    stop: () => send({ type: 'stop' }),
    setBlock: (block) => send({ type: 'block', block }),
    setLoop: (on, startBar, endBar) => send({ type: 'loop', on, startBar, endBar }),
    setMetronome: (on) => send({ type: 'metronome', on }),
    resetLoudness: () => send({ type: 'resetLoudness' }),
    noteOn: (track, pitch, velocity = 1) => send({ type: 'noteOn', track, pitch, velocity }),
    noteOff: (track, pitch) => send({ type: 'noteOff', track, pitch }),
    repeatStart: (slot, o) =>
      send({
        type: 'repeat',
        slot,
        track: o.track,
        velocity: o.velocity ?? 0.8,
        rateTicks: o.rateTicks,
        pitches: o.pitches,
        chord: !!o.chord,
        gate: o.gate ?? 0.5,
      }),
    repeatStop: (slot) => send({ type: 'repeatStop', slot }),
    setMonitor: (flags) => send({ type: 'monitor', flags }),
    status() {
      const s = statusData;
      return {
        playing: s[ST.playing] === 1,
        mode: s[ST.mode] === 1 ? 'song' : 'block',
        songTick: s[ST.songTick]!,
        bar: s[ST.bar]!,
        beat: s[ST.beat]!,
        step: s[ST.step]!,
        countIn: s[ST.countIn]!,
        masterPeakDb: toDb(Math.max(s[ST.masterPeakL]!, s[ST.masterPeakR]!)),
        truePeakDb: s[ST.truePeak]!,
        lufsM: s[ST.lufsM]!,
        lufsS: s[ST.lufsS]!,
        lufsI: s[ST.lufsI]!,
        trackPeak: (i) => s[ST.tracks + i * 2] ?? 0,
        busPeak: (i) => s[ST.buses + i] ?? 0,
        masterPeak: Math.max(s[ST.masterPeakL]!, s[ST.masterPeakR]!),
        masterPeakL: s[ST.masterPeakL]!,
        masterPeakR: s[ST.masterPeakR]!,
        masterRms: s[ST.masterRms]!,
        liveCount: s[ST.live]!,
        liveFired(k) {
          const n = s[ST.live]!;
          if (k < 0 || k >= n || k < n - ST.liveRing) return undefined;
          const at = ST.live + 1 + (k % ST.liveRing) * 3;
          return { track: s[at]!, pitch: s[at + 1]!, tick: s[at + 2]! };
        },
      };
    },
    onError: (fn) => {
      errorHandlers.push(fn);
    },
    close: () => (offline ? Promise.resolve() : (context as AudioContext).close()),
  };
}
