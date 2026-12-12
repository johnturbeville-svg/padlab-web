/**
 * Song model — the shape of song.json inside a .padlab file.
 * Mirrors "Data model and song file" in docs/native/PADLAB_Development_Blueprint.md.
 * The SAME format is read and written by the native app (decision 4). Never rename fields.
 */
export type ScaleName = 'chromatic' | 'major' | 'minor' | 'pentMajor' | 'pentMinor' | 'chordTones';
export type InstrumentType = 'gm' | 'kit' | 'vrfx' | 'sampler' | 'vst3' | 'audio';

export interface Instrument {
  type: InstrumentType;
  id: string;
  bank?: number;
  program?: number;
  state?: string;
}

export interface Track {
  id: string;
  name: string;
  color: string;
  kitId?: string;
  kitPiece?: number;
  instrument: Instrument;
  /**
   * Decision 4: when a VST3 track is opened on the web, `instrument` holds the built-in stand-in
   * and the original VST3 reference + state are kept here untouched, so the song plays the
   * real plugin again when it goes back to Windows.
   */
  originalInstrument?: Instrument;
  /** Imported from another program ("flp:Grand Piano"): a changed stand-in is remembered under this key. */
  importSource?: string;
  /** The stand-in PADLAB picked on import (`instrumentSpec`). */
  importStandIn?: string;
  pitched: boolean;
  mute: boolean;
  solo: boolean;
  arm: boolean;
  groove: { swingOn: boolean; swing: number; humanOn: boolean; human: number };
  quickEq: { lowCutOn: boolean; lowCutHz: number; highCutOn: boolean; highCutHz: number };
  inserts: Insert[];
  /** Post-fader sends to Return A (reverb) and Return B (delay), 0–1. */
  sends: { A: number; B: number };
  /** MIXER strip EQ: HIGH / MID / LOW in dB (±15); MID sweeps 200 Hz–8 kHz (`midHz`, missing = 1 kHz). Missing = flat. */
  eq?: { low: number; mid: number; high: number; midHz?: number };
  /** Where the strip goes: the master, the drums bus (kit pieces by default) or a user bus "bus:<id>". */
  route?: 'master' | 'drums' | `bus:${string}`;
  /** What AutoMix did to this strip and why, one line per move (Windows `automixWhy`); RESET removes it. */
  automixWhy?: string;
  /** CUT ITSELF: a new note stops this track's previous note (FL Studio's habit, John 2026-12-11). Missing = on for
   * 808 / sub / bass tracks, off elsewhere (`cutsItself` in families.ts). */
  cutItself?: boolean;
  /** The user named this track: choosing a sound no longer renames it (Windows `userNamed`). */
  userNamed?: boolean;
  /** A picture chosen by hand (Windows `track.icon`); unset = automatic from the sound (`iconOf`). */
  icon?: string;
  /**
   * EDIT SOUND (Windows C17): changes to the sound itself, each unset = the sound's own. tune in semitones;
   * attack, release and glide in seconds; sustain 0–1; decay as a multiple of the sound's own (samples only get shorter).
   */
  sound?: {
    tune?: number;
    attack?: number;
    decay?: number;
    sustain?: number;
    release?: number;
    glide?: number;
  };
  fader: number;
  pan: number;
  automixLocked: boolean;
  /** Arpeggiator (pitched tracks), same fields as the Windows app's `arp` child. */
  arp?: ArpSettings;
  /**
   * FREEZE (Windows `freeze` child): while set, the track plays these renders instead of its instrument.
   * `frozenBlocks` = "patternId=path;…" (one loop render per Pattern), `frozenSong` = the whole-song render.
   * Web paths point inside the .padlab (freeze/…); a render that can't be found plays the instrument live.
   */
  freeze?: { frozenSong?: string; frozenBlocks?: string };
}

/** Windows arp: mode 0 UP 1 DOWN 2 UP-DOWN 3 DOWN-UP 4 RANDOM 5 AS PLAYED 6 CHORD; rate 0–6 (1/4 … 1/16 T). */
export interface ArpSettings {
  on: boolean;
  mode: number;
  rate: number;
  octaves: number;
  gate: number;
  latch: boolean;
}

export interface Step {
  i: number;
  vel: number;
  chance: number;
  ratchet: number;
  nudgeMs: number;
}
/** start and length are in beats. */
export interface Note {
  pitch: number;
  start: number;
  length: number;
  vel: number;
  /** Set when Force to Key moved the note (drawn with a dashed outline). Older web songs. */
  forced?: boolean;
  /** Windows: the pitch the note had before Force to Key moved it (dashed outline). */
  forcedFrom?: number;
}
export interface Part {
  trackId: string;
  steps: Step[];
  notes: Note[];
  /** PIANO GRID TRANSPOSE total in semitones (Reset takes it back), as on Windows. */
  transpose?: number;
}
export interface ChordMark {
  name: string;
  start: number;
  length: number;
}

