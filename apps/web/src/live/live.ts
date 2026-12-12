// Live play (PADLAB for Windows MainComponent liveNoteOn / liveNoteOff, RecordController, MidiControl):
// LIVE PADS, the PC keyboard and a USB MIDI keyboard all play through here; it records passes into the
// current Pattern (REC in PATTERN mode), keeps what was played for CAPTURE, and runs Note Repeat / ARP in the engine.
import { useSyncExternalStore } from 'react';
import {
  arpSequence,
  capturePhrase,
  isKitTrack,
  makeCaptureBlock,
  routeKitNotes,
  trackForPiece,
  writePass,
  type LiveNote,
  type PlayedNote,
  type RecMode,
} from '@padlab/model';
import { store } from '../state';
import type { Engine } from '@padlab/engine';
import { ensureEngine, getEngine } from '../transport';
import { getPianoTrack, getSelectedTrack } from '../actions';

const PPQ = 960;
/** Note Repeat / ARP rates (Windows PlayDock): 1/4, 1/8, 1/16, 1/32, 1/8T, 1/16T, in ticks. */
export const RATES: [string, number][] = [
  ['1/4', PPQ],
  ['1/8', PPQ / 2],
  ['1/16', PPQ / 4],
  ['1/32', PPQ / 8],
  ['1/8T', PPQ / 3],
  ['1/16T', PPQ / 6],
];
export const ARP_MODES = ['UP', 'DOWN', 'UP-DOWN', 'DOWN-UP', 'RANDOM', 'AS PLAYED'];
export const QUANTIZE: [string, number][] = [
  ['OFF', 0],
  ['1/8', 2],
  ['1/16', 4],
  ['1/32', 8],
];

// ---------- settings (kept on this device, like Windows' device settings) ----------
export interface LiveSettings {
  target: string; // the track LIVE PADS' NOTES, CHORDS and KEYS play
  octave: number;
  vel: number;
  repeat: boolean;
  arp: boolean;
  rate: number; // index into RATES
  arpMode: number;
  arpOct: number;
  recMode: RecMode;
  recQuantize: number; // steps per beat, 0 = off
  view: 'both' | 'drums' | 'notes';
  /** The on-screen KEYS; unset = shown, except in Touch Mode on a short screen where the pads need the room. */
  keys?: boolean;
  midi: boolean; // connect the USB MIDI keyboard at start-up
}
const KEY = 'padlab.live';
const DEFAULTS: LiveSettings = {
  target: '',
  octave: 3,
  vel: 100,
  repeat: false,
  arp: false,
  rate: 2,
  arpMode: 0,
  arpOct: 1,
  recMode: 'overdub',
  recQuantize: 4,
  view: 'both',
  midi: false,
};
let settings: LiveSettings = (() => {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<LiveSettings>) };
  } catch {
    return { ...DEFAULTS };
  }
})();
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => void subs.delete(f);
};
export const getLive = () => settings;
export const useLive = () => useSyncExternalStore(subscribe, () => settings);
export function setLive(patch: Partial<LiveSettings>) {
  settings = { ...settings, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* private mode: kept for this visit */
  }
  if ('arp' in patch || 'rate' in patch || 'arpMode' in patch || 'arpOct' in patch) restartArp();
  emit();
}

// ---------- which track plays ----------
let screen = '';
export const setLiveScreen = (s: string) => void (screen = s);
/** Windows keysTrack(): LIVE PADS' track on LIVE PADS, PIANO GRID's track there, else BEAT GRID's selected track. */
export function liveTarget(): string {
  const s = store.get();
  const has = (id: string) => !!id && s.tracks.some((t) => t.id === id);
  const pick =
    screen === 'live'
      ? settings.target
      : screen === 'piano'
        ? getPianoTrack()
        : getSelectedTrack() || settings.target;
  if (has(pick)) return pick;
  // first time: a piano if the song has one, else the first track that plays notes
  const piano = s.tracks.find(
    (t) => t.instrument.type === 'gm' && (t.instrument.program ?? 0) >= 1 && t.instrument.program! <= 8,
  );
  return piano?.id ?? s.tracks.find((t) => t.pitched)?.id ?? s.tracks[0]?.id ?? '';
}

