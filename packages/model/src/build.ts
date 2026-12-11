/**
 * BEAT GRID edits (Windows src/model/BuildEdits.*, BeatTools.*, Arp.*): Pattern length and step size,
 * new / copy Pattern, copy and paste a stretch of steps, remove a track, Euclid, FILL, VARIATION
 * and the arpeggiator. Every function changes a song draft inside one `store.edit`.
 */
import type { ArpSettings, Block, Note, Part, Song, Step, Track } from './types';
import { uniqueId } from './arrange';

export const MAX_PATTERN_BARS = 16;
/** Steps per beat: 1 = 1/4, 2 = 1/8, 4 = 1/16, 8 = 1/32, 3 = 1/8T, 6 = 1/16T, 12 = 1/32T (Windows "approved 10"). */
export const RESOLUTIONS = [1, 2, 4, 8, 3, 6, 12] as const;
export const isResolution = (spb: number) => (RESOLUTIONS as readonly number[]).includes(spb);
export function resolutionName(spb: number): string {
  const straight: Record<number, string> = { 1: '1/4', 2: '1/8', 4: '1/16', 8: '1/32' };
  const triplet: Record<number, string> = { 3: '1/8T', 6: '1/16T', 12: '1/32T' };
  return straight[spb] ?? triplet[spb] ?? `${spb}/beat`;
}
/** A pad is as wide as the time it lasts, counted in 1/16 squares (1/32 = 0.5, 1/8 = 2, 1/16T = ⅔ …). */
export const padWidthInSquares = (spb: number) => 4 / (spb > 0 ? spb : 4);

const spbOf = (b: Block) => Math.max(1, b.stepsPerBeat || 4);
export const stepsPerBar = (b: Block) => spbOf(b) * 4;
/** Pattern length in bars (½ for a half-bar Pattern). */
export const patternBars = (b: Block) => b.lengthSteps / stepsPerBar(b);

export function partOf(b: Block, trackId: string): Part {
  let p = b.parts.find((x) => x.trackId === trackId);
  if (!p) {
    p = { trackId, steps: [], notes: [] };
    b.parts.push(p);
  }
  return p;
}
const newStep = (i: number, vel: number): Step => ({
  i,
  vel: clamp(vel, 1, 127),
  chance: 100,
  ratchet: 1,
  nudgeMs: 0,
});
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Turns a step on (with `vel`) or off. */
export function toggleStep(song: Song, bi: number, trackId: string, i: number, vel: number): boolean {
  const part = partOf(song.blocks[bi]!, trackId);
  const at = part.steps.findIndex((s) => s.i === i);
  if (at >= 0) {
    part.steps.splice(at, 1);
    return false;
  }
  part.steps.push(newStep(i, vel));
  return true;
}
export function setStep(song: Song, bi: number, trackId: string, i: number, on: boolean, vel: number) {
  const part = partOf(song.blocks[bi]!, trackId);
  const at = part.steps.findIndex((s) => s.i === i);
  if (on && at < 0) part.steps.push(newStep(i, vel));
  if (!on && at >= 0) part.steps.splice(at, 1);
}

/** Pattern length in steps (half a bar … 16 bars): what lies past the new end goes, notes are shortened. */
export function setPatternSteps(song: Song, bi: number, steps: number) {
  const b = song.blocks[bi]!;
  const spb = spbOf(b);
  const len = clamp(Math.round(steps), spb * 2, MAX_PATTERN_BARS * spb * 4);
  const endBeats = len / spb;
  for (const p of b.parts) {
    p.steps = p.steps.filter((s) => s.i < len);
    p.notes = p.notes.filter((n) => n.start < endBeats - 1e-6);
    p.notes.forEach((n) => (n.length = Math.min(n.length, endBeats - n.start)));
  }
  if (b.chords) {
    b.chords = b.chords.filter((c) => c.start < endBeats - 1e-6);
    b.chords.forEach((c) => (c.length = Math.min(c.length, endBeats - c.start)));
  }
  b.lengthSteps = len;
}
export const setPatternBars = (song: Song, bi: number, bars: number) =>
  setPatternSteps(song, bi, clamp(bars, 1, MAX_PATTERN_BARS) * stepsPerBar(song.blocks[bi]!));

