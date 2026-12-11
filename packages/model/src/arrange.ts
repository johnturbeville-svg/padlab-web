/**
 * (Copies use JSON, not structuredClone: these run on Immer drafts, which structuredClone can't copy.)
 *
 * ARRANGE editing logic (W07): placing Blocks, slicing, sections, Re-voice. Pure functions on a song draft.
 */
import type { ArrangeClip, ArrangeLane, Block, CompSeg, Part, Song, Take } from './types';

/** Beats in one bar (4/4 → 4, 6/8 → 3). */
export const barBeats = (song: Song) => song.transport.timeSig[0] * (4 / song.transport.timeSig[1]);

/** Bars a Block lasts (at least 1). */
export const blockBars = (song: Song, b: Block) =>
  Math.max(1, Math.ceil(b.lengthSteps / b.stepsPerBeat / barBeats(song) - 1e-9));

/** Bars the song lasts: the end of the last clip or section. */
export function songLength(song: Song): number {
  let end = 0;
  for (const c of song.arrange.clips) end = Math.max(end, c.startBar + c.lengthBars);
  for (const s of song.arrange.sections) end = Math.max(end, s.startBar + s.lengthBars);
  return end;
}

export function uniqueId(prefix: string, taken: Iterable<string>): string {
  const set = new Set(taken);
  for (let n = 1; ; n++) if (!set.has(`${prefix}${n}`)) return `${prefix}${n}`;
}

/** Steps in one bar of a Block clip (for offsets when trimming or slicing). */
function stepsPerBar(song: Song, c: ArrangeClip): number {
  const b = c.blockId ? song.blocks.find((x) => x.id === c.blockId) : undefined;
  return (b?.stepsPerBeat ?? 4) * barBeats(song);
}
export const secondsPerBar = (song: Song) => (60 / song.transport.bpm) * barBeats(song);

/** Moves a clip's left edge right by `bars`, keeping what plays in place (offset / trim follow). */
function trimLeft(song: Song, c: ArrangeClip, bars: number) {
  c.startBar += bars;
  c.lengthBars -= bars;
  if (c.blockId) c.offsetSteps = (c.offsetSteps ?? 0) + bars * stepsPerBar(song, c);
  if (c.audio) c.trimStart = (c.trimStart ?? 0) + bars * secondsPerBar(song);
}

/** True when bars [start, start + len) on a lane hold no clip (other than clip `except`). */
export function isFree(song: Song, laneId: string, start: number, len: number, except = -1): boolean {
  return !song.arrange.clips.some(
    (c, i) =>
      i !== except &&
      c.laneId === laneId &&
      start < c.startBar + c.lengthBars - 1e-6 &&
      c.startBar < start + len - 1e-6,
  );
}

/** Places a Pattern on an empty spot of a row (Windows: a taken spot is refused). Returns the new clip's index or -1. */
export function placeBlock(song: Song, laneId: string, blockId: string, bar: number): number {
  const b = song.blocks.find((x) => x.id === blockId);
  if (!b) return -1;
  const len = blockBars(song, b);
  if (!isFree(song, laneId, bar, len)) return -1;
  song.arrange.clips.push({ laneId, blockId, startBar: bar, lengthBars: len, offsetSteps: 0 });
  return song.arrange.clips.length - 1;
}

/** Audio clip left edge: moves the start and the file trim together (never before the file's start). */
export function trimClipStart(song: Song, c: ArrangeClip, newStart: number) {
  const end = c.startBar + c.lengthBars,
    spb = secondsPerBar(song);
  const min = Math.max(0, c.startBar - (c.trimStart ?? 0) / spb);
  newStart = Math.min(end - 0.25, Math.max(min, newStart));
  c.trimStart = Math.max(0, (c.trimStart ?? 0) + (newStart - c.startBar) * spb);
  c.lengthBars = end - newStart;
  c.startBar = newStart;
}

// ---------------- automation (Windows: fader 0.8 = 0 dB) ----------------

/** Automation value 0–1 → fader dB (0.8 = 0 dB, 1 = +6 dB, 0 = −60 dB). */
export const autoFaderDb = (v: number) =>
  v >= 0.8 ? (v - 0.8) * 30 : v <= 0 ? -60 : -60 * (1 - v / 0.8) ** 2;
