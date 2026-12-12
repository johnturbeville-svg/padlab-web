// The audio-thread side of PADLAB.Web. Runs padlab_dsp.wasm (the C++ engine) inside an AudioWorklet.
// Rules: never allocate, lock or touch storage inside process().
import { ST, type FromEngine, type ProcessorOptions, type ToEngine } from '../protocol';

interface DspExports {
  memory: WebAssembly.Memory;
  _initialize?: () => void;
  pd_version(): number;
  pd_init(sampleRate: number): void;
  pd_snapshot_buffer(): number;
  pd_snapshot_capacity(): number;
  pd_load_snapshot(bytes: number): number;
  pd_play(mode: number, block: number, startTick: number, countIn: number): void;
  pd_stop(): void;
  pd_set_block(block: number): void;
  pd_set_loop(on: number, startBar: number, endBar: number): void;
  pd_set_metronome(on: number): void;
  pd_set_monitor(flags: number): void;
  pd_reset_loudness(): void;
  pd_note_on(track: number, pitch: number, vel: number): void;
  pd_note_off(track: number, pitch: number): void;
  pd_repeat_pitch(slot: number, index: number, pitch: number): void;
  pd_repeat_start(
    slot: number,
    track: number,
    vel01: number,
    rateTicks: number,
    steps: number,
    chord: number,
    gate: number,
  ): void;
  pd_repeat_stop(slot: number): void;
  pd_process(frames: number): number;
  pd_out_left(): number;
  pd_out_right(): number;
  pd_status(): number;
  pd_alloc(bytes: number): number;
  pd_free(ptr: number): void;
  pd_set_sample(index: number, ptr: number, frames: number, channels: number): void;
  pd_load_instrument(slot: number, ptr: number, bytes: number): number;
  pd_unload_instrument(slot: number): void;
}

const wasiStubs = new Proxy({}, { get: () => () => 0 });
/** Song tick of the block just played (−1 when no song is playing): the recorder stamps its input with it. */
let songTickNow = -1;
const STATUS_EVERY = 4; // ~10 ms at 48 kHz when no shared memory

class PadlabProcessor extends AudioWorkletProcessor {
  private dsp: DspExports | null = null;
  private left: Float32Array | null = null;
  private right: Float32Array | null = null;
  private status: Float32Array | null = null;
  private shared: Float32Array | null = null;
  private copy = new Float32Array(ST.size);
  private blocks = 0;
  private queue: ToEngine[] = [];
  private viewsOf: ArrayBuffer | null = null;
  /** Memory blocks holding each loaded instrument's samples, so they can be freed on unload. */
  private slotMemory = new Map<number, number[]>();

  constructor(options?: { processorOptions?: ProcessorOptions }) {
    super();
    const po = options?.processorOptions;
    if (po?.status) this.shared = new Float32Array(po.status);
    this.port.onmessage = (e: MessageEvent<ToEngine>) => {
      if (!this.dsp) {
        this.queue.push(e.data);
        return;
      }
      try {
        this.handle(e.data);
      } catch (err) {
        this.post({ type: 'error', message: `Engine: ${String(err)}` });
        if (e.data.type === 'instrument')
          this.post({ type: 'instrumentLoaded', slot: e.data.slot, ok: false });
      }
    };
    if (!po?.wasm) {
      this.post({ type: 'ready', mode: 'fallback', reason: 'padlab_dsp.wasm not built yet' });
      return;
    }
    WebAssembly.instantiate(po.wasm, { wasi_snapshot_preview1: wasiStubs, env: wasiStubs })
      .then(({ instance }) => {
        const ex = instance.exports as unknown as DspExports;
        ex._initialize?.();
        ex.pd_init(sampleRate);
        // Memory never grows (ALLOW_MEMORY_GROWTH=0), so these views stay valid.
        this.dsp = ex;
        this.refreshViews();
        this.queue.forEach((m) => this.handle(m));
        this.queue = [];
        this.post({ type: 'ready', mode: 'wasm', version: ex.pd_version() });
      })
      .catch((err: unknown) => this.post({ type: 'ready', mode: 'fallback', reason: String(err) }));
  }

  private post(msg: FromEngine) {
    this.port.postMessage(msg);
  }

  /** Memory can grow while instruments load; typed-array views must then be re-made. */
  private refreshViews() {
    const d = this.dsp!;
    if (this.viewsOf === d.memory.buffer) return;
    this.left = new Float32Array(d.memory.buffer, d.pd_out_left(), 1024);
    this.right = new Float32Array(d.memory.buffer, d.pd_out_right(), 1024);
    this.status = new Float32Array(d.memory.buffer, d.pd_status(), ST.size);
    this.viewsOf = d.memory.buffer as ArrayBuffer;
  }

  private loadInstrument(m: Extract<ToEngine, { type: 'instrument' }>) {
    const d = this.dsp!;
    this.unload(m.slot);
    // One block holds the whole instrument; samples point into it.
    const blocks: number[] = [];
    const base = d.pd_alloc(m.pcm.byteLength);
    if (base) {
      new Uint8Array(d.memory.buffer, base, m.pcm.byteLength).set(new Uint8Array(m.pcm));
      m.samples.forEach((s, i) =>
        d.pd_set_sample(m.firstSample + i, base + s.offset * 2, s.frames, s.channels),
      );
      blocks.push(base);
    }
    const defPtr = d.pd_alloc(m.def.byteLength);
    new Uint8Array(d.memory.buffer, defPtr, m.def.byteLength).set(new Uint8Array(m.def));
    const ok = d.pd_load_instrument(m.slot, defPtr, m.def.byteLength) === 1;
    d.pd_free(defPtr);
    this.slotMemory.set(m.slot, blocks);
    this.refreshViews();
    this.post({ type: 'instrumentLoaded', slot: m.slot, ok });
  }