/**
 * Changes the step size: every hit keeps its musical time where it fits the new grid; the others move to the
 * grid line before them (two on one spot: the louder stays). The Pattern keeps its length in bars.
 * Returns how many hits moved (-1 = nothing changed).
 */
export function setResolution(song: Song, bi: number, spb: number): number {
  const b = song.blocks[bi]!;
  const old = spbOf(b);
  if (!isResolution(spb) || old === spb) return -1;
  let moved = 0;
  const len = Math.max(spb * 2, Math.round((b.lengthSteps * spb) / old));
  for (const p of b.parts) {
    const byI = new Map<number, Step>();
    for (const s of p.steps) {
      const exact = (s.i * spb) / old;
      let i = Math.floor(exact + 1e-9);
      if (Math.abs(exact - i) > 1e-6) moved++;
      i = Math.min(i, len - 1);
      const there = byI.get(i);
      if (!there || s.vel > there.vel) byI.set(i, { ...s, i });
    }
    p.steps = [...byI.values()].sort((a, z) => a.i - z.i);
  }
  b.stepsPerBeat = spb;
  b.lengthSteps = len;
  return moved;
}

/** A new empty one-bar Pattern at the end of the list. Returns its index. */
export function newPattern(song: Song): number {
  const id = uniqueId(
    'b',
    song.blocks.map((b) => b.id),
  );
  song.blocks.push({
    id,
    name: `Pattern ${song.blocks.length + 1}`,
    color: '#3AA0FF',
    lengthSteps: 16,
    stepsPerBeat: 4,
    parts: [],
    chords: [],
    voicing: {},
  });
  return song.blocks.length - 1;
}
/** A copy of a Pattern (parts, chords, voicing) right after it, named "<name> copy". Returns its index. */
export function copyPattern(song: Song, bi: number, name?: string): number {
  const src = song.blocks[bi]!;
  const copy: Block = JSON.parse(JSON.stringify(src)) as Block;
  copy.id = uniqueId(
    'b',
    song.blocks.map((b) => b.id),
  );
  copy.name = name ?? `${src.name} copy`;
  song.blocks.splice(bi + 1, 0, copy);
  return bi + 1;
}

/** FILL EACH n STEPS (FL's "Fill each 2 / 4 steps"): the row gets a hit every n steps, replacing what it had. */
export function fillEach(song: Song, bi: number, trackId: string, n: number, vel: number) {
  const b = song.blocks[bi]!;
  const part = partOf(b, trackId);
  part.steps = [];
  for (let i = 0; i < b.lengthSteps; i += Math.max(1, n)) part.steps.push(newStep(i, vel));
}
/** CLEAR ROW: the track's steps and notes in this Pattern. */
export function clearRow(song: Song, bi: number, trackId: string) {
  const p = song.blocks[bi]!.parts.find((x) => x.trackId === trackId);
  if (p) {
    p.steps = [];
    p.notes = [];
  }
}

// ---------------- copy / paste a stretch of steps (the ruler) ----------------

export interface StepClip {
  lengthSteps: number;
  stepsPerBeat: number;
  steps: { trackId: string; step: Step }[]; // i relative to the range start
  notes: { trackId: string; note: Note }[]; // start relative, in beats
  /** Only these tracks (a row selection); empty = every track. */
  tracks: string[];
}

export function copyRange(
  song: Song,
  bi: number,
  from: number,
  to: number,
  onlyTracks: string[] = [],
): StepClip {
  const b = song.blocks[bi]!;
  const spb = spbOf(b);
  const fromBeat = from / spb,
    toBeat = to / spb;
  const want = (id: string) => !onlyTracks.length || onlyTracks.includes(id);
  const clip: StepClip = {
    lengthSteps: to - from,
    stepsPerBeat: spb,
    steps: [],
    notes: [],
    tracks: [...onlyTracks],
  };
  for (const p of b.parts) {
    if (!want(p.trackId)) continue;
    for (const s of p.steps)
      if (s.i >= from && s.i < to) clip.steps.push({ trackId: p.trackId, step: { ...s, i: s.i - from } });
    for (const n of p.notes)
      if (n.start >= fromBeat - 1e-9 && n.start < toBeat - 1e-9)
        clip.notes.push({ trackId: p.trackId, note: { ...n, start: n.start - fromBeat } });
  }
  return clip;
}

