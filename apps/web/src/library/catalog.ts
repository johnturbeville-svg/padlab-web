/** The SOUNDS index (W15): every sound, kit, effect, preset and sample, built from what this copy has. */
import { GM_FAMILIES, GM_PROGRAMS, newSong, type CatalogItem, type Song } from '@padlab/model';
import { EFFECTS, type EffectId } from '@padlab/engine';
import type { Manifest } from '@padlab/soundlib';
import { KITS } from '../instruments';

const BOTH = 'Win11 + Android' as const;

/** VR.FX devices: what runs on the web now, and what waits for vrfx_core (Windows app only until then). */
const VRFX_DEVICES: Omit<CatalogItem, 'category' | 'format'>[] = [
  {
    key: 'vrfx:halo-subs',
    tag: 'VR.FX',
    name: 'HALO SUBS',
    desc: '808 sub bass with glide and drive',
    keywords: 'instrument bass sub 808',
    runsOn: BOTH,
  },
  {
    key: 'vrfx:conga-line',
    tag: 'VR.FX',
    name: 'CONGA LINE',
    desc: 'Latin, Cuban, dance and folk hand percussion',
    keywords: 'instrument percussion congas bongos',
    runsOn: BOTH,
  },
  {
    key: 'vrfx:halftime',
    tag: 'VR.FX',
    name: 'HALFTIME',
    desc: 'Marching band and drum corps: DRUMLINE and PIT + BAND modes',
    keywords: 'instrument drums marching snare drumline',
    runsOn: 'Win11 only',
  },
  {
    key: 'vrfx:backbeat',
    tag: 'VR.FX',
    name: 'BACKBEAT',
    desc: 'Snare drums from 808-style to classic rock and piccolo, listed by year',
    keywords: 'instrument snare drums',
    runsOn: 'Win11 only',
  },
  {
    key: 'vrfx:glitchbox',
    tag: 'VR.FX FX',
    name: 'GLITCHBOX',
    desc: 'Glitch and stutter effect',
    keywords: 'effect stutter',
    runsOn: 'Win11 only',
  },
];

/** Built-in sounds that play on the web today (others need vrfx_core). */
export const WEB_VRFX = new Set(['vrfx:halo-subs', 'vrfx:conga-line']);

const mb = (b: number) => `${(b / 1048576).toFixed(1)} MB`;

