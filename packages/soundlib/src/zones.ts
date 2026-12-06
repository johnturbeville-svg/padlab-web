import type { Zone } from './types';
import { parseSampleName } from './notes';

export interface MapOptions {
  /** Keep at most this many velocity layers (evenly chosen, always keeping the softest and loudest). */
  maxLayers?: number;
  /** Keep at most this many round robins. */
  maxRR?: number;
  /** Use only every Nth sampled note (the engine repitches across the gap). */
  noteStep?: number;
  lowestKey?: number;
  highestKey?: number;
  /** For files numbered by key instead of named by note ("Rode_Man3Open_04.wav"): MIDI note of number 01. */
  indexBase?: number;
}

/** Pick `n` of `items` evenly, always including the first and last. */
export function pickEven<T>(items: T[], n: number): T[] {
  if (n >= items.length) return items;
  if (n <= 1) return [items[items.length - 1]!];
  return Array.from({ length: n }, (_, i) => items[Math.round((i * (items.length - 1)) / (n - 1))]!);
}

/**
 * Builds zones from file names alone (VSCO 2 CE and VCSL ship WAVs named by note / layer / rr).
 * Keys are split halfway between sampled notes; velocity is split evenly across the kept layers.
 * Returns the zones and the files actually used (so the build only encodes those).
 */
export function zonesFromFiles(files: string[], opt: MapOptions = {}): { zones: Zone[]; used: string[] } {
  type P = { f: string; p: NonNullable<ReturnType<typeof parseSampleName>> };
  const byIndex = (f: string) => {
    const m = /_(\d{1,3})\.(wav|flac)$/i.exec(f);
    return m && opt.indexBase !== undefined
      ? { note: opt.indexBase + Number(m[1]) - 1, layer: 0, rr: 1, release: false }
      : null;
  };
  const parsed = files
    .map((f) => ({ f, p: parseSampleName(f) ?? byIndex(f) }))
    .filter((x): x is P => !!x.p && !x.p.release);
  const allNotes = [...new Set(parsed.map((x) => x.p.note))].sort((a, b) => a - b);
  const step = opt.noteStep && opt.noteStep > 1 ? opt.noteStep : 1;
  const notes = allNotes.filter((_, i) => i % step === 0 || i === allNotes.length - 1);
  const allLayers = [...new Set(parsed.map((x) => x.p.layer))].sort((a, b) => a - b);
  const layers = pickEven(allLayers, opt.maxLayers ?? allLayers.length);
  const maxRR = opt.maxRR ?? 4;

  const zones: Zone[] = [];
  const used: string[] = [];
  notes.forEach((root, ni) => {
    const lo =
      ni === 0 ? (opt.lowestKey ?? Math.max(0, root - 12)) : Math.floor((notes[ni - 1]! + root) / 2) + 1;
    const hi =
      ni === notes.length - 1
        ? (opt.highestKey ?? Math.min(127, root + 12))
        : Math.floor((root + notes[ni + 1]!) / 2);
    // A note may be missing some layers: use the nearest layer it has.
    const have = [...new Set(parsed.filter((x) => x.p.note === root).map((x) => x.p.layer))].sort(
      (a, b) => a - b,
    );
    layers.forEach((layer, li) => {
      const actual = have.reduce(
        (best, l) => (Math.abs(l - layer) < Math.abs(best - layer) ? l : best),
        have[0]!,
      );
      const lovel = li === 0 ? 1 : Math.floor((li * 127) / layers.length) + 1;
      const hivel = li === layers.length - 1 ? 127 : Math.floor(((li + 1) * 127) / layers.length);
      const rrs = parsed
        .filter((x) => x.p.note === root && x.p.layer === actual)
        .sort((a, b) => a.p.rr - b.p.rr)
        .slice(0, maxRR);
      rrs.forEach((x, ri) => {
        let s = used.indexOf(x.f);
        if (s < 0) {
          used.push(x.f);
          s = used.length - 1;
        }
        zones.push({
          s,
          lokey: lo,
          hikey: hi,
          root,
          lovel,
          hivel,
          rr: ri + 1,
          rrCount: rrs.length,
          trigger: 'attack',
          tune: 0,
          gainDb: 0,
          pan: 0,
        });
      });
    });
  });
  return { zones, used };
}
