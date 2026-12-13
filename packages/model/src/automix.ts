/**
 * AutoMix (W09): detect each track's role, then apply one of 20 style tables scaled by Intensity.
 * Locked tracks are never touched; the whole run is one undo step (the caller wraps it in store.edit);
 * the mix before the first run is kept so RESET MIX and A/B "Original" can bring it back.
 */
import { isDrumSound } from './families';
import type { FinishState, Insert, MixState, Song, Track } from './types';

export type Role =
  | 'kick'
  | 'snare'
  | 'hats'
  | 'cymbals'
  | 'perc'
  | 'sub'
  | 'bass'
  | 'keys'
  | 'guitar'
  | 'strings'
  | 'brass'
  | 'pad'
  | 'lead'
  | 'vocal'
  | 'fx';

export const ROLE_LABEL: Record<Role, string> = {
  kick: 'Drums · kick',
  snare: 'Drums · snare',
  hats: 'Drums · hats',
  cymbals: 'Drums · cymbals',
  perc: 'Percussion',
  sub: 'Bass · sub',
  bass: 'Bass',
  keys: 'Harmony · keys',
  guitar: 'Harmony · guitar',
  strings: 'Harmony · strings',
  brass: 'Brass',
  pad: 'Harmony · pad',
  lead: 'Lead',
  vocal: 'Vocal',
  fx: 'Effects',
};

const GM_ROLE: Role[] = [
  'keys',
  'keys',
  'keys',
  'guitar',
  'bass',
  'strings',
  'strings',
  'brass',
  'lead',
  'lead',
  'lead',
  'pad',
  'pad',
  'keys',
  'perc',
  'fx',
];

/** What a track does in the mix, from its sound (and its name for audio tracks). */
export function roleOf(t: Track): Role {
  if (/vocal|vox|voice|sing/i.test(t.name)) return 'vocal';
  if (/riser|sweep|impact|whoosh|\bfx\b/i.test(t.name)) return 'fx';
  const inst = t.instrument;
  if (inst.type === 'kit' || isDrumSound(inst)) {
    const p = Number(inst.id.split(':')[1] ?? t.kitPiece ?? 36);
    if (p === 35 || p === 36) return 'kick';
    if ([37, 38, 39, 40].includes(p)) return 'snare';
    if ([42, 44, 46].includes(p)) return 'hats';
    if ([49, 51, 52, 53, 55, 57, 59].includes(p)) return 'cymbals';
    return 'perc';
  }
  if (inst.type === 'vrfx') return inst.id === 'halo-subs' ? 'sub' : 'perc';
  if (inst.id === 'gm-perc') return 'perc';
  if (inst.type === 'audio') return 'vocal';
  if (inst.type === 'sampler') {
    const id = inst.id;
    if (/piano|harpsichord|marimba|vibra|xylo|glock|bells|kalimba|organ/.test(id)) return 'keys';
    if (/violin|viola|cello|contrabass|strings|pizz|harp/.test(id)) return 'strings';
    if (/trumpet|trombone|tuba|horn/.test(id)) return 'brass';
    if (/sax|recorder|harmonica|flute|clarinet/.test(id)) return 'lead';
    if (/timpani|kit/.test(id)) return 'perc';
    return 'keys';
  }
  return GM_ROLE[Math.floor(((inst.program ?? 1) - 1) / 8)] ?? 'keys';
}

/** Per role: [level dB, low dB, mid dB, high dB, send A 0–1, send B 0–1]. */
type Cell = [number, number, number, number, number, number];
export interface StyleDef {
  name: string;
  desc: string;
  roles: Partial<Record<Role, Cell>>;
  /** Sidechain pump: duck bass, sub and pads from the kick (0–1). */
  pump: number;
  /** Compressor preset on drums, bass and vocals (empty = none). */
  drumComp: string;
  bassComp: string;
  vocalComp: string;
  /** Stereo spread of panned parts (0–1.3). */
  spread: number;
  /** FINISH chain flavour: tone low/high dB, glue 0–1, warmth 0–1, width 0–1. */
  master: { lo: number; hi: number; glue: number; warmth: number; width: number };
  target: NonNullable<FinishState['target']>;
}

