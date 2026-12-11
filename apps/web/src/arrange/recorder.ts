// SONG recording (Windows Recorder + RecordController): arm an audio row (●), press ● REC, then PLAY.
// Every loop pass becomes a take on each armed row; PUNCH keeps only the loop range.
import { useSyncExternalStore } from 'react';
import { addTakes, barBeats, PPQ, secondsPerBar, splitPasses, type ArrangeLane } from '@padlab/model';
import { encodeWav } from '@padlab/engine';
import { projectFiles, store } from '../state';
import { ensureEngine, getEngine } from '../transport';

const SLOTS = 4096; // 128-frame slots ≈ 11 s at 48 kHz; drained every 100 ms
let node: AudioWorkletNode | null = null,
  monitor: GainNode | null = null,
  stream: MediaStream | null = null;
let head: Int32Array, ring: Float32Array, ringTicks: Float32Array;
let read = 0,
  frames = 0,
  L = new Float32Array(0),
  R = new Float32Array(0),
  ticks: number[] = [],
  timer = 0;

const listeners = new Set<() => void>();
const state = { rec: false, note: '' };
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const useRecState = () => useSyncExternalStore(subscribe, () => state.rec);
export const recNote = () => state.note;

const armedLanes = (): ArrangeLane[] => store.get().arrange.lanes.filter((l) => l.type === 'audio' && l.arm);

/** Opens the audio input (asks the browser for the microphone once) and hears it while a row is armed. */
export async function openInput(): Promise<string | null> {
  if (node) {
    monitor!.gain.value = armedLanes().length ? 1 : 0;
    return null;
  }
  if (!globalThis.crossOriginIsolated) return 'Recording needs the page’s isolation headers; reload PADLAB.';
  const e = await ensureEngine();
  const ctx = e.context as AudioContext;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: { ideal: 2 },
      },
    });
  } catch {
    return 'No audio input: allow the microphone for this site (the lock icon in the address bar).';
  }
  const src = ctx.createMediaStreamSource(stream);
  const shared = {
    data: new SharedArrayBuffer(SLOTS * 256 * 4),
    ticks: new SharedArrayBuffer(SLOTS * 4),
    head: new SharedArrayBuffer(8),
  };
  ring = new Float32Array(shared.data);
  ringTicks = new Float32Array(shared.ticks);
  head = new Int32Array(shared.head);
  node = new AudioWorkletNode(ctx, 'padlab-recorder', {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    channelCount: 2,
    channelCountMode: 'explicit',
    processorOptions: shared,
  });
  src.connect(node);
  node.connect(ctx.destination); // silent: keeps the node running
  monitor = ctx.createGain();
  monitor.gain.value = armedLanes().length ? 1 : 0;
  src.connect(monitor).connect(ctx.destination);
  return null;
}

/** Hears the input while any audio row is armed (after openInput ran once). */
export function updateMonitor() {
  if (monitor) monitor.gain.value = armedLanes().length ? 1 : 0;
}

/** ● REC on / off. On: recording starts when the song plays and ends (takes written) when it stops. */
export async function setRecording(on: boolean): Promise<string> {
  if (on === state.rec) return '';
  if (!on) {
    finish(); // the result is in recNote()
    return '';
  }
  if (!armedLanes().length) return 'Arm an audio row first: tap ● on its name on SONG.';
  const err = await openInput();
  if (err) return err;
  state.rec = true;
  emit();
  reset();
  Atomics.store(head, 1, 1);
  timer = window.setInterval(poll, 100);
  return 'Record on: press PLAY. With LOOP on, every pass becomes a take; STOP ends it.';
}

function reset() {
  read = Atomics.load(head, 0);
  frames = 0;
  ticks = [];
  L = new Float32Array(48000 * 30);
  R = new Float32Array(48000 * 30);
}

