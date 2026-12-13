import { GM_FAMILIES, GM_PROGRAMS, isDrumSound, type Instrument, type Track } from '@padlab/model';
import type { Manifest } from '@padlab/soundlib';

export const KITS = [
  { n: 1, name: 'Kit 1 · Acoustic' },
  { n: 2, name: 'Kit 2 · 808' },
  { n: 3, name: 'Kit 3 · Latin' },
  { n: 4, name: 'Kit 4 · Brush (uses Kit 1 for now)' },
];
const VRFX = [
  { id: 'halo-subs', name: 'HALO SUBS' },
  { id: 'conga-line', name: 'CONGA LINE' },
];

/** What the track strip and inspector call a track's sound. */
export function instrumentLabel(inst: Instrument, manifest: Manifest | null): string {
  switch (inst.type) {
    case 'sampler':
      return manifest?.instruments.find((i) => i.id === inst.id)?.name ?? inst.id;
    case 'kit': {
      const n = Number(/^kit(\d+)/.exec(inst.id)?.[1] ?? 1);
      return KITS.find((k) => k.n === n)?.name.replace(/ \(.*\)$/, '') ?? `Kit ${n}`;
    }
    case 'vrfx':
      return VRFX.find((v) => v.id === inst.id)?.name ?? inst.id;
    case 'vst3':
      return `${inst.id} (VST3)`;
    default:
      if (inst.id === 'gm-perc') return 'GM Percussion';
      return GM_PROGRAMS[(inst.program ?? 1) - 1] ?? 'GM';
  }
}

export interface Choice {
  key: string;
  label: string;
}
export interface ChoiceGroup {
  group: string;
  options: Choice[];
}

/** Every sound a track can play, grouped for the instrument picker. Drum tracks see their own drum's choices first. */
export function instrumentChoices(
  manifest: Manifest | null,
  isKitTrack: boolean,
  kitPiece?: number,
): ChoiceGroup[] {
  const groups: ChoiceGroup[] = [];
  const kits: ChoiceGroup = {
    group: 'Drum kits',
    options: KITS.map((k) => ({ key: `kit:${k.n}`, label: k.name })),
  };
  // PADLAB drums: one group per drum ("Drums · Kick": Kick 1 · Rock … Kick 5 · 808)
  const drums = new Map<string, ChoiceGroup & { piece: number }>();
  for (const i of manifest?.instruments ?? []) {
    if (i.piece === undefined) continue;
    const type = i.name.replace(/ \d+ · .*$/, '');
    if (!drums.has(type)) drums.set(type, { group: `Drums · ${type}`, options: [], piece: i.piece });
    drums.get(type)!.options.push({ key: `sampler:${i.id}`, label: i.name });
  }
  const own = [...drums.values()].filter((g) => g.piece === kitPiece);
  const otherDrums = [...drums.values()].filter((g) => g.piece !== kitPiece);
  if (isKitTrack) groups.push(...own, kits, ...otherDrums);
  const recorded = (manifest?.instruments ?? []).filter((i) => !i.kit && i.piece === undefined);
  if (recorded.length)
    groups.push({
      group: 'Recorded instruments',
      options: recorded.map((i) => ({ key: `sampler:${i.id}`, label: i.name })),
    });
  groups.push({ group: 'VR.FX', options: VRFX.map((v) => ({ key: `vrfx:${v.id}`, label: v.name })) });
  GM_FAMILIES.forEach((fam, f) =>
    groups.push({
      group: `GM · ${fam}`,
      options: GM_PROGRAMS.slice(f * 8, f * 8 + 8).map((name, i) => ({
        key: `gm:${f * 8 + i + 1}`,
        label: name,
      })),
    }),
  );
  if (!isKitTrack) groups.push(kits, ...own, ...otherDrums);
  return groups;
}

export function choiceKey(inst: Instrument): string {
  switch (inst.type) {
    case 'sampler':
      return `sampler:${inst.id}`;
    case 'kit':
      return `kit:${/^kit(\d+)/.exec(inst.id)?.[1] ?? 1}`;
    case 'vrfx':
      return `vrfx:${inst.id}`;
    default:
      return inst.id === 'gm-perc' ? 'kit:1' : `gm:${inst.program ?? 1}`;
  }
}

/** The instrument a picker choice stands for, on this track (kit tracks keep their kit piece). */
export function instrumentFromChoice(
  key: string,
  track: Track,
): { instrument: Instrument; pitched: boolean } {
  const [kind, value] = key.split(':') as [string, string];
  switch (kind) {
    case 'sampler': {
      const instrument: Instrument = { type: 'sampler', id: value };
      return { instrument, pitched: !isDrumSound(instrument) };
    }
    case 'kit':
      return { instrument: { type: 'kit', id: `kit${value}:${track.kitPiece ?? 36}` }, pitched: false };
    case 'vrfx':
      return { instrument: { type: 'vrfx', id: value }, pitched: value === 'halo-subs' };
    default:
      return { instrument: { type: 'gm', id: 'gm', program: Number(value) }, pitched: true };
  }
}

/**
 * Puts a picker choice on a track (call inside store.edit). A PADLAB drum also sets the kit piece it is, so its pads
 * play it at its own pitch; a melodic sound on a track that isn't a kit's drops a drum's piece.
 */
export function applyChoice(t: Track, key: string, manifest: Manifest | null) {
  const { instrument, pitched } = instrumentFromChoice(key, t);
  t.instrument = instrument;
  t.pitched = pitched;
  const piece = isDrumSound(instrument)
    ? manifest?.instruments.find((i) => i.id === instrument.id)?.piece
    : undefined;
  if (piece !== undefined) t.kitPiece = piece;
  else if (!t.kitId && instrument.type !== 'kit') delete t.kitPiece;
}