// ---------- lights (LIVE PADS draws what any source plays) ----------
type Light = { trackId: string; pitch: number; on: boolean };
const lightSubs = new Set<(l: Light) => void>();
export function onLight(f: (l: Light) => void) {
  lightSubs.add(f);
  return () => void lightSubs.delete(f);
}
const light = (l: Light) => lightSubs.forEach((f) => f(l));

// ---------- playing notes ----------
interface Held {
  trackId: string;
  pitch: number;
  vel: number;
  t: number;
  /** Pattern tick when the note started while recording (latency taken off), else undefined. */
  tick?: number;
  slot?: number; // a Note Repeat slot
  arp?: boolean; // one of the notes the ARP plays
}
const held = new Map<string, Held>(); // source → note
const played: PlayedNote[] = []; // for CAPTURE (the last 512)
let sustain = false;
const sustained = new Set<string>();

const trackIndex = (id: string) => store.get().tracks.findIndex((t) => t.id === id);

/** A kit piece hit (LIVE PADS DRUMS, or a MIDI note on a kit track): its own track, a hat track, or the kit. */
export function pieceTrack(note: number): string | undefined {
  return trackForPiece(store.get(), note)?.id;
}

/**
 * Starts a note. `source` names the finger / key / MIDI note so its release finds it. With REPEAT on (pads only),
 * the note retriggers in the engine until released; with ARP on, held notes on the same track arpeggiate.
 */
export function noteOn(source: string, trackId: string, pitch: number, vel: number, pads = false) {
  const ti = trackIndex(trackId);
  if (ti < 0) return;
  if (held.has(source)) noteOff(source);
  const h: Held = { trackId, pitch, vel, t: performance.now() };
  held.set(source, h); // at once, so a quick release finds it even while the engine starts
  light({ trackId, pitch, on: true });
  const start = (e: Engine) => {
    if (held.get(source) !== h) return; // let go before the engine was ready
    if (settings.arp && pads && !isKitTrack(store.get().tracks[ti]!)) {
      h.arp = true;
      return restartArp();
    }
    if (settings.repeat && pads) {
      const slot = freeSlot();
      if (slot >= 0) {
        h.slot = slot;
        e.repeatStart(slot, {
          track: ti,
          pitches: [pitch],
          rateTicks: RATES[settings.rate]![1],
          velocity: vel / 127,
        });
        return; // the engine plays (and logs) every hit, the first one included
      }
    }
    e.noteOn(ti, pitch, vel / 127);
    h.tick = recTick();
  };
  const e = getEngine();
  if (e) start(e);
  else void ensureEngine().then(start, () => undefined); // the first tap starts the audio engine
}

export function noteOff(source: string) {
  const h = held.get(source);
  if (!h) return;
  if (sustain && h.slot === undefined) {
    sustained.add(source);
    return;
  }
  held.delete(source);
  light({ trackId: h.trackId, pitch: h.pitch, on: false });
  const e = getEngine();
  if (h.slot !== undefined) e?.repeatStop(h.slot);
  else if (h.arp) restartArp();
  else {
    const ti = trackIndex(h.trackId);
    if (ti >= 0) e?.noteOff(ti, h.pitch);
    remember(h);
  }
}

/** A chord pad: all its notes under one source each ("src:0", "src:1"…), or the ARP / repeated chord. */
export function chordOn(source: string, trackId: string, pitches: number[], vel: number) {
  const e = getEngine(),
    ti = trackIndex(trackId),
    slot = freeSlot();
  if (settings.repeat && !settings.arp && e && ti >= 0 && slot >= 0) {
    held.set(source, { trackId, pitch: pitches[0]!, vel, t: performance.now(), slot });
    e.repeatStart(slot, {
      track: ti,
      pitches,
      rateTicks: RATES[settings.rate]![1],
      velocity: vel / 127,
      chord: true,
    });
    return;
  }
  pitches.forEach((p, k) => noteOn(`${source}:${k}`, trackId, p, vel, true));
}
export function chordOff(source: string, size: number) {
  if (held.get(source)?.slot !== undefined) {
    const h = held.get(source)!;
    held.delete(source);
    getEngine()?.repeatStop(h.slot!);
    return;
  }
  for (let k = 0; k < size; k++) noteOff(`${source}:${k}`);
}