const N: Cell = [0, 0, 0, 0, 0, 0];
/** Neutral starting balance by role (dB under the kick, light reverb on melodic parts). */
const BASE: Record<Role, Cell> = {
  kick: [0, 1, -1, 0, 0, 0],
  snare: [-2, 0, 0, 1, 0.08, 0],
  hats: [-9, -6, 0, 1, 0.03, 0],
  cymbals: [-11, -6, 0, 0, 0.05, 0],
  perc: [-8, -3, 0, 1, 0.08, 0.02],
  sub: [-2, 2, -2, -3, 0, 0],
  bass: [-3, 1, 1, -2, 0, 0],
  keys: [-7, -2, 0, 1, 0.12, 0.04],
  guitar: [-7, -3, 1, 1, 0.1, 0.05],
  strings: [-8, -2, 0, 1, 0.2, 0],
  brass: [-7, -2, 1, 1, 0.12, 0],
  pad: [-11, -4, -1, 0, 0.25, 0.08],
  lead: [-5, -3, 1, 2, 0.12, 0.08],
  vocal: [-3, -3, 1, 2, 0.15, 0.08],
  fx: [-12, -4, 0, 0, 0.2, 0.15],
};

const S = (
  name: string,
  desc: string,
  roles: Partial<Record<Role, Cell>>,
  o: Partial<Omit<StyleDef, 'name' | 'desc' | 'roles'>> = {},
): StyleDef => ({
  name,
  desc,
  roles,
  pump: 0,
  drumComp: 'Punch Comp',
  bassComp: 'Bass Even',
  vocalComp: 'Vocal Smooth',
  spread: 1,
  master: { lo: 0.5, hi: 1, glue: 0.4, warmth: 0.2, width: 0.3 },
  target: 'stream',
  ...o,
});