export function buildCatalog(manifest: Manifest | null, song: Song, audioFiles: string[]): CatalogItem[] {
  const items: CatalogItem[] = [];
  for (const i of manifest?.instruments ?? []) {
    if (i.kit) continue;
    items.push({
      key: `sampler:${i.id}`,
      category: 'generators',
      tag: i.piece ? 'DRUM' : 'RECORDED',
      name: i.name,
      desc: i.piece ? 'PADLAB drum · synthesized, no recordings (CC0)' : `Recorded ${i.family} · ${i.credit}`,
      keywords: `${i.family} ${i.gm.map((g) => GM_PROGRAMS[g - 1] ?? '').join(' ')}`,
      format: `${i.piece ? 'Drum hits' : 'Recorded samples'} · ${mb(i.packs.reduce((a, p) => a + p.bytes, 0))} download`,
      runsOn: BOTH,
      license: i.license,
    });
  }
  GM_PROGRAMS.forEach((name, n) => {
    const fam = GM_FAMILIES[Math.floor(n / 8)] ?? '';
    items.push({
      key: `gm:${n + 1}`,
      category: 'generators',
      tag: 'SYNTH',
      name,
      desc: `General MIDI ${fam} · program ${n + 1}`,
      keywords: fam,
      format: 'PADLAB synth engine',
      runsOn: BOTH,
    });
  });
  for (const d of VRFX_DEVICES)
    items.push({
      ...d,
      category: 'vrfx',
      format: d.runsOn === BOTH ? 'VR.FX device' : 'VR.FX device (web version coming with vrfx_core)',
    });

  for (const [id, def] of Object.entries(EFFECTS) as [EffectId, (typeof EFFECTS)[EffectId]][]) {
    const cat = def.vrfx ? 'vrfx' : 'effects';
    items.push({
      key: `fx:${id}`,
      category: cat,
      tag: def.vrfx ? 'VR.FX FX' : 'EFFECT',
      name: def.name,
      desc: `${def.vrfx ? 'VR.FX' : 'PADLAB stock'} effect · ${def.presets.length} presets${def.sidechain ? ' · sidechain' : ''}`,
      keywords: `effect ${def.knobs.map((k) => k.label).join(' ')}`,
      format: def.vrfx ? 'VR.FX effect' : 'Stock effect',
      runsOn: BOTH,
      presets: def.presets.length,
    });
    for (const [p] of def.presets)
      items.push({
        key: `preset:${id}:${p}`,
        category: cat,
        tag: 'PRESET',
        name: p,
        desc: `${def.name} preset`,
        keywords: `${def.name} preset`,
        format: `${def.name} preset`,
        runsOn: BOTH,
        parent: id,
      });
  }

  for (const k of KITS)
    items.push({
      key: `kit:${k.n}`,
      category: 'kits',
      tag: 'KIT',
      name: k.name.replace(/ \(.*\)$/, ''),
      desc:
        k.n === 4 ? 'Brushes — plays Kit 1 until a brush library is added' : 'Drum kit for the kit tracks',
      keywords: 'drums kit',
      format: k.n === 2 ? 'PADLAB 808 drum synth' : 'Recorded drum kit',
      runsOn: BOTH,
    });

  const vst = new Map<string, Song['tracks'][0]>();
  for (const t of song.tracks) if (t.originalInstrument?.type === 'vst3') vst.set(t.originalInstrument.id, t);
  for (const [id, t] of vst)
    items.push({
      key: `vst3:${id}`,
      category: 'vstInstruments',
      tag: 'VST3',
      name: id,
      desc: `Used by “${t.name}” in this song. Plays a built-in stand-in on the web.`,
      format: 'VST3 plugin',
      runsOn: 'Win11 only',
    });

  for (const path of audioFiles)
    items.push({
      key: `sample:${path}`,
      category: 'samples',
      tag: 'SAMPLE',
      name: path.replace(/^audio\//, ''),
      desc: 'Audio in this song',
      keywords: 'audio sample',
      format: (path.split('.').pop() ?? '').toUpperCase(),
      runsOn: BOTH,
    });
  return items;
}

/** A one-track song that plays a short phrase on one sound, for ▶ preview. */
export function previewSong(key: string, piece?: number): Song | null {
  const s = newSong();
  const kind = key.split(':')[0];
  const base = s.tracks.find((t) => t.id === 't10')!;
  if (piece !== undefined) {
    // A PADLAB drum: a few hits from soft to hard, so every velocity layer is heard.
    s.tracks = [
      { ...base, instrument: { type: 'sampler', id: key.slice(8) }, pitched: false, kitPiece: piece },
    ];
    const hits: [number, number][] = [
      [0, 112],
      [4, 64],
      [8, 96],
      [10, 40],
      [12, 127],
    ];
    s.blocks[0]!.parts = [
      {
        trackId: base.id,
        steps: hits.map(([i, vel]) => ({ i, vel, chance: 100, ratchet: 1, nudgeMs: 0 })),
        notes: [],
      },
    ];
    return s;
  }
  if (kind === 'kit') {
    const n = key.split(':')[1];
    s.tracks = s.tracks
      .filter((t) => t.kitId)
      .map((t) => ({ ...t, instrument: { type: 'kit', id: `kit${n}:${t.kitPiece}` } }));
    s.blocks[0]!.parts = [
      ['t1', [0, 6, 8]],
      ['t2', [4, 12]],
      ['t3', [0, 2, 4, 6, 8, 10, 12, 14]],
    ].map(([trackId, idx]) => ({
      trackId: trackId as string,
      steps: (idx as number[]).map((i) => ({ i, vel: 100, chance: 100, ratchet: 1, nudgeMs: 0 })),
      notes: [],
    }));
    return s;
  }
  let instrument: Song['tracks'][0]['instrument'];
  let low = false;
  if (kind === 'gm') instrument = { type: 'gm', id: 'gm', program: Number(key.split(':')[1]) };
  else if (kind === 'sampler') instrument = { type: 'sampler', id: key.slice(8) };
  else if (key === 'vrfx:halo-subs' || key === 'vrfx:conga-line') {
    instrument = { type: 'vrfx', id: key.slice(5) };
    low = key === 'vrfx:halo-subs';
  } else return null;
  if (kind === 'gm') {
    const p = Number(key.split(':')[1]);
    low = (p >= 33 && p <= 40) || p === 44;
  }
  s.tracks = [{ ...base, instrument, pitched: true }];
  const root = low ? 36 : 60;
  const phrase = [0, 4, 7, 12, 7, 4];
  s.blocks[0]!.parts = [
    {
      trackId: base.id,
      steps: [],
      notes: [
        ...phrase.map((iv, i) => ({ pitch: root + iv, start: i * 0.5, length: 0.45, vel: 96 })),
        ...[0, 4, 7].map((iv) => ({ pitch: root + iv, start: 3, length: 1, vel: 90 })),
      ],
    },
  ];
  return s;
}
