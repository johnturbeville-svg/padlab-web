/**
 * John's own drum samples for the GM kits (Windows src/instruments/KitSamples.*, 2026-11-24). They stay in his own
 * folder (never shipped). Names: kit pieces "<GM note> <Piece> <Set> v<layer>.wav" (layers softest first); files at
 * the folder's root play in every GM kit; a "Kit N …" sub-folder is only for kit N, and wins; "Extras/" is ignored.
 * Also named one-shots like "Kick_001.wav" / "Closed_Hat_003.wav" (John's Desktop set, 2026-12-12): the sound comes
 * from the name and the lowest-numbered file plays; a GM-numbered file for the same sound wins.
 */
import { GM_DRUM_NAMES, pieceFromName } from './importers';

export interface KitSampleFile {
  /** Path inside the chosen folder, "/" separated ("Kit 2 808/36 Kick Big v1.wav"). */
  path: string;
}
/** For one kit (0 = every kit): GM note → its files, softest layer first. */
export type KitPlan = Map<number, Map<number, string[]>>;

const PIECE = /^(\d{2,3})\s+[^/]*?(?:\s+v(\d+))?\.(wav|ogg|flac|mp3|aiff?)$/i;
const NAMED = /^(.*?)[\s_-]*(\d*)\.(wav|ogg|flac|mp3|aiff?)$/i;
const words = (s: string) => new Set(s.toLowerCase().split(/\s+/).filter(Boolean));

/** Groups the files of a Kit Samples folder by kit and GM note. */
export function planKitSamples(files: KitSampleFile[]): KitPlan {
  const plan: KitPlan = new Map();
  const layers = new Map<string, { layer: number; path: string }[]>();
  const named = new Map<string, { name: string; num: number; path: string }[]>();
  for (const f of files) {
    const parts = f.path.split('/');
    const name = parts.at(-1)!;
    if (parts.some((p) => /^extras$/i.test(p))) continue;
    let kit = 0;
    if (parts.length > 1) {
      const k = /^kit\s*(\d+)\b/i.exec(parts[0]!);
      if (!k) continue; // other sub-folders are not kits
      kit = Number(k[1]);
    }
    const m = PIECE.exec(name);
    if (!m) {
      const n = NAMED.exec(name);
      const label = n?.[1]!.replace(/[_-]+/g, ' ').trim() ?? '';
      const note = label ? pieceFromName(label) : undefined;
      if (note === undefined) continue;
      const key = `${kit}|${note}`;
      named.set(key, [...(named.get(key) ?? []), { name: label, num: Number(n![2] || 0), path: f.path }]);
      continue;
    }
    const note = Number(m[1]);
    if (note < 27 || note > 127) continue;
    const key = `${kit}|${note}`;
    const list = layers.get(key) ?? [];
    list.push({ layer: Number(m[2] ?? 1), path: f.path });
    layers.set(key, list);
  }
  // a named sound fills a note no numbered file has; nearest to the GM name wins ("Closed Hat" over "Hat"), then
  // the shorter name, then the lowest number
  for (const [key, list] of named) {
    if (layers.has(key)) continue;
    const gm = words(GM_DRUM_NAMES[Number(key.split('|')[1])] ?? '');
    const near = (x: { name: string }) => [...words(x.name)].filter((w) => gm.has(w)).length;
    const best = list.sort(
      (a, b) =>
        near(b) - near(a) || a.name.length - b.name.length || a.num - b.num || a.path.localeCompare(b.path),
    )[0]!;
    layers.set(key, [{ layer: 1, path: best.path }]);
  }
  for (const [key, list] of layers) {
    const [kit, note] = key.split('|').map(Number) as [number, number];
    const k = plan.get(kit) ?? new Map<number, string[]>();
    k.set(
      note,
      list.sort((a, b) => a.layer - b.layer || a.path.localeCompare(b.path)).map((x) => x.path),
    );
    plan.set(kit, k);
  }
  return plan;
}

/** The pieces kit N plays from the folder: its own sub-folder wins over the root, piece by piece. */
export function piecesForKit(plan: KitPlan, kit: number): Map<number, string[]> {
  const out = new Map(plan.get(0) ?? []);
  for (const [note, files] of plan.get(kit) ?? []) out.set(note, files);
  return out;
}

/** Velocity range of layer `i` of `n` (softest first), covering 1–127. */
export function layerVelocity(i: number, n: number): [number, number] {
  const lo = Math.round((i * 127) / n) + 1;
  const hi = Math.round(((i + 1) * 127) / n);
  return [lo, Math.max(lo, hi)];
}
