/**
 * (Copies use JSON, not structuredClone: these run on Immer drafts, which structuredClone can't copy.)
 *
 * ARRANGE editing logic (W07): placing Blocks, slicing, sections, Re-voice. Pure functions on a song draft.
 */
import type { ArrangeClip, Block, Song } from './types';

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

/** The clip on a lane covering a bar, or -1. */
export function clipIndexAt(song: Song, laneId: string, bar: number): number {
  return song.arrange.clips.findIndex(
    (c) => c.laneId === laneId && bar >= c.startBar && bar < c.startBar + c.lengthBars,
  );
}

/** Steps in one bar of a Block clip (for offsets when trimming or slicing). */
function stepsPerBar(song: Song, c: ArrangeClip): number {
  const b = c.blockId ? song.blocks.find((x) => x.id === c.blockId) : undefined;
  return (b?.stepsPerBeat ?? 4) * barBeats(song);
}
const secondsPerBar = (song: Song) => (60 / song.transport.bpm) * barBeats(song);

/** Moves a clip's left edge right by `bars`, keeping what plays in place (offset / trim follow). */
function trimLeft(song: Song, c: ArrangeClip, bars: number) {
  c.startBar += bars;
  c.lengthBars -= bars;
  if (c.blockId) c.offsetSteps = (c.offsetSteps ?? 0) + bars * stepsPerBar(song, c);
  if (c.audio) c.trimStart = (c.trimStart ?? 0) + bars * secondsPerBar(song);
}

/** Empties bars [from, to) on a lane: clips inside go, clips across the edges are trimmed or split. */
export function clearRange(song: Song, laneId: string, from: number, to: number) {
  const out: ArrangeClip[] = [];
  for (const c of song.arrange.clips) {
    const end = c.startBar + c.lengthBars;
    if (c.laneId !== laneId || end <= from || c.startBar >= to) {
      out.push(c);
      continue;
    }
    if (c.startBar < from) out.push({ ...c, lengthBars: from - c.startBar });
    if (end > to) {
      const right = { ...c };
      trimLeft(song, right, to - c.startBar);
      out.push(right);
    }
  }
  song.arrange.clips = out;
}

/** Places a Block on a lane at a bar, replacing whatever was there. Returns the new clip's index. */
export function placeBlock(song: Song, laneId: string, blockId: string, bar: number): number {
  const b = song.blocks.find((x) => x.id === blockId);
  if (!b) return -1;
  const len = blockBars(song, b);
  clearRange(song, laneId, bar, bar + len);
  song.arrange.clips.push({ laneId, blockId, startBar: bar, lengthBars: len, offsetSteps: 0 });
  return song.arrange.clips.length - 1;
}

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