/** MIDI sustain pedal (CC64): releases wait until the pedal comes up. */
export function setSustain(on: boolean) {
  sustain = on;
  if (on) return;
  const list = [...sustained];
  sustained.clear();
  list.forEach(noteOff);
}

/** Every held note off (MIDI All Notes Off, leaving LIVE PADS). */
export function allNotesOff() {
  sustain = false;
  sustained.clear();
  [...held.keys()].forEach(noteOff);
}

function remember(h: Held) {
  const now = performance.now();
  played.push({ trackId: h.trackId, pitch: h.pitch, vel: h.vel, t: h.t, len: now - h.t });
  if (played.length > 512) played.shift();
  if (h.tick !== undefined && rec.armed && rec.spanFrom !== null) {
    const end = recTick();
    if (end !== undefined) {
      const len = end >= h.tick ? end - h.tick : rec.lengthTicks - h.tick + end;
      rec.notes.push({
        trackId: h.trackId,
        pitch: h.pitch,
        vel: h.vel,
        start: h.tick / PPQ,
        length: Math.max(1, len) / PPQ,
      });
    }
  }
}

// ---------- Note Repeat / ARP slots in the engine ----------
const ARP_SLOT = 7;
let arpOn = false;
const slotsInUse = () => new Set([...held.values()].map((h) => h.slot).filter((s) => s !== undefined));
function freeSlot(): number {
  const used = slotsInUse();
  for (let s = 0; s < ARP_SLOT; s++) if (!used.has(s)) return s;
  return -1;
}
let arpSeed = 1;
/** ARP: every held pad note on the LIVE PADS track, in the chosen order, as one engine slot. */
function restartArp() {
  const e = getEngine();
  if (!e) return;
  const target = liveTarget();
  const notes = [...held.values()].filter((h) => h.arp && h.trackId === target).map((h) => h.pitch);
  const ti = trackIndex(target);
  if (!settings.arp || !notes.length || ti < 0) {
    if (arpOn) e.repeatStop(ARP_SLOT);
    arpOn = false;
    return;
  }
  const seq = arpSequence(notes, settings.arpMode, settings.arpOct, arpSeed++);
  e.repeatStart(ARP_SLOT, {
    track: ti,
    pitches: seq.slice(0, 32),
    rateTicks: RATES[settings.rate]![1],
    velocity: settings.vel / 127,
    gate: 0.6,
  });
  arpOn = true;
}

// ---------- recording into the Pattern (REC in PATTERN mode) ----------
const rec = {
  armed: false,
  bi: 0,
  pass: 0,
  /** Where this pass began recording (beats), or null while not recording (stopped, counting in). */
  spanFrom: null as number | null,
  lastTick: -1,
  lengthTicks: PPQ * 4,
  notes: [] as LiveNote[],
  seen: 0, // engine REPEAT / ARP notes already taken
  raf: 0,
};
const recSubs = new Set<() => void>();
export const useLiveRec = () =>
  useSyncExternalStore(
    (f) => {
      recSubs.add(f);
      return () => void recSubs.delete(f);
    },
    () => rec.armed,
  );

/** Now as a Pattern tick, minus the output latency (players play to what they hear); undefined when not recording. */
function recTick(): number | undefined {
  const e = getEngine();
  if (!rec.armed || rec.spanFrom === null || !e) return undefined;
  const st = e.status();
  if (!st.playing || st.mode !== 'block' || st.countIn > 0) return undefined;
  const bpm = store.get().transport.bpm;
  const t = st.songTick - (e.info.latencyMs * bpm * PPQ) / 60000;
  return ((t % rec.lengthTicks) + rec.lengthTicks) % rec.lengthTicks;
}

