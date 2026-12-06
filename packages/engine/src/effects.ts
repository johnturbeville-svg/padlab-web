/**
 * PADLAB stock effects (W08): knobs (0–100, as on the mockups' shared effect panel), how each knob maps to the
 * engine's real units (packages/dsp/src/engine/effects.h), and 20+ presets per effect.
 */
export type EffectId =
  'eq' | 'comp' | 'limiter' | 'reverb' | 'delay' | 'ducker' | 'atmospheric' | 'saturator' | 'filter';

export const FX_CODE: Record<EffectId, number> = {
  eq: 1,
  comp: 2,
  limiter: 3,
  reverb: 4,
  delay: 5,
  ducker: 6,
  atmospheric: 7,
  saturator: 8,
  filter: 9,
};

export interface KnobDef {
  key: string;
  label: string;
  def: number;
  show: (v: number) => string;
}
export interface EffectDef {
  id: EffectId;
  name: string;
  /** VR.FX effects get their own face; stock effects use the shared template with a "PADLAB Stock" plate. */
  vrfx?: boolean;
  /** Uses another track as its key (Compressor, Ducker). */
  sidechain?: boolean;
  knobs: KnobDef[];
  /** Quick choices shown above the knobs (each is a knob value). */
  choices?: { key: string; label: string; options: [number, string][] };
  /** Knob values (0–100) → the engine's 8 parameters. */
  toEngine: (k: Record<string, number>, wet?: boolean) => number[];
  presets: [string, Record<string, number>][];
}