/** Differences from BASE for each style (added on top, scaled by Intensity). Descriptions from the MixMaster mockup. */
export const STYLES: StyleDef[] = [
  S(
    'Pop',
    'Vocal forward and polished, bright top end, tight and controlled low end.',
    {
      vocal: [2, -1, 1, 2, 0.05, 0.04],
      snare: [1, 0, 1, 2, 0.05, 0],
      hats: [1, 0, 0, 2, 0, 0],
      bass: [0, 0, 1, 0, 0, 0],
    },
    { master: { lo: 0.5, hi: 2, glue: 0.5, warmth: 0.2, width: 0.4 } },
  ),
  S(
    'Hip-Hop/Trap',
    'Booming 808s and a punchy kick, crisp rolling hi-hats, vocals centered and up front.',
    {
      kick: [1, 2, -2, 1, 0, 0],
      sub: [2, 3, -2, -2, 0, 0],
      hats: [2, 0, 0, 3, 0, 0],
      vocal: [2, -2, 1, 2, -0.05, 0.03],
      keys: [-2, -2, -1, 0, 0.05, 0],
    },
    {
      drumComp: 'Kick Tighten',
      pump: 0.2,
      master: { lo: 2, hi: 1.5, glue: 0.5, warmth: 0.35, width: 0.3 },
      target: 'stream',
    },
  ),
  S(
    'R&B',
    'Smooth and warm, silky vocals forward, rich low end, gentle compression.',
    {
      vocal: [2, -1, 0, 1, 0.1, 0.05],
      bass: [1, 2, 0, -2, 0, 0],
      keys: [0, 1, -1, -1, 0.05, 0],
      pad: [1, 0, 0, -1, 0.1, 0],
    },
    { drumComp: 'Gentle', master: { lo: 1.5, hi: 0.5, glue: 0.4, warmth: 0.45, width: 0.35 } },
  ),
  S(
    'Rock',
    'Punchy live-style drums, solid bass and guitars in the middle, vocals cutting through.',
    {
      kick: [1, 1, -1, 2, 0, 0],
      snare: [2, 1, 1, 2, 0.08, 0],
      guitar: [3, -1, 2, 1, 0, 0],
      bass: [1, 0, 2, 0, 0, 0],
      vocal: [1, -2, 2, 1, 0, 0.03],
    },
    { drumComp: 'Drum Smash', master: { lo: 1, hi: 1, glue: 0.6, warmth: 0.4, width: 0.25 }, spread: 1.1 },
  ),
  S(
    'Metal',
    'Tight punchy kick, dense wall of sound, scooped mids, loud but controlled.',
    {
      kick: [2, 0, -3, 4, 0, 0],
      snare: [2, 0, -1, 3, 0.04, 0],
      guitar: [3, 0, -3, 2, -0.05, 0],
      bass: [1, 1, 1, -1, 0, 0],
      cymbals: [1, 0, 0, 1, 0, 0],
    },
    {
      drumComp: 'Drum Smash',
      bassComp: 'Bass Squash',
      master: { lo: 1, hi: 2, glue: 0.7, warmth: 0.5, width: 0.35 },
      target: 'loud',
      spread: 1.2,
    },
  ),
  S(
    'Country',
    'Vocals and acoustic instruments up front, natural dynamics, warm room reverb.',
    {
      vocal: [2, -1, 1, 1, 0.08, 0.02],
      guitar: [2, 0, 1, 1, 0.05, 0],
      keys: [1, 0, 0, 0, 0.05, 0],
      snare: [-1, 0, 0, 0, 0.1, 0],
    },
    { drumComp: 'Gentle', master: { lo: 0.5, hi: 1, glue: 0.3, warmth: 0.3, width: 0.25 } },
  ),
  S(
    'Folk',
    'Intimate and fairly dry, acoustic warmth, gentle compression.',
    {
      vocal: [2, 0, 1, 0, -0.05, -0.05],
      guitar: [2, 1, 0, 0, -0.05, -0.04],
      strings: [0, 0, 0, 0, -0.05, 0],
      hats: [-3, 0, 0, -1, 0, 0],
    },
    {
      drumComp: 'Transparent',
      master: { lo: 0.5, hi: 0, glue: 0.2, warmth: 0.3, width: 0.15 },
      target: 'apple',
    },
  ),
  S(
    'Jazz',
    'Natural dynamics, very light compression, realistic stereo placement, room ambience.',
    {
      kick: [-3, 0, 0, -1, 0.05, 0],
      snare: [-2, 0, 0, 0, 0.1, 0],
      cymbals: [3, 0, 0, 1, 0.05, 0],
      bass: [0, 1, 1, -1, 0.03, 0],
      keys: [2, 0, 0, 0, 0.08, 0],
      brass: [2, 0, 1, 0, 0.08, 0],
    },
    {
      drumComp: '',
      bassComp: '',
      vocalComp: 'Gentle',
      master: { lo: 0, hi: 0, glue: 0.15, warmth: 0.2, width: 0.2 },
      target: 'apple',
      spread: 1.2,
    },
  ),
  S(
    'Latin',
    'Percussion forward with congas panned wide, bright and lively, light compression.',
    {
      perc: [4, 0, 1, 2, 0.04, 0],
      keys: [1, 0, 0, 1, 0.04, 0],
      brass: [2, 0, 1, 2, 0.05, 0],
      bass: [1, 1, 1, 0, 0, 0],
    },
    { drumComp: 'Gentle', spread: 1.3, master: { lo: 0.5, hi: 1.5, glue: 0.35, warmth: 0.25, width: 0.4 } },
  ),
  S(
    'Reggaeton',
    'Dembow drum groove forward, deep bass, bright vocals, tight and loud.',
    {
      kick: [2, 2, -1, 1, 0, 0],
      snare: [2, 0, 1, 2, 0.04, 0],
      sub: [2, 2, -2, -2, 0, 0],
      bass: [1, 2, 0, -1, 0, 0],
      vocal: [2, -2, 1, 3, 0, 0.04],
    },
    {
      drumComp: 'Punch Comp',
      pump: 0.25,
      master: { lo: 1.5, hi: 2, glue: 0.55, warmth: 0.3, width: 0.35 },
      target: 'loud',
    },
  ),
  S(
    'Disco',
    'Punchy four-on-the-floor kick, bright hi-hats, warm forward bass, plate reverb on keys and strings.',
    {
      kick: [1, 1, -1, 1, 0, 0],
      hats: [2, 0, 0, 3, 0, 0],
      bass: [2, 1, 2, 0, 0, 0],
      keys: [1, 0, 0, 1, 0.1, 0],
      strings: [1, 0, 0, 2, 0.1, 0],
    },
    { drumComp: 'Punch Comp', master: { lo: 1, hi: 1.5, glue: 0.45, warmth: 0.35, width: 0.4 } },
  ),
  S(
    'House',
    'Steady four-on-the-floor kick, groovy bass, open hats, warm and danceable.',
    {
      kick: [2, 2, -2, 0, 0, 0],
      hats: [1, 0, 0, 2, 0, 0],
      bass: [1, 2, 0, -1, 0, 0],
      pad: [0, 0, 0, 0, 0.05, 0.05],
    },
    { pump: 0.45, master: { lo: 1.5, hi: 1, glue: 0.5, warmth: 0.3, width: 0.4 }, target: 'loud' },
  ),
  S(
    'EDM',
    'Big wide leads, strong sidechain pump, bright energetic top end, loud master.',
    {
      kick: [2, 2, -2, 1, 0, 0],
      lead: [2, 0, 0, 3, 0.05, 0.08],
      pad: [1, 0, 0, 2, 0.1, 0.05],
      sub: [1, 2, -2, -2, 0, 0],
    },
    {
      pump: 0.75,
      master: { lo: 1.5, hi: 2.5, glue: 0.6, warmth: 0.3, width: 0.6 },
      target: 'loud',
      spread: 1.2,
    },
  ),
  S(
    'Techno',
    'Hypnotic driving kick, tight low end, dark spacious effects, steady and relentless.',
    {
      kick: [3, 2, -2, 0, 0, 0],
      hats: [0, 0, 0, 1, 0.05, 0.08],
      perc: [0, 0, 0, 0, 0.1, 0.1],
      pad: [-1, 0, 0, -2, 0.15, 0.1],
      bass: [0, 1, 0, -2, 0, 0],
    },
    { pump: 0.5, master: { lo: 1.5, hi: -0.5, glue: 0.55, warmth: 0.35, width: 0.4 }, target: 'loud' },
  ),
  S(
    'Rave',
    'High energy and loud, bright synth stabs, big reverb, aggressive limiting.',
    {
      lead: [2, 0, 1, 3, 0.15, 0.05],
      keys: [1, 0, 1, 2, 0.15, 0],
      kick: [2, 2, -1, 1, 0, 0],
      pad: [1, 0, 0, 2, 0.15, 0],
    },
    { pump: 0.5, master: { lo: 1.5, hi: 2.5, glue: 0.7, warmth: 0.45, width: 0.55 }, target: 'loud' },
  ),
  S(
    'Dubstep',
    'Sub bass and kick lead the mix, heavy sidechain pumping, wide aggressive synths, hard limiting.',
    {
      sub: [3, 3, -2, -3, 0, 0],
      kick: [2, 2, -2, 2, 0, 0],
      snare: [2, 0, 1, 3, 0.1, 0],
      lead: [1, 0, 2, 2, 0, 0.05],
    },
    {
      pump: 0.8,
      bassComp: 'Bass Squash',
      master: { lo: 2, hi: 2, glue: 0.7, warmth: 0.5, width: 0.5 },
      target: 'loud',
    },
  ),
  S(
    'BroStep',
    'Growling mid-range basses up front, massive drops, heavy compression and limiting.',
    {
      bass: [3, 0, 4, 2, 0, 0],
      sub: [1, 2, -2, -3, 0, 0],
      snare: [2, 0, 1, 3, 0.08, 0],
      kick: [1, 2, -2, 1, 0, 0],
    },
    {
      pump: 0.6,
      drumComp: 'Drum Smash',
      bassComp: 'Bass Squash',
      master: { lo: 1.5, hi: 2.5, glue: 0.8, warmth: 0.6, width: 0.5 },
      target: 'loud',
    },
  ),
  S(
    'Orchestral',
    'Natural concert-hall balance, realistic seating across the stereo field, big dynamics, minimal compression.',
    {
      strings: [3, 0, 0, 0, 0.15, 0],
      brass: [1, 0, 0, 0, 0.15, 0],
      keys: [0, 0, 0, 0, 0.15, 0],
      perc: [-2, 0, 0, 0, 0.15, 0],
      kick: [-4, 0, 0, 0, 0.1, 0],
    },
    {
      drumComp: '',
      bassComp: '',
      vocalComp: '',
      spread: 1.3,
      master: { lo: 0, hi: 0.5, glue: 0.1, warmth: 0.1, width: 0.35 },
      target: 'apple',
    },
  ),
  S(
    'Symphonic Band',
    'Woodwinds and brass blended like a concert band on stage, natural hall reverb and dynamics.',
    {
      brass: [3, 0, 1, 0, 0.15, 0],
      lead: [2, 0, 1, 0, 0.15, 0],
      perc: [0, 0, 0, 0, 0.12, 0],
      strings: [0, 0, 0, 0, 0.12, 0],
    },
    {
      drumComp: '',
      bassComp: '',
      vocalComp: '',
      spread: 1.2,
      master: { lo: 0, hi: 0.5, glue: 0.15, warmth: 0.15, width: 0.3 },
      target: 'apple',
    },
  ),
  S(
    'Marching Band',
    'Drumline and brass forward, punchy and outdoor-bright, wide field-style stereo.',
    {
      snare: [3, 0, 1, 3, -0.05, 0],
      kick: [2, 1, 0, 1, -0.05, 0],
      cymbals: [1, 0, 0, 2, 0, 0],
      brass: [3, 0, 2, 2, -0.05, 0],
      perc: [2, 0, 0, 2, 0, 0],
    },
    { drumComp: 'Snare Snap', spread: 1.3, master: { lo: 0.5, hi: 2, glue: 0.45, warmth: 0.25, width: 0.5 } },
  ),
];