export interface Block {
  id: string;
  name: string;
  color: string;
  lengthSteps: number;
  stepsPerBeat: number;
  parts: Part[];
  chords?: ChordMark[];
  /** TRANSPOSE total of the chord names (Reset takes it back). */
  chordTranspose?: number;
  /** Re-voice: trackId → instrument id used for this Block only. */
  voicing: Record<string, string>;
}

export interface Song {
  format: 'padlab';
  version: 1;
  meta: {
    title: string;
    artist: string;
    created: string;
    modified: string;
    app: string;
    /** Device that last saved the song (shown on START's recent tiles and in VAULT). */
    device?: string;
    /** START template the song came from, e.g. "style:Pop", "mood:Late Night", "1989". */
    template?: string;
    /** My Templates (Windows): set on a saved template … */
    templateKind?: 'sounds' | 'patterns' | 'project';
    templateName?: string;
    /** … and on a song started from one. */
    templateSource?: string;
  };
  notebook: {
    bpm: number;
    bpmSynced: boolean;
    key: { root: number; scale: 'major' | 'minor' };
    timeSig: [number, number];
    mixStyle: string;
    /** Song sections: chords, and lyrics with [Chord] marks before the words (NOTES songwriting desk). */
    progressions: { name: string; chords: string; lyrics?: string }[];
    text: string;
    /** Quick ideas (a line, a hook, a title) waiting to go onto a section card. */
    ideas?: string[];
  };
  transport: {
    bpm: number;
    timeSig: [number, number];
    /** punch: record only inside the loop range (and play through instead of looping). */
    loop: { on: boolean; startBar: number; endBar: number; punch?: boolean };
    metronome: boolean;
  };
  forceToKey: {
    root: number;
    scale: ScaleName;
    allow2: boolean;
    allow6: boolean;
    allow7: boolean;
    useSongKey: boolean;
  };
  tracks: Track[];
  kits: { id: string; name: string; folded: boolean }[];
  blocks: Block[];
  arrange: {
    lanes: ArrangeLane[];
    clips: ArrangeClip[];
    sections: Section[];
    automation: AutomationLane[];
    /** The timeline length in bars (Windows: 256 to start; tap SONG to make it longer). */
    timelineBars?: number;
  };
  /** CONSOLE state. `fxBypassAll` is the DISABLE ALL FX switch (quick EQ and inserts off, sends kept). */
  console: ConsoleState;
  finish: FinishState;
  bounce: { lastSettings: Record<string, unknown> };
  hearts: string[];
}

/** An effect in a strip's insert list. Stock effects keep their knob values (0–100) in `params`. */
export interface Insert {
  /** Added by AutoMix (replaced or removed when AutoMix runs again or resets). */
  auto?: boolean;
  type: 'stock' | 'vrfx' | 'vst3';
  /** Effect id: eq, comp, limiter, reverb, delay, ducker, atmospheric, saturator, filter (or a VST3/VR.FX id). */
  id: string;
  bypass: boolean;
  /** Plugin state (VST3 / VR.FX devices from the Windows app) — kept and written back untouched. */
  state?: string;
  params?: Record<string, number>;
  preset?: string;
  /** Sidechain key: another track's id (Compressor, Sidechain Ducker). */
  sidechain?: string;
  /** Wet / dry blend of this insert, 0–1 (Windows insert `mix`). Missing = 1 (fully wet). */
  mix?: number;
}

export interface ReturnBus {
  effect: string;
  params?: Record<string, number>;
  preset?: string;
  level: number;
  pan: number;
  eqLow?: number;
  eqHigh?: number;
  mute?: boolean;
}

/** A user bus on the MIXER (Windows `console.buses`, strip key "bus:<id>"): tracks routed here mix, then go to the master. */
export interface UserBus {
  id: string;
  name: string;
  fader: number;
  pan: number;
  mute: boolean;
  inserts: Insert[];
}