  private unload(slot: number) {
    const d = this.dsp!;
    const blocks = this.slotMemory.get(slot);
    if (!blocks) return;
    d.pd_unload_instrument(slot);
    blocks.forEach((p) => d.pd_free(p));
    this.slotMemory.delete(slot);
  }

  private handle(m: ToEngine) {
    const d = this.dsp;
    if (!d) return;
    switch (m.type) {
      case 'snapshot': {
        const bytes = new Uint8Array(m.bytes);
        if (bytes.length > d.pd_snapshot_capacity()) {
          this.post({ type: 'error', message: 'Song too large for the engine.' });
          return;
        }
        new Uint8Array(d.memory.buffer, d.pd_snapshot_buffer(), bytes.length).set(bytes);
        if (!d.pd_load_snapshot(bytes.length))
          this.post({ type: 'error', message: 'The engine rejected the song snapshot.' });
        return;
      }
      case 'play':
        d.pd_play(m.mode === 'song' ? 1 : 0, m.block, m.startTick, m.countIn ? 1 : 0);
        return;
      case 'stop':
        d.pd_stop();
        return;
      case 'block':
        d.pd_set_block(m.block);
        return;
      case 'loop':
        d.pd_set_loop(m.on ? 1 : 0, m.startBar, m.endBar);
        return;
      case 'metronome':
        d.pd_set_metronome(m.on ? 1 : 0);
        return;
      case 'monitor':
        d.pd_set_monitor(m.flags);
        return;
      case 'resetLoudness':
        d.pd_reset_loudness();
        return;
      case 'noteOn':
        d.pd_note_on(m.track, m.pitch, m.velocity);
        return;
      case 'noteOff':
        d.pd_note_off(m.track, m.pitch);
        return;
      case 'repeat':
        m.pitches.slice(0, 32).forEach((p, i) => d.pd_repeat_pitch(m.slot, i, p));
        d.pd_repeat_start(
          m.slot,
          m.track,
          m.velocity,
          m.rateTicks,
          Math.min(32, m.pitches.length),
          m.chord ? 1 : 0,
          m.gate,
        );
        return;
      case 'repeatStop':
        d.pd_repeat_stop(m.slot);
        return;
      case 'instrument':
        this.loadInstrument(m);
        return;
      case 'unloadInstrument':
        this.unload(m.slot);
        return;
      case 'ping':
        this.post({ type: 'pong', id: m.id });
        return;
      case 'sample': {
        const ptr = d.pd_alloc(m.pcm.byteLength);
        if (ptr) {
          new Uint8Array(d.memory.buffer, ptr, m.pcm.byteLength).set(new Uint8Array(m.pcm));
          d.pd_set_sample(m.slot, ptr, m.frames, m.channels);
          this.refreshViews();
        }
        this.post({ type: 'sampleLoaded', slot: m.slot, ok: !!ptr });
        return;
      }
    }
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0];
    if (!out || out.length === 0) return true;
    const l = out[0]!,
      r = out[1] ?? out[0]!,
      n = l.length;
    if (!this.dsp || !this.left || !this.right || !this.status) return true; // silent until loaded
    // Wasm memory grows when instruments, audio or effects are loaded; views over the old buffer go empty.
    if (this.left.buffer !== this.dsp.memory.buffer) this.refreshViews();
    if (this.dsp.pd_process(n) === 0) {
      if (this.left.buffer !== this.dsp.memory.buffer) this.refreshViews();
      l.set(this.left.subarray(0, n));
      r.set(this.right.subarray(0, n));
    }
    songTickNow =
      this.status[ST.playing] === 1 && this.status[ST.mode] === 1 ? this.status[ST.songTick]! : -1;
    if (this.shared) this.shared.set(this.status);
    else if (++this.blocks % STATUS_EVERY === 0) {
      this.copy.set(this.status);
      this.post({ type: 'status', data: this.copy });
    }
    return true;
  }
}

registerProcessor('padlab-engine', PadlabProcessor);

/**
 * SONG recording (Windows Recorder): copies its input into a shared ring of 128-frame slots, each stamped with
 * the song tick, while `head[1]` is 1. The main thread drains the ring (recorder.ts). No allocation here.
 */
class PadlabRecorder extends AudioWorkletProcessor {
  private data: Float32Array;
  private ticks: Float32Array;
  private head: Int32Array;
  constructor(options?: {
    processorOptions?: { data: SharedArrayBuffer; ticks: SharedArrayBuffer; head: SharedArrayBuffer };
  }) {
    super();
    const po = options!.processorOptions!;
    this.data = new Float32Array(po.data);
    this.ticks = new Float32Array(po.ticks);
    this.head = new Int32Array(po.head);
  }
  process(inputs: Float32Array[][]): boolean {
    const inp = inputs[0];
    if (!inp?.length || Atomics.load(this.head, 1) === 0 || songTickNow < 0) return true;
    const slots = this.ticks.length,
      n = Math.min(128, inp[0]!.length),
      q = Atomics.load(this.head, 0),
      at = (q % slots) * 256;
    this.data.set(inp[0]!.subarray(0, n), at);
    this.data.set((inp[1] ?? inp[0]!).subarray(0, n), at + 128);
    this.ticks[q % slots] = songTickNow;
    Atomics.store(this.head, 0, q + 1);
    return true;
  }
}
registerProcessor('padlab-recorder', PadlabRecorder);