function commitPass(toEnd: boolean) {
  if (rec.spanFrom === null) return;
  // notes still held close at the end of the pass and start again in the next one
  const end = toEnd ? rec.lengthTicks : (recTick() ?? rec.lengthTicks);
  for (const h of held.values())
    if (h.tick !== undefined && h.slot === undefined) {
      rec.notes.push({
        trackId: h.trackId,
        pitch: h.pitch,
        vel: h.vel,
        start: h.tick / PPQ,
        length: Math.max(1, end - h.tick) / PPQ,
      });
      h.tick = toEnd ? 0 : undefined;
    }
  const notes = rec.notes,
    span: [number, number] = [rec.spanFrom / PPQ, end / PPQ];
  rec.notes = [];
  if (!notes.length) return;
  const name = store.get().blocks[rec.bi]?.name ?? 'the Pattern';
  rec.pass++;
  store.edit(`Record into ${name} (pass ${rec.pass})`, (d) => {
    writePass(d, rec.bi, routeKitNotes(d, notes), span, settings.recMode, settings.recQuantize);
  });
}

function pollRec() {
  const e = getEngine();
  if (e && rec.armed) {
    const st = e.status();
    const live = st.playing && st.mode === 'block' && st.countIn === 0;
    if (!live) {
      if (rec.spanFrom !== null) commitPass(false);
      rec.spanFrom = null;
      rec.lastTick = -1;
    } else {
      const tick = st.songTick;
      if (rec.spanFrom === null) {
        rec.spanFrom = tick;
        for (const h of held.values()) if (h.slot === undefined) h.tick = tick; // a key already down when recording starts
      } else if (tick + PPQ / 8 < rec.lastTick) {
        commitPass(true); // the Pattern looped: one undo step per pass
        rec.spanFrom = 0;
      }
      rec.lastTick = tick;
    }
  }
  // REPEAT / ARP hits come from the engine (on time, on the grid)
  if (e) {
    const st = e.status();
    const tracks = store.get().tracks;
    for (; rec.seen < st.liveCount; rec.seen++) {
      const f = st.liveFired(rec.seen);
      const t = f && tracks[f.track];
      if (!f || !t) continue;
      light({ trackId: t.id, pitch: f.pitch, on: true });
      window.setTimeout(() => light({ trackId: t.id, pitch: f.pitch, on: false }), 90);
      const vel = settings.vel;
      played.push({ trackId: t.id, pitch: f.pitch, vel, t: performance.now(), len: 60 });
      if (played.length > 512) played.shift();
      if (rec.armed && rec.spanFrom !== null && f.tick >= 0)
        rec.notes.push({
          trackId: t.id,
          pitch: f.pitch,
          vel,
          start: (f.tick % rec.lengthTicks) / PPQ,
          length: (RATES[settings.rate]![1] * 0.5) / PPQ,
        });
    }
  }
  rec.raf = requestAnimationFrame(pollRec);
}
if (typeof requestAnimationFrame !== 'undefined') rec.raf = requestAnimationFrame(pollRec);

/** REC in PATTERN mode: arm (or disarm) recording into Pattern `bi`; notes land while it plays. */
export function armPatternRec(on: boolean, bi: number) {
  if (!on) {
    commitPass(false);
    rec.armed = false;
    rec.spanFrom = null;
  } else {
    const b = store.get().blocks[bi];
    rec.armed = true;
    rec.bi = bi;
    rec.pass = 0;
    rec.notes = [];
    rec.spanFrom = null;
    rec.lengthTicks = b ? (b.lengthSteps / (b.stepsPerBeat || 4)) * PPQ : PPQ * 4;
  }
  recSubs.forEach((f) => f());
}

/** CAPTURE: what was just played (REC can stay off) becomes a new Pattern. Returns its index, or -1. */
export function capture(): { index: number; notes: number; bars: number } | null {
  const s = store.get();
  const ph = capturePhrase(played, s.transport.bpm, s.transport.timeSig?.[0] ?? 4);
  if (!ph) return null;
  let index = -1;
  store.edit('CAPTURE what was played', (d) => {
    index = makeCaptureBlock(d, { ...ph, notes: routeKitNotes(d, ph.notes) });
  });
  played.length = 0;
  return { index, notes: ph.notes.length, bars: ph.bars };
}