export const styleByName = (n: string | undefined) => STYLES.find((s) => s.name === n) ?? STYLES[0]!;

/** Pans by role; repeated roles spread left/right. */
function panFor(role: Role, nth: number, spread: number): number {
  const alt = nth % 2 ? -1 : 1,
    step = Math.ceil(nth / 2);
  const base: Partial<Record<Role, number>> = {
    hats: 0.25,
    cymbals: -0.2,
    perc: 0.35 * alt * step,
    keys: -0.25,
    guitar: 0.35 * alt,
    strings: 0.3 * alt,
    brass: -0.3 * alt,
    pad: 0.15 * alt,
    fx: 0.4 * alt,
    lead: 0.1 * alt * step,
  };
  return Math.max(-1, Math.min(1, (base[role] ?? 0) * spread));
}

export function mixStateOf(song: Song): MixState {
  return {
    tracks: Object.fromEntries(
      song.tracks.map((t) => [
        t.id,
        {
          fader: t.fader,
          pan: t.pan,
          sends: { ...t.sends },
          eq: t.eq ? { ...t.eq } : undefined,
          mute: t.mute,
          solo: t.solo,
          quickEq: { ...t.quickEq },
          inserts: t.inserts.map((i) => ({ ...i, params: i.params ? { ...i.params } : undefined })),
        },
      ]),
    ),
    master: { fader: song.console.master?.fader ?? 0 },
  };
}