const lin = (v: number, a: number, b: number) => a + (v / 100) * (b - a);
const log = (v: number, a: number, b: number) => a * Math.pow(b / a, v / 100);
const pct = (v: number) => `${Math.round(v)}%`;
const db = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`;
const hz = (f: number) =>
  f >= 1000 ? `${(f / 1000).toFixed(f >= 10000 ? 0 : 1)} kHz` : `${Math.round(f)} Hz`;
const ms = (x: number) =>
  x >= 1000 ? `${(x / 1000).toFixed(2)} s` : `${x < 10 ? x.toFixed(1) : Math.round(x)} ms`;
const DIVS: [number, string][] = [
  [0.25, '1/16'],
  [1 / 3, '1/8 T'],
  [0.375, '1/16 dot'],
  [0.5, '1/8'],
  [2 / 3, '1/4 T'],
  [0.75, '1/8 dot'],
  [1, '1/4'],
  [1.5, '1/4 dot'],
  [2, '1/2'],
  [4, '1 bar'],
];
const divOf = (v: number) => DIVS[Math.min(DIVS.length - 1, Math.floor((v / 100) * DIVS.length))]!;

/** Build 20+ presets quickly: [name, knob values]. */
const P = (...list: [string, Record<string, number>][]) => list;

export const EFFECTS: Record<EffectId, EffectDef> = {
  eq: {
    id: 'eq',
    name: 'EQ',
    knobs: [
      { key: 'low', label: 'LOW', def: 50, show: (v) => db(lin(v, -15, 15)) },
      { key: 'lowF', label: 'LOW FREQ', def: 35, show: (v) => hz(log(v, 30, 400)) },
      { key: 'mid', label: 'MID', def: 50, show: (v) => db(lin(v, -15, 15)) },
      { key: 'midF', label: 'MID FREQ', def: 50, show: (v) => hz(log(v, 200, 6000)) },
      { key: 'high', label: 'HIGH', def: 50, show: (v) => db(lin(v, -15, 15)) },
      { key: 'highF', label: 'HIGH FREQ', def: 55, show: (v) => hz(log(v, 2000, 16000)) },
    ],
    toEngine: (k) => [
      lin(k.low!, -15, 15),
      log(k.lowF!, 30, 400),
      lin(k.mid!, -15, 15),
      log(k.midF!, 200, 6000),
      1,
      lin(k.high!, -15, 15),
      log(k.highF!, 2000, 16000),
      0,
    ],
    presets: P(
      ['Flat', {}],
      ['Kick Weight', { low: 75, lowF: 20, mid: 38, midF: 30 }],
      ['Kick Click', { low: 62, high: 68, highF: 30 }],
      ['Snare Crack', { mid: 62, midF: 55, low: 42 }],
      ['Snare Body', { low: 60, lowF: 45, mid: 45 }],
      ['Hat Sheen', { high: 70, highF: 70, low: 20 }],
      ['Bass Focus', { low: 62, mid: 58, midF: 25, high: 40 }],
      ['Bass Bright', { mid: 62, midF: 45, high: 58 }],
      ['Piano Clarity', { low: 45, mid: 55, midF: 60, high: 60 }],
      ['Warm Piano', { low: 58, high: 42 }],
      ['Pad Air', { high: 70, highF: 80, low: 38 }],
      ['Strings Silk', { high: 62, highF: 75, mid: 45, midF: 40 }],
      ['Vocal Presence', { mid: 64, midF: 62, low: 40, lowF: 45 }],
      ['Vocal Air', { high: 68, highF: 85 }],
      ['De-Mud', { mid: 35, midF: 25 }],
      ['Telephone', { low: 0, lowF: 100, high: 0, highF: 0, mid: 75, midF: 55 }],
      ['Radio', { low: 20, lowF: 80, high: 25, highF: 20, mid: 65, midF: 50 }],
      ['Smile', { low: 65, high: 65, mid: 42 }],
      ['Thin Out', { low: 20, lowF: 70 }],
      ['Dark', { high: 25, highF: 30 }],
      ['Bright', { high: 72, highF: 50 }],
      ['Loudness', { low: 66, high: 64, mid: 46 }],
      ['Guitar Bite', { mid: 66, midF: 65 }],
      ['Master Polish', { low: 54, high: 56, highF: 75 }],
    ),
  },
  comp: {
    id: 'comp',
    name: 'Compressor',
    sidechain: true,
    knobs: [
      { key: 'thr', label: 'THRESHOLD', def: 60, show: (v) => db(lin(v, 0, -48)) },
      { key: 'ratio', label: 'RATIO', def: 35, show: (v) => `${lin(v, 1, 20).toFixed(1)} : 1` },
      { key: 'att', label: 'ATTACK', def: 25, show: (v) => ms(log(v, 0.1, 100)) },
      { key: 'rel', label: 'RELEASE', def: 40, show: (v) => ms(log(v, 10, 1000)) },
      { key: 'gain', label: 'MAKEUP', def: 25, show: (v) => db(lin(v, 0, 24)) },
      { key: 'mix', label: 'MIX', def: 100, show: pct },
    ],
    toEngine: (k) => [
      lin(k.thr!, 0, -48),
      lin(k.ratio!, 1, 20),
      log(k.att!, 0.1, 100),
      log(k.rel!, 10, 1000),
      lin(k.gain!, 0, 24),
      6,
      k.mix! / 100,
      0,
    ],
    presets: P(
      ['Gentle', { thr: 40, ratio: 10, gain: 12 }],
      ['Punch Comp', { thr: 55, ratio: 25, att: 45, rel: 30, gain: 20 }],
      ['Drum Smash', { thr: 80, ratio: 70, att: 5, rel: 25, gain: 45, mix: 60 }],
      ['Parallel Drums', { thr: 85, ratio: 80, att: 10, rel: 30, gain: 40, mix: 40 }],
      ['Kick Tighten', { thr: 55, ratio: 30, att: 50, rel: 20, gain: 18 }],
      ['Snare Snap', { thr: 60, ratio: 35, att: 55, rel: 25, gain: 22 }],
      ['Bass Even', { thr: 60, ratio: 30, att: 30, rel: 45, gain: 22 }],
      ['Bass Squash', { thr: 75, ratio: 55, att: 15, rel: 40, gain: 35 }],
      ['Vocal Smooth', { thr: 55, ratio: 20, att: 30, rel: 50, gain: 20 }],
      ['Vocal Upfront', { thr: 70, ratio: 35, att: 20, rel: 40, gain: 30 }],
      ['Piano Glue', { thr: 45, ratio: 15, att: 45, rel: 55, gain: 12 }],
      ['Pad Breathe', { thr: 50, ratio: 15, att: 60, rel: 75, gain: 12 }],
      ['Guitar Sustain', { thr: 70, ratio: 40, att: 30, rel: 60, gain: 30 }],
      ['Bus Glue', { thr: 40, ratio: 12, att: 55, rel: 45, gain: 10 }],
      ['Master Glue', { thr: 30, ratio: 8, att: 60, rel: 50, gain: 6 }],
      ['Limit-ish', { thr: 70, ratio: 100, att: 5, rel: 30, gain: 25 }],
      ['Slow Swell', { thr: 60, ratio: 25, att: 85, rel: 70, gain: 18 }],
      ['Pumping', { thr: 75, ratio: 60, att: 10, rel: 55, gain: 30 }],
      ['Sidechain Pump', { thr: 70, ratio: 70, att: 5, rel: 45, gain: 0 }],
      ['Vintage Opto', { thr: 55, ratio: 18, att: 50, rel: 80, gain: 18 }],
      ['FET Bite', { thr: 65, ratio: 45, att: 8, rel: 25, gain: 28 }],
      ['Transparent', { thr: 35, ratio: 8, gain: 6 }],
    ),
  },
  limiter: {
    id: 'limiter',
    name: 'Limiter',
    knobs: [
      { key: 'ceil', label: 'CEILING', def: 90, show: (v) => db(lin(v, -12, 0)) },
      { key: 'rel', label: 'RELEASE', def: 40, show: (v) => ms(log(v, 10, 800)) },
      { key: 'in', label: 'INPUT', def: 0, show: (v) => db(lin(v, 0, 18)) },
    ],
    toEngine: (k) => [lin(k.ceil!, -12, 0), log(k.rel!, 10, 800), lin(k.in!, 0, 18), 0, 0, 0, 0, 0],
    presets: P(
      ['Safety −1 dB', {}],
      ['Safety −0.3 dB', { ceil: 97.5 }],
      ['Stream −1', { ceil: 92, in: 10 }],
      ['Loud', { ceil: 92, in: 35 }],
      ['Very Loud', { ceil: 92, in: 55 }],
      ['Club', { ceil: 95, in: 50, rel: 30 }],
      ['Gentle', { in: 10, rel: 60 }],
      ['Fast Release', { rel: 10, in: 25 }],
      ['Slow Release', { rel: 80, in: 25 }],
      ['Drum Bus Catch', { ceil: 85, in: 20, rel: 20 }],
      ['Bass Catch', { ceil: 85, in: 15, rel: 50 }],
      ['Vocal Catch', { ceil: 85, in: 12, rel: 45 }],
      ['Podcast', { ceil: 88, in: 30 }],
      ['Broadcast', { ceil: 85, in: 30, rel: 50 }],
      ['Soft Clip Feel', { in: 45, rel: 5 }],
      ['Transparent', { in: 5, rel: 70 }],
      ['Mix Check', { ceil: 75 }],
      ['Headroom −6', { ceil: 50 }],
      ['Mastering', { ceil: 92, in: 20, rel: 45 }],
      ['Demo Loud', { ceil: 92, in: 40, rel: 35 }],
    ),
  },
  reverb: {
    id: 'reverb',
    name: 'Reverb',
    knobs: [
      { key: 'size', label: 'SIZE', def: 55, show: pct },
      { key: 'decay', label: 'DECAY', def: 35, show: (v) => `${(0.2 + v * 0.08).toFixed(1)} s` },
      { key: 'pre', label: 'PRE-DELAY', def: 15, show: (v) => `${Math.round(v * 1.5)} ms` },
      { key: 'damp', label: 'DAMPING', def: 40, show: pct },
      { key: 'width', label: 'WIDTH', def: 80, show: pct },
      { key: 'mix', label: 'MIX', def: 25, show: pct },
    ],
    toEngine: (k, wet) => [
      k.size! / 100,
      0.2 + k.decay! * 0.08,
      k.damp! / 100,
      k.pre! * 1.5,
      k.width! / 100,
      wet ? 1 : k.mix! / 100,
      120,
      12000,
    ],
    presets: P(
      ['Natural Room', {}],
      ['Vocal Plate', { size: 45, decay: 25, pre: 20, damp: 25, width: 90 }],
      ['Big Hall', { size: 90, decay: 55, pre: 25, damp: 45 }],
      ['Drum Room', { size: 35, decay: 10, pre: 5, damp: 50 }],
      ['Small Booth', { size: 15, decay: 4, pre: 2, damp: 60, width: 50 }],
      ['Cathedral', { size: 100, decay: 95, pre: 35, damp: 40 }],
      ['Spring Tank', { size: 30, decay: 25, pre: 0, damp: 20, width: 40 }],
      ['Club', { size: 60, decay: 18, pre: 10, damp: 55 }],
      ['Stadium', { size: 100, decay: 70, pre: 60, damp: 35 }],
      ['Garage', { size: 45, decay: 15, pre: 8, damp: 30 }],
      ['Chamber', { size: 55, decay: 28, pre: 12, damp: 45 }],
      ['Ambient Wash', { size: 95, decay: 85, pre: 30, damp: 55, width: 100 }],
      ['Short Slap', { size: 20, decay: 2, pre: 40, damp: 30 }],
      ['Dark Hall', { size: 85, decay: 50, pre: 20, damp: 85 }],
      ['Bright Plate', { size: 40, decay: 22, pre: 15, damp: 10 }],
      ['Snare Splash', { size: 50, decay: 20, pre: 0, damp: 30 }],
      ['Piano Hall', { size: 75, decay: 35, pre: 18, damp: 45 }],
      ['Strings Space', { size: 85, decay: 45, pre: 22, damp: 50 }],
      ['Lo-Fi Room', { size: 30, decay: 12, pre: 4, damp: 90, width: 30 }],
      ['Gated 80s', { size: 50, decay: 6, pre: 0, damp: 20 }],
      ['Bathroom', { size: 18, decay: 14, pre: 2, damp: 10 }],
      ['Church', { size: 92, decay: 75, pre: 28, damp: 50 }],
      ['Concert Stage', { size: 70, decay: 30, pre: 16, damp: 40 }],
      ['Infinite', { size: 100, decay: 100, pre: 0, damp: 60, width: 100 }],
    ),
  },
  delay: {
    id: 'delay',
    name: 'Delay',
    knobs: [
      { key: 'time', label: 'TIME', def: 55, show: (v) => divOf(v)[1] },
      { key: 'fb', label: 'FEEDBACK', def: 35, show: pct },
      { key: 'mix', label: 'MIX', def: 25, show: pct },
      { key: 'lo', label: 'LOW CUT', def: 30, show: (v) => hz(log(v, 20, 1000)) },
      { key: 'hi', label: 'HIGH CUT', def: 60, show: (v) => hz(log(v, 1000, 18000)) },
      { key: 'spread', label: 'SPREAD', def: 30, show: pct },
    ],
    choices: {
      key: 'ping',
      label: 'MODE',
      options: [
        [0, 'STEREO'],
        [100, 'PING-PONG'],
      ],
    },
    toEngine: (k, wet) => [
      divOf(k.time!)[0],
      (k.fb! / 100) * 0.92,
      wet ? 1 : k.mix! / 100,
      (k.ping ?? 0) > 50 ? 1 : 0,
      log(k.lo!, 20, 1000),
      log(k.hi!, 1000, 18000),
      k.spread! / 100,
      0,
    ],
    presets: P(
      ['Tempo 1/8 dot', {}],
      ['Slapback', { time: 0, fb: 0, mix: 30 }],
      ['Quarter Echo', { time: 65, fb: 40 }],
      ['Eighth Echo', { time: 35, fb: 35 }],
      ['Dotted Eighth', { time: 55, fb: 45 }],
      ['Ping-Pong 1/8', { time: 35, fb: 45, ping: 100 }],
      ['Ping-Pong 1/4', { time: 65, fb: 50, ping: 100 }],
      ['Dub Echo', { time: 75, fb: 75, hi: 30, lo: 45 }],
      ['Tape Echo', { time: 60, fb: 55, hi: 35, spread: 10 }],
      ['Lo-Fi Echo', { time: 50, fb: 50, hi: 15, lo: 60 }],
      ['Vocal Throw', { time: 65, fb: 30, mix: 40 }],
      ['Wide Doubler', { time: 0, fb: 0, spread: 100, mix: 35 }],
      ['Long Trail', { time: 90, fb: 70 }],
      ['Triplet Bounce', { time: 15, fb: 45, ping: 100 }],
      ['Half Note', { time: 85, fb: 40 }],
      ['One Bar', { time: 100, fb: 35 }],
      ['Guitar Space', { time: 55, fb: 35, mix: 20 }],
      ['Synth Echo', { time: 45, fb: 50, spread: 60 }],
      ['Snare Echo', { time: 55, fb: 25, mix: 30, lo: 50 }],
      ['Runaway', { time: 50, fb: 98, mix: 30 }],
      ['Dark Repeats', { time: 60, fb: 50, hi: 10 }],
    ),
  },
  ducker: {
    id: 'ducker',
    name: 'Sidechain Ducker',
    sidechain: true,
    knobs: [
      { key: 'depth', label: 'DEPTH', def: 40, show: (v) => db(-lin(v, 0, 24)) },
      { key: 'att', label: 'ATTACK', def: 15, show: (v) => ms(log(v, 0.2, 50)) },
      { key: 'rel', label: 'RELEASE', def: 45, show: (v) => ms(log(v, 20, 800)) },
      { key: 'thr', label: 'THRESHOLD', def: 40, show: (v) => db(lin(v, -6, -60)) },
      { key: 'mix', label: 'MIX', def: 100, show: pct },
    ],
    toEngine: (k) => [
      lin(k.depth!, 0, 24),
      log(k.att!, 0.2, 50),
      log(k.rel!, 20, 800),
      lin(k.thr!, -6, -60),
      k.mix! / 100,
      0,
      0,
      0,
    ],
    presets: P(
      ['Classic Pump', {}],
      ['Subtle Dip', { depth: 15 }],
      ['Deep Pump', { depth: 70, rel: 55 }],
      ['Tight', { depth: 40, rel: 25 }],
      ['Long Swell', { depth: 50, rel: 75 }],
      ['House Pump', { depth: 55, rel: 50 }],
      ['EDM Pump', { depth: 75, rel: 55, att: 5 }],
      ['Bass Clear', { depth: 30, rel: 30 }],
      ['Pad Breath', { depth: 45, rel: 65 }],
      ['Trap 808 Duck', { depth: 35, rel: 35 }],
      ['Vocal Ducking', { depth: 25, att: 40, rel: 70, thr: 55 }],
      ['Hard Gate Feel', { depth: 100, att: 0, rel: 15 }],
      ['Gentle Bus', { depth: 12, rel: 45, mix: 70 }],
      ['Halftime Pump', { depth: 55, rel: 85 }],
      ['Snappy', { depth: 40, att: 0, rel: 20 }],
      ['Lazy', { depth: 40, att: 50, rel: 80 }],
      ['Kick Room', { depth: 25, rel: 25 }],
      ['Disco Pump', { depth: 45, rel: 45 }],
      ['Techno Pump', { depth: 60, rel: 40 }],
      ['Off', { depth: 0 }],
    ),
  },
  atmospheric: {
    id: 'atmospheric',
    name: 'ATMOSPHERIC',
    vrfx: true,
    knobs: [
      { key: 'float', label: 'FLOAT', def: 60, show: pct },
      { key: 'drift', label: 'DRIFT', def: 40, show: (v) => `${(0.05 + (v / 100) * 1.95).toFixed(2)} Hz` },
      { key: 'orbit', label: 'ORBIT', def: 70, show: pct },
      { key: 'sweep', label: 'AIR SWEEP', def: 55, show: pct },
      { key: 'shimmer', label: 'SHIMMER', def: 45, show: pct },
      { key: 'wah', label: 'WAH', def: 0, show: (v) => (v ? pct(v) : 'OFF') },
      { key: 'mix', label: 'MIX', def: 35, show: pct },
    ],
    toEngine: (k, wet) => [
      k.float! / 100,
      0.05 + (k.drift! / 100) * 1.95,
      k.orbit! / 100,
      k.sweep! / 100,
      k.shimmer! / 100,
      k.wah! / 100,
      wet ? 1 : k.mix! / 100,
      200,
    ],
    presets: P(
      ['Floating', {}],
      ['Cloud Drift', { float: 80, drift: 20, orbit: 60, sweep: 40 }],
      ['Slow Orbit', { orbit: 90, drift: 15, float: 40 }],
      ['Air Pad', { sweep: 70, shimmer: 60, mix: 45 }],
      ['Shimmer Strings', { shimmer: 85, float: 50, sweep: 35 }],
      ['Deep Space', { float: 90, orbit: 85, drift: 10, mix: 55 }],
      ['Wide Halo', { orbit: 100, shimmer: 50, float: 50 }],
      ['Gentle Motion', { float: 30, orbit: 35, sweep: 25, mix: 25 }],
      ['Underwater', { float: 70, sweep: 80, shimmer: 10, drift: 25 }],
      ['Dream Keys', { float: 55, shimmer: 65, orbit: 55 }],
      ['Spin Cycle', { orbit: 100, drift: 85 }],
      ['Breathing', { sweep: 85, drift: 30, float: 30 }],
      ['Crystal', { shimmer: 100, sweep: 50, float: 20 }],
      ['Ghost Choir', { float: 85, shimmer: 70, orbit: 70, mix: 50 }],
      ['Subtle Air', { float: 20, orbit: 25, sweep: 20, shimmer: 25, mix: 20 }],
      ['Lush', { float: 70, orbit: 70, shimmer: 70, sweep: 60, mix: 50 }],
      ['Wah Funk', { wah: 70, sweep: 80, drift: 60, mix: 60, float: 20 }],
      ['Wah Drift', { wah: 50, sweep: 65, drift: 25, mix: 50 }],
      ['Auto-Wah Fast', { wah: 80, sweep: 90, drift: 85, mix: 70 }],
      ['Talking Pad', { wah: 60, sweep: 75, drift: 45, float: 40 }],
      ['Wah Shimmer', { wah: 40, shimmer: 70, sweep: 60 }],
      ['Slow Wah', { wah: 65, sweep: 70, drift: 10, mix: 55 }],
      ['Twilight', { float: 60, drift: 20, orbit: 80, sweep: 45, shimmer: 55, mix: 40 }],
      ['Aurora', { float: 75, drift: 35, orbit: 90, sweep: 60, shimmer: 80, mix: 45 }],
    ),
  },
  saturator: {
    id: 'saturator',
    name: 'Saturator',
    knobs: [
      { key: 'drive', label: 'DRIVE', def: 30, show: (v) => db(lin(v, 0, 30)) },
      { key: 'tone', label: 'TONE', def: 50, show: (v) => (v < 45 ? 'DARK' : v > 55 ? 'BRIGHT' : 'FLAT') },
      { key: 'mix', label: 'MIX', def: 100, show: pct },
      { key: 'out', label: 'OUTPUT', def: 50, show: (v) => db(lin(v, -12, 12)) },
    ],
    toEngine: (k) => [
      lin(k.drive!, 0, 30),
      (k.tone! - 50) / 50,
      k.mix! / 100,
      lin(k.out!, -12, 12),
      0,
      0,
      0,
      0,
    ],
    presets: P(
      ['Warm', {}],
      ['Tape', { drive: 25, tone: 40 }],
      ['Tube', { drive: 40, tone: 55 }],
      ['808 Grit', { drive: 55, tone: 50, out: 42 }],
      ['Bass Fur', { drive: 45, tone: 45, mix: 70 }],
      ['Drum Crush', { drive: 75, mix: 50, out: 40 }],
      ['Vocal Heat', { drive: 20, tone: 58 }],
      ['Piano Glow', { drive: 18, tone: 45 }],
      ['Fuzz', { drive: 100, tone: 60, out: 35 }],
      ['Edge', { drive: 60, tone: 70, out: 40 }],
      ['Subtle', { drive: 10 }],
      ['Lo-Fi', { drive: 65, tone: 20, out: 42 }],
      ['Bright Crunch', { drive: 50, tone: 80, out: 42 }],
      ['Parallel Dirt', { drive: 80, mix: 35 }],
      ['Console', { drive: 12, tone: 52 }],
      ['Hot Mic', { drive: 35, tone: 65 }],
      ['Speaker Break', { drive: 90, tone: 35, out: 35 }],
      ['Kick Thump', { drive: 40, tone: 30 }],
      ['Snare Snarl', { drive: 55, tone: 70 }],
      ['Synth Bite', { drive: 50, tone: 62, out: 44 }],
    ),
  },
  filter: {
    id: 'filter',
    name: 'Filter',
    knobs: [
      { key: 'cut', label: 'CUTOFF', def: 70, show: (v) => hz(log(v, 40, 18000)) },
      { key: 'res', label: 'RESONANCE', def: 20, show: pct },
      { key: 'rate', label: 'LFO RATE', def: 0, show: (v) => (v ? `${lin(v, 0, 8).toFixed(2)} Hz` : 'OFF') },
      { key: 'depth', label: 'LFO DEPTH', def: 0, show: (v) => `${lin(v, 0, 4).toFixed(1)} oct` },
      { key: 'mix', label: 'MIX', def: 100, show: pct },
      { key: 'drive', label: 'DRIVE', def: 0, show: (v) => db(lin(v, 0, 18)) },
    ],
    choices: {
      key: 'mode',
      label: 'TYPE',
      options: [
        [0, 'LOW-PASS'],
        [50, 'HIGH-PASS'],
        [100, 'BAND-PASS'],
      ],
    },
    toEngine: (k) => [
      (k.mode ?? 0) > 75 ? 2 : (k.mode ?? 0) > 25 ? 1 : 0,
      log(k.cut!, 40, 18000),
      (k.res! / 100) * 0.95,
      lin(k.rate!, 0, 8),
      lin(k.depth!, 0, 4),
      k.mix! / 100,
      lin(k.drive!, 0, 18),
      0,
    ],
    presets: P(
      ['Open Low-Pass', {}],
      ['Muffled', { cut: 35 }],
      ['Telephone', { mode: 100, cut: 60, res: 40 }],
      ['Thin', { mode: 50, cut: 45 }],
      ['Acid Squelch', { cut: 40, res: 85, drive: 40 }],
      ['Slow Sweep', { cut: 50, res: 50, rate: 2, depth: 60 }],
      ['Fast Wobble', { cut: 45, res: 60, rate: 40, depth: 50 }],
      ['Dubstep Wob', { cut: 40, res: 70, rate: 25, depth: 75, drive: 35 }],
      ['Hi-Pass Build', { mode: 50, cut: 70, res: 30 }],
      ['Band Sweep', { mode: 100, cut: 55, res: 60, rate: 5, depth: 50 }],
      ['Dark Pad', { cut: 30, res: 15 }],
      ['Bright Edge', { mode: 50, cut: 25, res: 35 }],
      ['Resonant Peak', { cut: 55, res: 80 }],
      ['Radio Band', { mode: 100, cut: 62, res: 30 }],
      ['Drum Thin', { mode: 50, cut: 50 }],
      ['Bass Only', { cut: 15, res: 20 }],
      ['Filtered Loop', { cut: 42, res: 45, rate: 10, depth: 30 }],
      ['Underwater', { cut: 25, res: 30, rate: 3, depth: 20 }],
      ['Trance Gate-ish', { cut: 50, res: 40, rate: 55, depth: 80 }],
      ['Lo-Fi Box', { mode: 100, cut: 50, res: 20, drive: 30 }],
    ),
  },
};

/** Knob values for a preset (unset knobs take their default). */
export function presetKnobs(id: EffectId, name: string): Record<string, number> {
  const d = EFFECTS[id];
  const pr = d.presets.find(([n]) => n === name)?.[1] ?? {};
  const out: Record<string, number> = {};
  for (const k of d.knobs) out[k.key] = pr[k.key] ?? k.def;
  if (d.choices) out[d.choices.key] = pr[d.choices.key] ?? d.choices.options[0]![0];
  return out;
}

/** Fill any missing knob with its default. */
export function knobValues(id: EffectId, params?: Record<string, number>): Record<string, number> {
  const out = presetKnobs(id, EFFECTS[id].presets[0]![0]);
  return { ...out, ...(params ?? {}) };
}