/** The value a new automation lane starts at: where the MIXER is now. */
export function automationNow(song: Song, target: string): number {
  const [id, what] = target.split('.');
  if (id === 'master') return dbToAuto(song.console.master?.fader ?? 0);
  const t = song.tracks.find((x) => x.id === id);
  if (!t) return 0.8;
  if (what === 'pan') return (t.pan + 1) / 2;
  if (what === 'sendA' || what === 'sendB') return t.sends[what === 'sendA' ? 'A' : 'B'];
  if (what === 'lowCut' || what === 'highCut') return 0;
  return dbToAuto(t.fader);
}
const dbToAuto = (db: number) =>
  db >= 0 ? Math.min(1, 0.8 + db / 30) : db <= -60 ? 0 : 0.8 * (1 - Math.sqrt(-db / 60));

/** Cuts a clip in two at a bar inside it. */
export function sliceClip(song: Song, index: number, bar: number): boolean {
  const c = song.arrange.clips[index];
  if (!c || bar <= c.startBar || bar >= c.startBar + c.lengthBars) return false;
  const right = { ...c };
  trimLeft(song, right, bar - c.startBar);
  c.lengthBars = bar - c.startBar;
  if (c.audio) {
    delete c.fadeOut;
    delete right.fadeIn;
  }
  song.arrange.clips.push(right);
  return true;
}

/**
 * Moves (or copies) a section and everything that starts inside it — Block and audio clips on every lane,
 * and automation points — by the same number of bars.
 */
export function moveSection(song: Song, index: number, toBar: number, copy = false): boolean {
  const s = song.arrange.sections[index];
  if (!s) return false;
  const delta = Math.max(0, toBar) - s.startBar;
  if (!delta) return false;
  const from = s.startBar,
    to = s.startBar + s.lengthBars;
  const inside = (c: ArrangeClip) => c.startBar >= from && c.startBar < to;
  const moved = song.arrange.clips.filter(inside).map((c) => ({ ...c, startBar: c.startBar + delta }));
  if (copy) song.arrange.clips.push(...moved);
  else song.arrange.clips = [...song.arrange.clips.filter((c) => !inside(c)), ...moved];
  const bb = barBeats(song),
    b0 = from * bb,
    b1 = to * bb;
  for (const lane of song.arrange.automation) {
    const shifted = lane.points
      .filter(([beat]) => beat >= b0 && beat < b1)
      .map(([beat, v]) => [beat + delta * bb, v] as [number, number]);
    lane.points = [
      ...(copy ? lane.points : lane.points.filter(([beat]) => beat < b0 || beat >= b1)),
      ...shifted,
    ].sort((a, b) => a[0] - b[0]);
  }
  if (copy) song.arrange.sections.push({ ...s, startBar: s.startBar + delta });
  else s.startBar += delta;
  return true;
}

/**
 * Re-voice: a new Block with the same notes and steps, playing different sounds.
 * `voicing` maps trackId → sound key ("gm:34", "kit:2", "sampler:violins", "vrfx:halo-subs").
 */
export function revoiceBlock(song: Song, blockId: string, voicing: Record<string, string>): string | null {
  const b = song.blocks.find((x) => x.id === blockId);
  if (!b) return null;
  const id = uniqueId(
    'b',
    song.blocks.map((x) => x.id),
  );
  const copy: Block = {
    ...(JSON.parse(JSON.stringify(b)) as Block),
    id,
    name: `${b.name} (re-voiced)`,
    voicing: { ...b.voicing, ...voicing },
  };
  song.blocks.splice(song.blocks.indexOf(b) + 1, 0, copy);
  return id;
}

/** A plain copy of a Block, placed after it. */
export function copyBlock(song: Song, blockId: string): string | null {
  const b = song.blocks.find((x) => x.id === blockId);
  if (!b) return null;
  const id = uniqueId(
    'b',
    song.blocks.map((x) => x.id),
  );
  song.blocks.splice(song.blocks.indexOf(b) + 1, 0, {
    ...(JSON.parse(JSON.stringify(b)) as Block),
    id,
    name: `${b.name} copy`,
  });
  return id;
}

// ---------------- SONG rows (Windows: Pattern rows "ROW n", spare rows up to 8) ----------------

export const ROW_COLOURS = [
  '#3AA0FF',
  '#22D3A6',
  '#FFB020',
  '#FF5FA2',
  '#8B6CFF',
  '#7CE0FF',
  '#FF6A3D',
  '#A3E635',
];
/** A Pattern row's name: what was typed, or "ROW n" (older web songs called them "Lane n"). */
export const rowName = (name: string, index: number) =>
  name && !/^Lane \d+$/.test(name) ? name : `ROW ${index + 1}`;