/** Puts a saved mix back on the tracks it covers (mutes and solos included). */
export function restoreMix(song: Song, m: MixState) {
  for (const t of song.tracks) {
    const s = m.tracks[t.id];
    if (!s) continue;
    t.fader = s.fader;
    t.pan = s.pan;
    t.sends = { ...s.sends };
    t.mute = s.mute;
    t.solo = s.solo;
    if (s.eq) t.eq = { ...s.eq };
    else delete t.eq;
    if (s.quickEq) t.quickEq = { ...s.quickEq };
    if (s.inserts) t.inserts = s.inserts.map((i) => ({ ...i }));
  }
  if (song.console.master) song.console.master.fader = m.master.fader;
}

/** Runs AutoMix on a song draft. Returns how many tracks it changed. */
export function applyAutoMix(song: Song, styleName: string, intensity: number): number {
  const st = styleByName(styleName),
    k = Math.max(0, Math.min(100, intensity)) / 100;
  song.finish.original ??= mixStateOf(song);
  // Start every unlocked track from the original mix so runs don't pile up.
  const orig = song.finish.original;
  const kick = song.tracks.find((t) => roleOf(t) === 'kick');
  const seen: Partial<Record<Role, number>> = {};
  let changed = 0;
  for (const t of song.tracks) {
    if (t.automixLocked) continue;
    const role = roleOf(t),
      nth = (seen[role] = (seen[role] ?? -1) + 1);
    const b = BASE[role],
      d = st.roles[role] ?? N;
    const o = orig.tracks[t.id];
    const c = b.map((v, i) => v + d[i]!) as Cell;
    // Level: move from the track's original fader toward the style level.
    const from = o?.fader ?? 0;
    t.fader = Math.round((from + (c[0] - from) * k) * 10) / 10;
    t.pan = Math.round(panFor(role, nth, st.spread) * k * 100) / 100;
    t.eq = {
      low: Math.round(c[1] * k * 10) / 10,
      mid: Math.round(c[2] * k * 10) / 10,
      high: Math.round(c[3] * k * 10) / 10,
    };
    t.sends = {
      A: Math.round(Math.max(0, c[4]) * k * 1000) / 1000,
      B: Math.round(Math.max(0, c[5]) * k * 1000) / 1000,
    };
    // Quick low cut on everything that isn't bass or kick.
    if (!['kick', 'sub', 'bass'].includes(role))
      t.quickEq = {
        ...t.quickEq,
        lowCutOn: k > 0.2,
        lowCutHz: role === 'hats' || role === 'cymbals' ? 300 : role === 'vocal' ? 100 : 75,
      };
    // Inserts: keep the user's, replace AutoMix's own.
    t.inserts = t.inserts.filter((i) => !i.auto);
    const comp = ['kick', 'snare', 'hats', 'cymbals', 'perc'].includes(role)
      ? st.drumComp
      : role === 'bass' || role === 'sub'
        ? st.bassComp
        : role === 'vocal'
          ? st.vocalComp
          : '';
    if (comp && k > 0.15)
      t.inserts.push({ type: 'stock', id: 'comp', bypass: false, preset: comp, auto: true } as Insert);
    if (st.pump * k > 0.1 && kick && kick.id !== t.id && ['sub', 'bass', 'pad', 'lead'].includes(role)) {
      t.inserts.push({
        type: 'stock',
        id: 'ducker',
        bypass: false,
        auto: true,
        sidechain: kick.id,
        params: { depth: Math.round(st.pump * k * 70), att: 10, rel: 45, thr: 40, mix: 100 },
      } as Insert);
    }
    t.automixWhy = whyLines(t, role, st.name, comp, k);
    changed++;
  }
  // MONO BASS keeps the low end in the middle (Windows: AutoMix turns it on; RESET puts the old value back).
  const m = song.console.master;
  if (m && m.monoBassBefore === undefined) m.monoBassBefore = !!m.monoBass;
  if (m) {
    m.monoBass = true;
    m.automixWhy =
      'MONO BASS on: everything under 120 Hz plays in the middle, so the low end stays solid on every speaker.';
  }
  const f = song.finish;
  f.style = st.name;
  f.applied = st.name;
  f.intensity = intensity;
  f.master ??= true;
  f.chain ??= { eq: true, comp: true, sat: true, width: true, lim: true };
  f.target ??= st.target;
  f.tone = {
    lo: st.master.lo * k,
    hi: st.master.hi * k,
    glue: st.master.glue * k,
    warmth: st.master.warmth * k,
    width: st.master.width * k,
  };
  return changed;
}