function drain() {
  const written = Atomics.load(head, 0);
  if (written - read > SLOTS) read = written - SLOTS; // shortcut: a stalled tab loses audio; a worker drain would fix it
  for (; read < written; read++) {
    const at = (read % SLOTS) * 256;
    if (frames + 128 > L.length) {
      const grow = (a: Float32Array) => {
        const b = new Float32Array(a.length * 2);
        b.set(a);
        return b;
      };
      L = grow(L);
      R = grow(R);
    }
    L.set(ring.subarray(at, at + 128), frames);
    R.set(ring.subarray(at + 128, at + 256), frames);
    ticks.push(ringTicks[read % SLOTS]!);
    frames += 128;
  }
}

function poll() {
  drain();
  const st = getEngine()?.status();
  if (ticks.length && !(st?.playing && st.mode === 'song')) finish();
}

function finish() {
  if (!state.rec) return;
  window.clearInterval(timer);
  Atomics.store(head, 1, 0);
  drain();
  state.rec = false;
  try {
    state.note = writeTakes();
  } finally {
    emit();
  }
}

/** Turns what was recorded into takes on every armed row (one undo step). */
function writeTakes(): string {
  const lanes = armedLanes();
  if (!ticks.length || !lanes.length) return 'Nothing recorded: the song was not playing.';
  const s = store.get(),
    ctx = getEngine()!.context as AudioContext,
    sr = ctx.sampleRate,
    barTicks = barBeats(s) * PPQ,
    spb = secondsPerBar(s);
  const loop = s.transport.loop;
  // Keep only what was played inside the loop range when PUNCH is on.
  const keep = ticks.map(
    (t) => !(loop.punch && loop.on) || (t >= loop.startBar * barTicks && t < loop.endBar * barTicks),
  );
  const tickOf = ticks.filter((_, i) => keep[i]),
    slotOf = ticks.map((_, i) => i).filter((i) => keep[i]);
  // What the player heard was late by the output latency, and their sound reached us late by the input latency.
  const inLat =
    (stream?.getAudioTracks()[0]?.getSettings() as { latency?: number } | undefined)?.latency ?? 0.01;
  const lat = Math.round(((ctx.baseLatency || 0) + (ctx.outputLatency || 0) + inLat) * sr);
  // Each slot is stamped with the song tick at its END: one slot earlier is where its audio starts.
  const slotTicks = ((128 / sr) * s.transport.bpm * PPQ) / 60;
  const add = new Map<string, { audio: string; startBar: number; lengthBars: number; pass: number }[]>();
  splitPasses(tickOf).forEach((p, k) => {
    // The pass's sound arrives `lat` frames late, so it is read that much later (into the next pass when looping).
    const a = Math.min(frames, slotOf[p.from]! * 128 + lat),
      z = Math.min(frames, slotOf[p.to - 1]! * 128 + 128 + lat);
    if (z - a < sr / 4) return;
    const l = L.slice(a, z),
      r = R.slice(a, z);
    for (const lane of lanes) {
      const ch = lane.input === '2' ? [r] : lane.input === '1+2' ? [l, r] : [l];
      const base = `audio/${lane.name.replace(/[^\w\- ]+/g, '_')} take`;
      let path = `${base} 1.wav`;
      for (let n = 2; projectFiles.has(path); n++) path = `${base} ${n}.wav`;
      projectFiles.set(path, encodeWav(ch, sr, 24));
      const list = add.get(lane.id) ?? [];
      list.push({
        audio: path,
        startBar: Math.max(0, p.tick - slotTicks) / barTicks,
        lengthBars: (z - a) / sr / spb,
        pass: k + 1,
      });
      add.set(lane.id, list);
    }
  });
  const n = [...add.values()].reduce((m, l) => m + l.length, 0);
  if (!n) return 'Nothing recorded inside the loop range.';
  store.edit(`Record ${n} take${n === 1 ? '' : 's'}`, (d) => {
    for (const [id, list] of add) addTakes(d, id, list);
  });
  return `Recorded ${n} take${n === 1 ? '' : 's'}. Open TAKES on the row to pick the best parts.`;
}