/** Clears every track's steps and notes in [from, to) (or just `onlyTracks`). */
export function clearStepRange(song: Song, bi: number, from: number, to: number, onlyTracks: string[] = []) {
  const b = song.blocks[bi]!;
  const spb = spbOf(b);
  for (const p of b.parts) {
    if (onlyTracks.length && !onlyTracks.includes(p.trackId)) continue;
    p.steps = p.steps.filter((s) => s.i < from || s.i >= to);
    p.notes = p.notes.filter((n) => n.start < from / spb - 1e-9 || n.start >= to / spb - 1e-9);
  }
}

/**
 * Pastes at a step, replacing what each track had in that stretch. The Pattern grows (whole bars, up to 16) to
 * fit. Returns the step right after the paste (where the next Ctrl+V goes).
 */
export function pasteAt(song: Song, bi: number, at: number, c: StepClip): number {
  const b = song.blocks[bi]!;
  const spb = spbOf(b);
  const scale = spb / Math.max(1, c.stepsPerBeat);
  const len = Math.round(c.lengthSteps * scale);
  const bar = spb * 4,
    max = MAX_PATTERN_BARS * bar;
  at = clamp(at, 0, max - 1);
  const end = Math.min(max, at + len);
  if (end > b.lengthSteps) b.lengthSteps = Math.ceil(end / bar) * bar;
  clearStepRange(song, bi, at, end, c.tracks);
  const atBeat = at / spb,
    endBeat = end / spb;
  for (const { trackId, step } of c.steps) {
    const i = at + Math.round(step.i * scale);
    if (i >= end) continue;
    const part = partOf(b, trackId);
    part.steps = part.steps.filter((s) => s.i !== i);
    part.steps.push({ ...step, i });
  }
  for (const { trackId, note } of c.notes) {
    const start = atBeat + note.start;
    if (start >= endBeat - 1e-9) continue;
    partOf(b, trackId).notes.push({ ...note, start });
  }
  return end;
}

/** Removes a track, its parts in every Pattern and its automation. Refuses the last track and audio rows' tracks. */
export function removeTrack(song: Song, trackId: string): string | null {
  if (song.tracks.length <= 1) return 'A song needs at least one track.';
  const t = song.tracks.find((x) => x.id === trackId);
  if (!t) return 'That track is gone.';
  if (song.arrange.lanes.some((l) => l.type === 'audio' && l.trackId === trackId))
    return `${t.name} belongs to an audio row: remove the row in SONG.`;
  song.tracks = song.tracks.filter((x) => x.id !== trackId);
  for (const b of song.blocks) {
    b.parts = b.parts.filter((p) => p.trackId !== trackId);
    delete b.voicing[trackId];
  }
  song.arrange.automation = song.arrange.automation.filter((a) => !a.target.startsWith(`${trackId}.`));
  if (t.kitId && !song.tracks.some((x) => x.kitId === t.kitId))
    song.kits = song.kits.filter((k) => k.id !== t.kitId);
  return null;
}

// ---------------- Euclidean rhythms, FILL, VARIATION, MUTATE ----------------

/** `hits` spread as evenly as possible over `steps` (Bjorklund), first hit on step 0, then rotated later. */
export function euclid(hits: number, steps: number, rotate: number): boolean[] {
  steps = Math.max(1, Math.round(steps));
  hits = clamp(Math.round(hits), 0, steps);
  const p = Array.from({ length: steps }, (_, i) => (i * hits) % steps < hits);
  const r = ((rotate % steps) + steps) % steps;
  const out = Array<boolean>(steps).fill(false);
  for (let i = 0; i < steps; i++) out[(i + r) % steps] = p[i]!;
  return out;
}