const signed = (db: number) => `${db > 0 ? '+' : db < 0 ? '−' : ''}${Math.abs(db).toFixed(1)} dB`;
const panWord = (p: number) =>
  Math.abs(p) < 0.01 ? 'centre' : `${p < 0 ? 'L' : 'R'}${Math.round(Math.abs(p) * 100)}`;

/** WHY? — one line per AutoMix move on a track, in plain words (shown on the MIXER strip and in AUTOMIX: WHY?). */
function whyLines(t: Track, role: Role, style: string, comp: string, k: number): string {
  const what = ROLE_LABEL[role].toLowerCase();
  const out = [
    `${style}: treated as ${what}.`,
    `Level ${signed(t.fader)}: where ${what} sits in a ${style} mix.`,
  ];
  out.push(
    Math.abs(t.pan) < 0.01
      ? 'Pan centre: it anchors the mix.'
      : `Pan ${panWord(t.pan)}: room for the parts around it.`,
  );
  if (t.quickEq.lowCutOn && !['kick', 'sub', 'bass'].includes(role))
    out.push(
      `Low cut ${t.quickEq.lowCutHz} Hz: clears rumble it doesn't need, so the bass and kick stay clean.`,
    );
  const eq = t.eq;
  if (eq && (Math.abs(eq.low) >= 0.1 || Math.abs(eq.mid) >= 0.1 || Math.abs(eq.high) >= 0.1))
    out.push(
      `EQ low ${signed(eq.low)}, mid ${signed(eq.mid)}, high ${signed(eq.high)}: its own space in the mix.`,
    );
  if (t.sends.A > 0.001) out.push(`Reverb send ${Math.round(t.sends.A * 100)} %: a room around it.`);
  if (t.sends.B > 0.001) out.push(`Delay send ${Math.round(t.sends.B * 100)} %: echoes that fill the gaps.`);
  if (comp && k > 0.15) out.push(`Compressor "${comp}": a steadier level.`);
  if (t.inserts.some((i) => i.auto && i.id === 'ducker'))
    out.push('Sidechain Ducker keyed by the kick: it dips on each kick so the low end stays clear.');
  return out.join('\n');
}