/** One strip's values in a mix snapshot (strip keys as on Windows: "track:<id>", "return:A", "drums", "bus:<id>", "master"). */
export interface StripMix {
  fader: number;
  pan?: number;
  sendA?: number;
  sendB?: number;
  eq?: Track['eq'];
  mute?: boolean;
  solo?: boolean;
}
/** A named mix snapshot (Windows `console.mixes`). */
export interface MixSnapshot {
  id: string;
  name: string;
  strips: Record<string, StripMix>;
}
export interface MixState {
  tracks: Record<
    string,
    {
      fader: number;
      pan: number;
      sends: { A: number; B: number };
      eq?: Track['eq'];
      mute: boolean;
      solo: boolean;
      quickEq?: Track['quickEq'];
      inserts?: Insert[];
    }
  >;
  master: { fader: number };
}
/** MIXER: returns A/B, master, drums bus, user buses, named mix snapshots and the DISABLE ALL FX switch. */
export interface ConsoleState {
  fxBypassAll?: boolean;
  returns?: { A: ReturnBus; B: ReturnBus };
  master?: {
    fader: number;
    eqLow: number;
    eqHigh: number;
    width: number;
    balance: number;
    inserts: Insert[];
    /** MONO BASS: the side signal is high-passed at 120 Hz after the master fader (works with FINISH off). */
    monoBass?: boolean;
    /** MONO BASS before AutoMix switched it on (RESET puts it back). */
    monoBassBefore?: boolean;
    /** AutoMix's note for the master strip (WHY?). */
    automixWhy?: string;
  };
  drums?: { fader: number; inserts: Insert[]; mute?: boolean };
  /** Up to 8 user buses (`MAX_BUSES`). */
  buses?: UserBus[];
  /** Named mix snapshots; `mixCurrent` is the one recalled or saved last. */
  mixes?: MixSnapshot[];
  mixCurrent?: string;
  /** Old A / B snapshots (read once into `mixes`, then kept untouched). */
  snapshots?: { A?: MixState; B?: MixState; current?: 'A' | 'B' };
  [key: string]: unknown;
}

/** FINISH (W09): AutoMix style and the mastering chain. */
export interface FinishState {
  style?: string;
  /** 0–100: how far AutoMix moves things from neutral. */
  intensity?: number;
  /** Which AutoMix style was last applied (shown as "Pop mix applied"). */
  applied?: string;
  /** The mix before the first AutoMix — RESET MIX and A/B "Original" come from here. */
  original?: MixState;
  /** Mastering chain on/off and its stages. */
  master?: boolean;
  /** multi = MULTIBAND compressor, clip = SOFT CLIP before the limiter (FINISH pro; off unless turned on). */
  chain?: {
    eq: boolean;
    comp: boolean;
    sat: boolean;
    width: boolean;
    lim: boolean;
    multi?: boolean;
    clip?: boolean;
  };
  target?: 'stream' | 'soundcloud' | 'apple' | 'podcast' | 'loud';
  /** Gain into the limiter that reaches the target (set by ANALYZE & MATCH), and what was measured. */
  gainDb?: number;
  measured?: { lufs: number; truePeak: number; at: string };
  /** The applied style's flavour for the FINISH chain (scaled by Intensity). */
  tone?: { lo: number; hi: number; glue: number; warmth: number; width: number };
  /** A/B level match: how much quieter the original plays so the comparison is fair. */
  matchDb?: number;
  [key: string]: unknown;
}

export interface ArrangeLane {
  id: string;
  name: string;
  type: 'block' | 'audio';
  /** Audio lanes play through their own track (instrument type 'audio') so CONSOLE has a channel for them. */
  trackId?: string;
  /** Recording (Windows takes::): armed, input "1" | "2" | "1+2", Take Stack shown. */
  arm?: boolean;
  input?: '1' | '2' | '1+2';
  takesOpen?: boolean;
  /** Every recorded take; `compSegs` says which one plays where (sorted, never overlapping). */
  takes?: Take[];
  compSegs?: CompSeg[];
}
export interface Take {
  id: string;
  name: string;
  audio: string;
  startBar: number;
  lengthBars: number;
  pass: number;
}
export interface CompSeg {
  startBar: number;
  endBar: number;
  takeId: string;
}

export interface ArrangeClip {
  laneId: string;
  blockId?: string;
  /** Audio clips: path of the file inside the .padlab (audio/…). */
  audio?: string;
  startBar: number;
  lengthBars: number;
  /** Block clips: start this many steps into the Block. */
  offsetSteps?: number;
  // Audio clip settings
  gainDb?: number;
  /** Fade lengths in beats. */
  fadeIn?: number;
  fadeOut?: number;
  reverse?: boolean;
  /** Trim: start this many seconds into the file. */
  trimStart?: number;
  /** Fit to tempo: the file's own tempo; playback speed becomes song BPM ÷ this (varispeed — pitch follows). */
  sourceBpm?: number;
  /** Made from a lane's comp (edit it in the Take Stack, not by hand). */
  takeId?: string;
}

export interface Section {
  name: string;
  startBar: number;
  lengthBars: number;
  color: string;
}

/** Automation: target "<trackId>.fader|pan|sendA|sendB|lowCut|highCut" or "master.fader"; points are [beat, value 0–1]. */
export interface AutomationLane {
  target: string;
  points: [number, number][];
}

export const PPQ = 960;