export const EUCLID_PRESETS: { name: string; hits: number; steps: number; rotate: number; what: string }[] = [
  { name: 'Four on the Floor', hits: 4, steps: 16, rotate: 0, what: 'kick on every beat' },
  { name: 'Backbeat', hits: 2, steps: 16, rotate: 4, what: 'beats 2 and 4' },
  { name: 'Tresillo', hits: 3, steps: 8, rotate: 0, what: 'Cuban / reggaeton 3 against 8' },
  { name: 'Cinquillo', hits: 5, steps: 8, rotate: 6, what: 'Cuban 5 against 8' },
  { name: 'Bossa Nova', hits: 5, steps: 16, rotate: 0, what: 'Brazilian 5 against 16' },
  { name: 'Samba', hits: 7, steps: 16, rotate: 0, what: 'Brazilian 7 against 16' },
  { name: 'Brazilian Necklace', hits: 9, steps: 16, rotate: 0, what: 'busy 9 against 16' },
  { name: 'Cumbia', hits: 3, steps: 4, rotate: 0, what: '3 against 4' },
  { name: 'West African Bell', hits: 7, steps: 12, rotate: 0, what: 'bell pattern, 7 against 12' },
  { name: 'Venda Clapping', hits: 5, steps: 12, rotate: 0, what: 'South African 5 against 12' },
  { name: 'Aksak', hits: 4, steps: 9, rotate: 0, what: 'Turkish / Balkan 4 against 9' },
  { name: 'Persian Khafif', hits: 2, steps: 5, rotate: 0, what: '2 against 5' },
];

/** Replaces the track's steps with the pattern, repeated along the whole Pattern; each repeat's first hit louder. */
export function applyEuclid(
  song: Song,
  bi: number,
  trackId: string,
  hits: number,
  steps: number,
  rotate: number,
  vel: number,
) {
  steps = clamp(steps, 2, 64);
  const pat = euclid(hits, steps, rotate);
  const first = pat.indexOf(true);
  const b = song.blocks[bi]!;
  const part = partOf(b, trackId);
  part.steps = [];
  for (let i = 0; i < b.lengthSteps; i++) {
    const k = i % steps;
    if (pat[k]) part.steps.push(newStep(i, vel + (k === first ? 15 : 0)));
  }
}

type Role = 'none' | 'kick' | 'snare' | 'hat' | 'openHat' | 'crash' | 'tom' | 'perc';
const TOMS = [41, 43, 45, 47, 48, 50];
/** What a track does in a drum groove (kit piece number, else its name). */
export function drumRole(t: Track): Role {
  const p = t.kitPiece ?? -1;
  const n = t.name.toLowerCase();
  if (t.pitched && p < 0) return 'none';
  if (p === 35 || p === 36 || /kick|bass drum|\bbd\b/.test(n)) return 'kick';
  if (p === 38 || p === 40 || p === 37 || p === 39 || /snare|clap|rim/.test(n)) return 'snare';
  if (p === 46 || /open hat/.test(n)) return 'openHat';
  if (p === 42 || p === 44 || /hat|hh/.test(n)) return 'hat';
  if ([49, 51, 52, 53, 55, 57, 59].includes(p) || /crash|cymbal|ride|china|splash/.test(n)) return 'crash';
  if (TOMS.includes(p) || /tom/.test(n)) return 'tom';
  if (
    t.kitId ||
    t.instrument.type === 'kit' ||
    t.instrument.id === 'gm-perc' ||
    /perc|conga|bongo|shaker|cowbell/.test(n)
  )
    return 'perc';
  return 'none';
}

/** A small seeded random generator (the same seed always gives the same changes). */
export function seeded(seed: number) {
  let x = (seed ^ 0x5eedbea7) >>> 0 || 1;
  return {
    next() {
      x ^= x << 13;
      x >>>= 0;
      x ^= x >>> 17;
      x ^= x << 5;
      x >>>= 0;
      return x / 4294967296;
    },
    int(n: number) {
      return Math.floor(this.next() * Math.max(1, n));
    },
    bool() {
      return this.next() < 0.5;
    },
  };
}

const has = (p: Part, i: number) => p.steps.some((s) => s.i === i);