/** Makes Pattern rows up to `index` exist (placing on, or naming, a spare row creates it). Returns its lane id. */
export function ensureRow(song: Song, index: number): string {
  let rows = song.arrange.lanes.filter((l) => l.type === 'block');
  while (rows.length <= index) {
    song.arrange.lanes.push({
      id: uniqueId(
        'L',
        song.arrange.lanes.map((l) => l.id),
      ),
      name: '',
      type: 'block',
    });
    rows = song.arrange.lanes.filter((l) => l.type === 'block');
  }
  return rows[index]!.id;
}
/** The timeline length in bars: 256 to start, always past the last clip. */
export const timelineBars = (song: Song) =>
  Math.max(song.arrange.timelineBars ?? 256, Math.ceil(songLength(song)) + 8);

// ---------------- takes and comping (Windows TakeEdits.cpp) ----------------

const EPS = 1e-6;
/** Writes a lane's comp: sorted, neighbours of one take merged, slivers dropped. */
function writeComp(lane: ArrangeLane, segs: CompSeg[]) {
  const m: CompSeg[] = [];
  for (const s of [...segs].sort((a, b) => a.startBar - b.startBar)) {
    if (s.endBar - s.startBar < EPS) continue;
    const last = m[m.length - 1];
    if (last && last.takeId === s.takeId && Math.abs(last.endBar - s.startBar) < EPS) last.endBar = s.endBar;
    else m.push({ ...s });
  }
  lane.compSegs = m;
}
/** Take `takeId` plays over [from, to) (clipped to the take). */
function compInto(lane: ArrangeLane, takeId: string, from: number, to: number) {
  const t = lane.takes?.find((x) => x.id === takeId);
  if (!t) return;
  from = Math.max(from, t.startBar);
  to = Math.min(to, t.startBar + t.lengthBars);
  if (to - from < EPS) return;
  const out: CompSeg[] = [];
  for (const s of lane.compSegs ?? []) {
    if (s.endBar <= from || s.startBar >= to) out.push(s);
    else {
      if (s.startBar < from) out.push({ ...s, endBar: from });
      if (s.endBar > to) out.push({ ...s, startBar: to });
    }
  }
  out.push({ startBar: from, endBar: to, takeId });
  writeComp(lane, out);
}
/** Remakes the lane's take clips from its comp (tiny fades where comp parts meet: no clicks). */
export function rebuildTakeClips(song: Song, laneId: string) {
  const lane = song.arrange.lanes.find((l) => l.id === laneId);
  if (!lane) return;
  song.arrange.clips = song.arrange.clips.filter((c) => !(c.laneId === laneId && c.takeId));
  const spb = secondsPerBar(song),
    edgeBeats = (0.004 * song.transport.bpm) / 60;
  for (const s of lane.compSegs ?? []) {
    const t = lane.takes?.find((x) => x.id === s.takeId);
    if (!t) continue;
    song.arrange.clips.push({
      laneId,
      audio: t.audio,
      takeId: t.id,
      startBar: s.startBar,
      lengthBars: s.endBar - s.startBar,
      gainDb: 0,
      fadeIn: s.startBar > t.startBar + EPS ? edgeBeats : 0,
      fadeOut: s.endBar < t.startBar + t.lengthBars - EPS ? edgeBeats : 0,
      trimStart: (s.startBar - t.startBar) * spb,
    });
  }
}
/** New takes on a lane, the last on top; each one's range plays it. */
export function addTakes(song: Song, laneId: string, add: Omit<Take, 'id' | 'name'>[]) {
  const lane = song.arrange.lanes.find((l) => l.id === laneId);
  if (!lane || !add.length) return;
  lane.takes ??= [];
  for (const nt of add) {
    const n = Math.max(0, ...lane.takes.map((t) => Number(t.id.slice(1)) || 0)) + 1;
    lane.takes.push({ ...nt, id: `T${n}`, name: `Take ${n}` });
    compInto(lane, `T${n}`, nt.startBar, nt.startBar + nt.lengthBars);
  }
  rebuildTakeClips(song, laneId);
}
/** Swipe to comp: that take plays over [from, to). */
export function compRange(song: Song, laneId: string, takeId: string, from: number, to: number) {
  const lane = song.arrange.lanes.find((l) => l.id === laneId);
  if (!lane) return;
  compInto(lane, takeId, Math.min(from, to), Math.max(from, to));
  rebuildTakeClips(song, laneId);
}
/** Removes a take; its comp parts play nothing. (The file stays in the song.) */
export function deleteTake(song: Song, laneId: string, takeId: string) {
  const lane = song.arrange.lanes.find((l) => l.id === laneId);
  if (!lane) return;
  writeComp(
    lane,
    (lane.compSegs ?? []).filter((s) => s.takeId !== takeId),
  );
  lane.takes = (lane.takes ?? []).filter((t) => t.id !== takeId);
  rebuildTakeClips(song, laneId);
}
export const takeAt = (lane: ArrangeLane, bar: number) =>
  lane.compSegs?.find((s) => bar >= s.startBar - EPS && bar < s.endBar - EPS)?.takeId ?? '';

