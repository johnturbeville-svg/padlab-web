/**
 * John's own drum samples for the GM kits (Windows src/instruments/KitSamples.*, 2026-11-24). They stay in his own
 * folder (never shipped). Names: kit pieces "<GM note> <Piece> <Set> v<layer>.wav" (layers softest first); files at
 * the folder's root play in every GM kit; a "Kit N …" sub-folder is only for kit N, and wins; "Extras/" is ignored.
 */
export interface KitSampleFile {
  /** Path inside the chosen folder, "/" separated ("Kit 2 808/36 Kick Big v1.wav"). */
  path: string;
}
/** For one kit (0 = every kit): GM note → its files, softest layer first. */
export type KitPlan = Map<number, Map<number, string[]>>;

const PIECE = /^(\d{2,3})\s+[^/]*?(?:\s+v(\d+))?\.(wav|ogg|flac|mp3|aiff?)$/i;

/** Groups the files of a Kit Samples folder by kit and GM note. */
export function planKitSamples(files: KitSampleFile[]): KitPlan {
  const plan: KitPlan = new Map();
  const layers = new Map<string, { layer: number; path: string }[]>();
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
    if (!m) continue;
    const note = Number(m[1]);
    if (note < 27 || note > 127) continue;
    const key = `${kit}|${note}`;
    const list = layers.get(key) ?? [];
    list.push({ layer: Number(m[2] ?? 1), path: f.path });
    layers.set(key, list);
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