/** FILL: a new Pattern after this one, "<name> Fill": drums thin out and a snare roll (toms walk down) in the last bar. */
export function makeFill(song: Song, bi: number): number {
  const nb = copyPattern(song, bi, `${song.blocks[bi]!.name} Fill`);
  const b = song.blocks[nb]!;
  const len = b.lengthSteps,
    beat = spbOf(b),
    bar = 4 * beat;
  const lastBar = Math.max(0, len - bar);
  const rollFrom = Math.max(lastBar, len - 2 * beat);
  const toms = song.tracks.filter((t) => drumRole(t) === 'tom');
  const snareTo = toms.length ? len - beat : len;
  const every = beat >= 8 ? 2 : 1;
  const clearPart = (p: Part, from: number, to: number) =>
    (p.steps = p.steps.filter((s) => s.i < from || s.i >= to));
  for (const t of song.tracks) {
    const role = drumRole(t);
    if (role === 'none' || role === 'tom') continue;
    const part = partOf(b, t.id);
    if (role === 'kick') clearPart(part, len - beat, len);
    else if (role === 'hat' || role === 'openHat' || role === 'perc') clearPart(part, rollFrom, len);
    else if (role === 'snare') {
      clearPart(part, rollFrom, len);
      const n = Math.max(1, Math.floor((snareTo - rollFrom) / every));
      for (let k = 0; k < n; k++)
        part.steps.push(
          newStep(rollFrom + k * every, 55 + Math.round(((120 - 55) * k) / Math.max(1, n - 1))),
        );
    } else if (role === 'crash' && !has(part, 0)) part.steps.push(newStep(0, 115));
  }
  if (toms.length) {
    const n = Math.max(1, Math.floor(beat / every));
    for (let k = 0; k < n; k++) {
      const t = toms[Math.min(toms.length - 1, Math.floor((k * toms.length) / n))]!;
      const part = partOf(b, t.id);
      const i = len - beat + k * every;
      if (!has(part, i)) part.steps.push(newStep(i, 100 + 6 * k));
    }
  }
  b.parts.forEach((p) => p.steps.sort((a, z) => a.i - z.i));
  return nb;
}

/** VARIATION: a new Pattern after this one, "<name> Var": hat accents + a pickup, snare ghosts, one kick moved. */
export function makeVariation(song: Song, bi: number, seed: number): number {
  const nb = copyPattern(song, bi, `${song.blocks[bi]!.name} Var`);
  varyDrums(song, nb, seed, 1);
  return nb;
}

/** The VARIATION changes, `amount` rounds (VARIATION 1; MUTATE 1 subtle, 2 medium, 4 wild). */
function varyDrums(song: Song, bi: number, seed: number, amount: number) {
  const rnd = seeded(seed * 7919 + amount);
  const b = song.blocks[bi]!;
  const len = b.lengthSteps,
    beat = spbOf(b),
    bar = 4 * beat,
    bars = Math.max(1, Math.floor(len / bar));
  const six = beat >= 8 ? 2 : 1;
  for (const t of song.tracks) {
    const role = drumRole(t);
    const part = b.parts.find((p) => p.trackId === t.id);
    if (!part || !part.steps.length) continue;
    for (let round = 0; round < amount; round++) {
      if (role === 'hat') {
        if (round === 0)
          part.steps.forEach((s) => (s.vel = clamp(s.i % beat === 0 ? s.vel + 15 : s.vel - 12, 30, 127)));
        const pick = (rnd.int(bars) + 1) * bar - six;
        if (pick > 0 && pick < len && !has(part, pick)) part.steps.push(newStep(pick, 72));
      } else if (role === 'snare') {
        let added = 0;
        for (let tries = 0; tries < 40 && added < 2; tries++) {
          const i = rnd.int(Math.floor(len / six)) * six;
          const inBeat = Math.floor((i % beat) / six);
          if (inBeat !== 1 && inBeat !== 3) continue;
          if (has(part, i) || has(part, i - six) || has(part, i + six)) continue;
          part.steps.push(newStep(i, 38));
          added++;
        }
      } else if (role === 'kick') {
        const movable = part.steps.filter((s) => s.i % bar !== 0);
        let done = false;
        if (movable.length) {
          const from = movable[rnd.int(movable.length)]!;
          const to = from.i + (rnd.bool() ? six : -six);
          if (to > 0 && to < len && to % bar !== 0 && !has(part, to)) {
            from.i = to;
            done = true;
          }
        }
        if (!done) {
          const at = rnd.int(bars) * bar + 2 * beat - six;
          if (at < len && !has(part, at)) part.steps.push(newStep(at, 92));
        }
      } else if (role === 'openHat' || role === 'perc' || role === 'crash') {
        if (amount >= 2 && part.steps.length && rnd.next() < 0.5) {
          const s = part.steps[rnd.int(part.steps.length)]!;
          s.vel = clamp(s.vel + (rnd.bool() ? 12 : -12), 30, 127);
        }
        if (amount >= 4 && rnd.next() < 0.5) {
          const i = rnd.int(Math.floor(len / six)) * six;
          if (!has(part, i)) part.steps.push(newStep(i, 70));
        }
      }
    }
    part.steps.sort((a, z) => a.i - z.i);
  }
}