// ---------- USB MIDI keyboard (Web MIDI) ----------
interface MidiState {
  status: 'off' | 'asking' | 'on' | 'denied' | 'none';
  inputs: string[];
}
let midi: MidiState = { status: 'off', inputs: [] };
const midiSubs = new Set<() => void>();
const midiEmit = () => midiSubs.forEach((f) => f());
export const useMidi = () =>
  useSyncExternalStore(
    (f) => {
      midiSubs.add(f);
      return () => void midiSubs.delete(f);
    },
    () => midi,
  );
let transport: { play: () => void; stop: () => void } = { play: () => {}, stop: () => {} };
/** App hands over PLAY / STOP so MIDI Start / Stop / Continue (and MMC) drive the transport. */
export const setLiveTransport = (t: typeof transport) => void (transport = t);

function onMidi(e: MIDIMessageEvent) {
  const d = e.data;
  if (!d?.length) return;
  const [status = 0, a = 0, b = 0] = d;
  if (status === 0xfa || status === 0xfb) return transport.play();
  if (status === 0xfc) return transport.stop();
  const kind = status & 0xf0;
  const src = `midi:${(e.target as MIDIInput | null)?.id ?? ''}:${a}`;
  if (kind === 0x90 && b > 0) {
    const target = liveTarget();
    const t = store.get().tracks.find((x) => x.id === target);
    // notes are kit pieces (GM drum map) on a kit track, or on LIVE PADS showing the DRUMS
    const kit = (t && isKitTrack(t)) || (screen === 'live' && settings.view === 'drums');
    const track = kit ? (pieceTrack(a) ?? target) : target;
    void noteOn(src, track, a, b);
  } else if (kind === 0x80 || (kind === 0x90 && b === 0)) noteOff(src);
  else if (kind === 0xb0 && a === 64) setSustain(b >= 64);
  else if (kind === 0xb0 && (a === 120 || a === 123)) allNotesOff();
}

/** Connects every USB MIDI input (asks the browser the first time). */
export async function connectMidi(): Promise<string> {
  if (!('requestMIDIAccess' in navigator)) {
    midi = { status: 'none', inputs: [] };
    midiEmit();
    return 'This browser has no Web MIDI. Use Chrome or Edge.';
  }
  midi = { ...midi, status: 'asking' };
  midiEmit();
  try {
    const access = await navigator.requestMIDIAccess({ sysex: false });
    const wire = () => {
      const names: string[] = [];
      access.inputs.forEach((inp) => {
        inp.onmidimessage = onMidi;
        names.push(inp.name ?? 'MIDI keyboard');
      });
      midi = { status: 'on', inputs: names };
      midiEmit();
    };
    wire();
    access.onstatechange = wire; // keyboards plugged in later join at once
    setLive({ midi: true });
    return midi.inputs.length
      ? `MIDI: ${midi.inputs.join(', ')} plays the selected track.`
      : 'MIDI is on. Plug in a USB keyboard and it plays at once.';
  } catch {
    midi = { status: 'denied', inputs: [] };
    midiEmit();
    setLive({ midi: false });
    return 'MIDI was not allowed. Allow MIDI devices for this site in the browser, then tap MIDI again.';
  }
}

/** At start-up: reconnect MIDI if it was on and the browser already allows it (no question at launch). */
export async function resumeMidi() {
  if (!settings.midi || !('permissions' in navigator)) return;
  try {
    const p = await navigator.permissions.query({ name: 'midi' as PermissionName });
    if (p.state === 'granted') await connectMidi();
  } catch {
    /* the browser can't say: wait for a tap on MIDI */
  }
}

// Tests and troubleshooting (?debug): feed MIDI bytes as if a keyboard sent them.
const dbg = (globalThis as unknown as { padlab?: Record<string, unknown> }).padlab;
if (dbg)
  dbg.midi = (bytes: number[]) =>
    onMidi({ data: new Uint8Array(bytes), target: null } as unknown as MIDIMessageEvent);