/**
 * A recording split into passes: one entry per audio block with the song tick it started at; the tick going back
 * means the loop wrapped (a new pass). Returns each pass as [first block, end block) and its start tick.
 */
export function splitPasses(ticks: number[]): { from: number; to: number; tick: number }[] {
  const out: { from: number; to: number; tick: number }[] = [];
  ticks.forEach((t, i) => {
    if (!out.length || t < ticks[i - 1]! - 1) out.push({ from: i, to: i + 1, tick: t });
    else out[out.length - 1]!.to = i + 1;
  });
  return out;
}

// ---------------- FL Studio arranging moves (John 2026-12-11) ----------------

/** "Pattern 1 b", "Pattern 1 c"… — the first free letter after a name. */
function nextCopyName(song: Song, name: string): string {
  const taken = new Set(song.blocks.map((b) => b.name));
  for (let k = 1; k < 26; k++) {
    const n = `${name} ${String.fromCharCode(97 + k)}`;
    if (!taken.has(n)) return n;
  }
  return `${name} copy`;
}

/** MAKE UNIQUE (Ctrl+G): the chosen Pattern clips play a new copy of their Pattern, so it can change on its own. */
export function makeUnique(song: Song, clipIdx: number[]): string | null {
  const clips = clipIdx.map((i) => song.arrange.clips[i]).filter((c): c is ArrangeClip => !!c?.blockId);
  const b = song.blocks.find((x) => x.id === clips[0]?.blockId);
  if (!b || clips.some((c) => c.blockId !== b.id)) return null;
  const copy: Block = {
    ...(JSON.parse(JSON.stringify(b)) as Block),
    id: uniqueId(
      'b',
      song.blocks.map((x) => x.id),
    ),
  };
  copy.name = nextCopyName(song, b.name);
  song.blocks.splice(song.blocks.indexOf(b) + 1, 0, copy);
  for (const c of clips) c.blockId = copy.id;
  return copy.id;
}

/**
 * SPLIT BY TRACK (FL "Split by channel"): a Pattern clip becomes one Pattern per track that plays in it, each on
 * its own row at the same spot (the clip's row first, then the next rows that are free there). Returns how many.
 */
export function splitByTrack(song: Song, clipIndex: number): number {
  const c = song.arrange.clips[clipIndex];
  const b = c?.blockId ? song.blocks.find((x) => x.id === c.blockId) : undefined;
  if (!c || !b) return 0;
  const parts = b.parts.filter((p) => p.steps.length || p.notes.length);
  if (parts.length < 2) return parts.length;
  song.arrange.clips.splice(clipIndex, 1);
  const rows = () => song.arrange.lanes.filter((l) => l.type === 'block');
  let row = Math.max(
    0,
    rows().findIndex((l) => l.id === c.laneId),
  );
  for (const p of parts) {
    const t = song.tracks.find((x) => x.id === p.trackId);
    const nb: Block = {
      ...(JSON.parse(JSON.stringify(b)) as Block),
      id: uniqueId(
        'b',
        song.blocks.map((x) => x.id),
      ),
      name: `${b.name} · ${t?.name ?? 'Track'}`,
      parts: [JSON.parse(JSON.stringify(p)) as Part],
    };
    song.blocks.push(nb);
    while (!isFree(song, ensureRow(song, row), c.startBar, c.lengthBars)) row++;
    song.arrange.clips.push({ ...c, laneId: ensureRow(song, row), blockId: nb.id });
    row++;
  }
  return parts.length;
}