export type MutateAmount = 'subtle' | 'medium' | 'wild';
/**
 * MUTATE (Windows Guidance, beats::makeMutation): one try at changing this Pattern's drums. SUBTLE = hat accents and a
 * pickup, a couple of snare ghosts, one kick nudged; MEDIUM and WILD do more rounds (percussion and cymbal accents,
 * extra off-beat hits). The panel undoes a try before the next one, so only KEEP leaves a change.
 */
export function mutateDrums(song: Song, bi: number, amount: MutateAmount, seed: number) {
  varyDrums(song, bi, seed, amount === 'subtle' ? 1 : amount === 'medium' ? 2 : 4);
}

// ---------------- arpeggiator (Windows Arp.cpp) ----------------

export const ARP_MODES = ['UP', 'DOWN', 'UP-DOWN', 'DOWN-UP', 'RANDOM', 'AS PLAYED', 'CHORD'] as const;
export const ARP_RATES = ['1/4', '1/8', '1/16', '1/32', '1/4 T', '1/8 T', '1/16 T'] as const;
const ARP_RATE_TICKS = [960, 480, 240, 120, 640, 320, 160];
export const defaultArp = (): ArpSettings => ({
  on: false,
  mode: 0,
  rate: 2,
  octaves: 1,
  gate: 80,
  latch: false,
});
export function arpOf(t: Track): ArpSettings {
  const a = { ...defaultArp(), ...(t.arp ?? {}) };
  return {
    on: !!a.on,
    mode: clamp(a.mode | 0, 0, 6),
    rate: clamp(a.rate | 0, 0, 6),
    octaves: clamp(a.octaves | 0, 1, 4),
    gate: clamp(a.gate | 0, 5, 100),
    latch: !!a.latch,
  };
}

export interface ArpHeld {
  start: number;
  length: number;
  pitch: number;
  vel: number;
  order: number;
}
export interface ArpOut {
  tick: number;
  length: number;
  pitch: number;
  vel: number;
}
const mix32 = (x: number) => {
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
};

/**
 * Held notes (ticks, PPQ 960) → arpeggio notes inside [0, loopTicks). The same rules as Windows, so playback
 * and BOUNCE match: a new chord restarts the pattern; LATCH keeps a chord playing until the next one.
 */
export function arpRender(held: ArpHeld[], s: ArpSettings, loopTicks: number, seed: number): ArpOut[] {
  const out: ArpOut[] = [];
  if (!held.length || loopTicks <= 0) return out;
  const rate = ARP_RATE_TICKS[clamp(s.rate, 0, 6)]!;
  held = [...held].sort((a, z) => a.start - z.start || a.order - z.order);
  const chordStarts: number[] = [];
  for (const h of held)
    if (!chordStarts.length || h.start - chordStarts[chordStarts.length - 1]! > 10) chordStarts.push(h.start);
  let last: ArpHeld[] = [];
  let position = 0;
  for (let t = 0; t < loopTicks - 0.5; t += rate) {
    let now: ArpHeld[];
    if (s.latch) {
      let chord = chordStarts[chordStarts.length - 1]!;
      for (const c of chordStarts) if (c <= t + 0.5) chord = c;
      now = held.filter((h) => Math.abs(h.start - chord) <= 10);
    } else now = held.filter((h) => h.start <= t + 0.5 && t < h.start + h.length - 0.5);
    if (!now.length) {
      last = [];
      continue;
    }
    if (now.length !== last.length || now.some((h, i) => h !== last[i])) position = 0;
    last = now;
    const base = [...now].sort(
      s.mode === 5 ? (a, z) => a.start - z.start || a.order - z.order : (a, z) => a.pitch - z.pitch,
    );
    const notes: { pitch: number; vel: number }[] = [];
    for (let o = 0; o < s.octaves; o++)
      for (const h of base) if (h.pitch + 12 * o <= 127) notes.push({ pitch: h.pitch + 12 * o, vel: h.vel });
    const n = notes.length;
    const len = Math.max(1, (rate * s.gate) / 100);
    if (s.mode === 6) {
      for (const x of notes) out.push({ tick: t, length: len, pitch: x.pitch, vel: x.vel });
      position++;
      continue;
    }
    let idx = 0;
    if (s.mode === 0 || s.mode === 5) idx = position % n;
    else if (s.mode === 1) idx = n - 1 - (position % n);
    else if (s.mode === 2 || s.mode === 3) {
      const cycle = n > 1 ? 2 * n - 2 : 1;
      const k = position % cycle;
      idx = k < n ? k : cycle - k;
      if (s.mode === 3) idx = n - 1 - idx;
    } else if (s.mode === 4) idx = mix32((seed ^ Math.imul(Math.round(t), 2654435761)) >>> 0) % n;
    out.push({ tick: t, length: len, pitch: notes[idx]!.pitch, vel: notes[idx]!.vel });
    position++;
  }
  return out;
}