/** RESET MIX: back to the mix before AutoMix (AutoMix's own inserts go; the user's stay). */
export function resetAutoMix(song: Song) {
  const o = song.finish.original;
  if (!o) return;
  restoreMix(song, o);
  for (const t of song.tracks) {
    t.inserts = t.inserts.filter((i) => !i.auto);
    delete t.automixWhy;
  }
  const m = song.console.master;
  if (m) {
    if (m.monoBassBefore !== undefined) m.monoBass = m.monoBassBefore;
    delete m.monoBassBefore;
    delete m.automixWhy;
  }
  delete song.finish.original;
  delete song.finish.applied;
  delete song.finish.tone;
}

export const TARGETS: Record<
  NonNullable<FinishState['target']>,
  { name: string; lufs: number; ceiling: number; note: string }
> = {
  stream: {
    name: 'Spotify / YouTube',
    lufs: -14,
    ceiling: -1,
    note: 'Spotify and YouTube turn songs up or down to about −14 LUFS.',
  },
  soundcloud: {
    name: 'SoundCloud',
    lufs: -14,
    ceiling: -1,
    note: 'SoundCloud now normalizes to about −14 LUFS. Ceiling stays at −1 dBTP so its MP3/AAC conversion does not clip.',
  },
  apple: {
    name: 'Apple Music',
    lufs: -16,
    ceiling: -1,
    note: 'Apple Music Sound Check plays songs at about −16 LUFS.',
  },
  podcast: {
    name: 'Podcast',
    lufs: -16,
    ceiling: -1,
    note: 'Podcasts and spoken word: Apple and Spotify podcasts play at about −16 LUFS. MONO CHECK before you send it.',
  },
  loud: {
    name: 'CD / Club',
    lufs: -9,
    ceiling: -1,
    note: 'For CDs, DJ sets and club files: as loud as it goes cleanly. Streaming services will turn this version down; SOFT CLIP helps it get there.',
  },
};