// ---------------- panels (Windows BuildEdits): Quick EQ steps, Human Feel text, FREEZE files ----------------

export const LOW_CUT = { min: 50, max: 400, step: 25 } as const;
export const HIGH_CUTS = [16000, 12000, 10000, 8000, 6000, 5000, 4000, 3000, 2000] as const;
export function nextLowCut(hz: number, dir: number): number {
  const snapped = clamp(
    LOW_CUT.min + Math.round((hz - LOW_CUT.min) / LOW_CUT.step) * LOW_CUT.step,
    LOW_CUT.min,
    LOW_CUT.max,
  );
  return clamp(snapped + dir * LOW_CUT.step, LOW_CUT.min, LOW_CUT.max);
}
/** dir +1 = a lower cut-off (darker). */
export function nextHighCut(hz: number, dir: number): number {
  let idx = 0;
  HIGH_CUTS.forEach((c, i) => {
    if (Math.abs(c - hz) < Math.abs(HIGH_CUTS[idx]! - hz)) idx = i;
  });
  return HIGH_CUTS[clamp(idx + dir, 0, HIGH_CUTS.length - 1)]!;
}
export const humanFeelRange = (h: number) =>
  `±${Math.round(h * 0.2)} ms, ±${Math.round((h * 0.15 * 127) / 100)} velocity`;

/** Step values as Windows clamps them. */
export const STEP_LIMITS = { vel: [1, 127], chance: [1, 100], ratchet: [1, 8], nudgeMs: [-50, 50] } as const;

/** FREEZE renders per Pattern id. */
export function frozenBlockFiles(t: Track): Map<string, string> {
  const out = new Map<string, string>();
  for (const item of (t.freeze?.frozenBlocks ?? '').split(';')) {
    const eq = item.indexOf('=');
    if (eq > 0) out.set(item.slice(0, eq), item.slice(eq + 1));
  }
  return out;
}

/** BOUNCE IN PLACE / FREEZE copy: only this track sounds, dry to the master (Windows freeze::soloCopy). */
export function soloCopy(song: Song, trackId: string, how: 'freeze' | 'bounceInPlace'): Song {
  const s: Song = structuredClone(song);
  for (const t of s.tracks) {
    t.solo = false;
    t.mute = t.id !== trackId;
  }
  const me = s.tracks.find((t) => t.id === trackId);
  if (!me) return s;
  me.sends = { A: 0, B: 0 };
  me.route = 'master';
  if (s.console.master) {
    s.console.master.inserts = [];
    s.console.master.fader = 0;
  }
  s.finish.master = false;
  if (how === 'freeze') {
    me.fader = 0;
    me.pan = 0;
    if (me.eq) me.eq = { low: 0, mid: 0, high: 0 };
    me.quickEq = { ...me.quickEq, lowCutOn: false, highCutOn: false };
    s.arrange.automation = s.arrange.automation.filter((a) => !a.target.startsWith(`${trackId}.`));
  }
  // the master stays at 0 dB for the whole render (no master automation baked in)
  s.arrange.automation = s.arrange.automation.filter((a) => !a.target.startsWith('master.'));
  delete me.freeze; // render the live sound
  return s;
}
