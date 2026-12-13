/**
 * What goes into the PADLAB sound library, and how much of each source it keeps.
 * Every source here is CC0 or CC-BY — the credits page is generated from this file.
 * The build fails if the library goes over 350 MB (John's cap) or an instrument over its RAM cap.
 */
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import type { Envelope, Family } from '@padlab/soundlib';

export interface Source {
  repo: string;
  license: 'CC0-1.0' | 'CC-BY-3.0';
  credit: string;
  url: string;
  /** Made here instead of fetched: this command + the output folder writes the files (re-run when the script changes). */
  make?: string[];
}

const DRUMS_SCRIPT = resolve(import.meta.dirname, '../drums/make_drums.py');

export const SOURCES = {
  salamander: {
    repo: 'https://github.com/sfzinstruments/SalamanderGrandPiano.git',
    license: 'CC-BY-3.0',
    url: 'https://github.com/sfzinstruments/SalamanderGrandPiano',
    credit:
      'Salamander Grand Piano V3 by Alexander Holm, licensed under CC BY 3.0 (creativecommons.org/licenses/by/3.0). Trimmed and re-encoded for PADLAB.',
  },
  vsco2: {
    repo: 'https://github.com/sgossner/VSCO-2-CE.git',
    license: 'CC0-1.0',
    url: 'https://github.com/sgossner/VSCO-2-CE',
    credit: 'VSCO 2 Community Edition by Versilian Studios (CC0).',
  },
  vcsl: {
    repo: 'https://github.com/sgossner/VCSL.git',
    license: 'CC0-1.0',
    url: 'https://github.com/sgossner/VCSL',
    credit: 'Versilian Community Sample Library by Versilian Studios (CC0).',
  },
  virtuosity: {
    repo: 'https://github.com/sfzinstruments/virtuosity_drums.git',
    license: 'CC0-1.0',
    url: 'https://github.com/sfzinstruments/virtuosity_drums',
    credit: 'Virtuosity Drums by Versilian Studios and Karoryfer Samples (CC0).',
  },
  padlab: {
    repo: '',
    license: 'CC0-1.0',
    url: 'https://github.com/johnturbeville-svg/padlab-web/tree/main/tools/drums',
    credit: 'PADLAB drums: synthesized by PADLAB (tools/drums/make_drums.py), no recordings (CC0).',
    make: ['python3', DRUMS_SCRIPT],
  },
} satisfies Record<string, Source>;

export type SourceId = keyof typeof SOURCES;

interface Common {
  id: string;
  name: string;
  family: Family;
  gm: number[];
  kit?: number;
  /** PADLAB drums: the GM note this one-shot is. */
  piece?: number;
  source: SourceId;
  envelope: Envelope;
  velCurve: number;
  /** Seconds kept for the lowest and highest notes (interpolated between); longer tails fade out. */
  maxSecondsLow: number;
  maxSecondsHigh: number;
  /** Bake a crossfaded loop into sustained samples so held notes never run out. */
  loop?: boolean;
  channels: 1 | 2;
  kbps: number;
  /** Decoded-memory cap for this instrument, in MB. */
  ramMB: number;
  gainDb?: number;
  /** Level the loudest layer to this peak (dBFS), so every instrument arrives at a similar loudness. Default −8. */
  normalizeTo?: number;
}

/** Pitched instrument mapped from file names (note / layer / round robin). */
export interface FilesRecipe extends Common {
  kind: 'files';
  dir: string;
  match?: string;
  maxLayers?: number;
  maxRR?: number;
  noteStep?: number;
  lowestKey?: number;
  highestKey?: number;
  indexBase?: number;
  /** Files aren't named by note (e.g. timpani tunings): find each one's pitch from the audio at build time. */
  detectPitch?: { minHz: number; maxHz: number };
}

/** Drum kit: each GM note is one piece with its own files. */
export interface KitRecipe extends Common {
  kind: 'kit';
  pieces: {
    note: number;
    dir: string;
    match: string;
    maxLayers: number;
    maxRR: number;
    tune?: number;
    gainDb?: number;
    group?: number;
    offBy?: number;
    /** Take this piece from another source (e.g. VCSL percussion inside the Virtuosity kit). */
    source?: SourceId;
    /** Level this piece on its own (pieces from other recordings); otherwise the kit keeps its natural balance. */
    normalizeTo?: number;
    /** Answer every key (repitched around `note`), not just `note`: a single drum on its own track. */
    span?: boolean;
  }[];
}

export type Recipe = FilesRecipe | KitRecipe;

const PLUCK: Envelope = { attack: 0.001, decay: 0, sustain: 1, release: 0.25 };
const strings = (
  id: string,
  name: string,
  dir: string,
  gm: number[],
  extra: Partial<FilesRecipe> = {},
): FilesRecipe => ({
  kind: 'files',
  id,
  name,
  family: 'strings',
  gm,
  source: 'vsco2',
  dir,
  envelope: { attack: 0.03, decay: 0, sustain: 1, release: 0.45 },
  velCurve: 1.4,
  maxSecondsLow: 6,
  maxSecondsHigh: 5,
  loop: true,
  channels: 2,
  kbps: 112,
  ramMB: 48,
  maxLayers: 3,
  maxRR: 1,
  ...extra,
});
const brass = (
  id: string,
  name: string,
  dir: string,
  gm: number[],
  extra: Partial<FilesRecipe> = {},
): FilesRecipe => ({
  kind: 'files',
  id,
  name,
  family: 'brass',
  gm,
  source: 'vsco2',
  dir,
  envelope: { attack: 0.01, decay: 0, sustain: 1, release: 0.25 },
  velCurve: 1.6,
  maxSecondsLow: 5,
  maxSecondsHigh: 4,
  loop: true,
  channels: 2,
  kbps: 112,
  ramMB: 40,
  maxLayers: 3,
  maxRR: 1,
  ...extra,
});

/** GM percussion notes from VCSL, each levelled to sit under a kit. */
const GM_PERCUSSION: KitRecipe['pieces'] = (
  [
    [39, 'Idiophones/Struck Idiophones/Claps', 'SoloClap_', 3, 1],
    [54, 'Idiophones/Struck Idiophones/Tambourine 1', 'Tamb1_Hit', 1, 2],
    [56, 'Idiophones/Struck Idiophones/Cowbells', 'Cowbell1_Hit', 2, 1],
    [58, 'Idiophones/Struck Idiophones/Vibraslap', 'vibraslap', 1, 1],
    [60, 'Membranophones/Struck Membranophones/Bongos', 'BongoH_Hit1_', 2, 2],
    [61, 'Membranophones/Struck Membranophones/Bongos', 'BongoL_Hit1_', 2, 2],
    [62, 'Membranophones/Struck Membranophones/Conga', 'Conga_HitFM', 2, 1],
    [63, 'Membranophones/Struck Membranophones/Conga', 'Conga_HitN', 2, 2],
    [64, 'Membranophones/Struck Membranophones/Conga', 'Tumba_HitN', 2, 2],
    [67, 'Idiophones/Struck Idiophones/Agogo Bells', 'Agogo_High', 1, 2],
    [68, 'Idiophones/Struck Idiophones/Agogo Bells', 'Agogo_Low', 1, 2],
    [69, 'Idiophones/Struck Idiophones/Cabasa', 'Cabasa1_Hit', 1, 2],
    [70, 'Idiophones/Struck Idiophones/Shaker, Small', 'Shaker_Slap', 1, 2],
    [73, 'Idiophones/Struck Idiophones/Guiro', 'guiro_short', 1, 3],
    [74, 'Idiophones/Struck Idiophones/Guiro', 'guiro_long', 1, 2],
    [75, 'Idiophones/Struck Idiophones/Claves', 'Claves1_Hit', 2, 1],
    [76, 'Idiophones/Struck Idiophones/Woodblock', 'wood_click_', 2, 1],
    [77, 'Idiophones/Struck Idiophones/Woodblock', 'wood_click3_', 2, 1],
    [80, 'Idiophones/Struck Idiophones/Triangles', 'Triangle3_HitM_', 1, 2],
    [81, 'Idiophones/Struck Idiophones/Triangles', 'Triangle3_Hit_', 1, 2],
  ] as const
).map(([note, dir, match, maxLayers, maxRR]) => ({
  note,
  dir,
  match,
  maxLayers,
  maxRR,
  source: 'vcsl' as const,
  normalizeTo: -12,
}));

export const RECIPES: Recipe[] = [
  // Pianos — the Salamander grand is the flagship sound.
  {
    kind: 'files',
    id: 'grand-piano',
    name: 'Grand Piano (Yamaha C5)',
    family: 'piano',
    gm: [1, 2, 3],
    source: 'salamander',
    dir: 'Samples',
    match: '^[A-G]#?\\d+v\\d+\\.flac$',
    maxLayers: 5,
    maxRR: 1,
    envelope: { attack: 0.001, decay: 0, sustain: 1, release: 0.6 },
    velCurve: 1.3,
    maxSecondsLow: 8,
    maxSecondsHigh: 2.5,
    channels: 2,
    kbps: 128,
    ramMB: 150,
    lowestKey: 21,
    highestKey: 108,
  },
  {
    kind: 'files',
    id: 'upright-piano',
    name: 'Upright Piano',
    family: 'piano',
    gm: [4],
    source: 'vsco2',
    dir: 'Keys/Upright Nr1',
    maxLayers: 3,
    maxRR: 1,
    envelope: { attack: 0.001, decay: 0, sustain: 1, release: 0.5 },
    velCurve: 1.3,
    maxSecondsLow: 7,
    maxSecondsHigh: 3,
    channels: 2,
    kbps: 112,
    ramMB: 60,
    lowestKey: 21,
    highestKey: 108,
  },

  // Mallets and organ
  {
    kind: 'files',
    id: 'glockenspiel',
    name: 'Glockenspiel',
    family: 'chromatic',
    gm: [10],
    source: 'vsco2',
    dir: 'Percussion/Glock',
    envelope: PLUCK,
    velCurve: 1.5,
    maxSecondsLow: 3,
    maxSecondsHigh: 2,
    channels: 2,
    kbps: 112,
    ramMB: 12,
    highestKey: 108,
  },
  {
    kind: 'files',
    id: 'marimba',
    name: 'Marimba',
    family: 'chromatic',
    gm: [13],
    source: 'vsco2',
    dir: 'Percussion/Marimba',
    envelope: PLUCK,
    velCurve: 1.5,
    maxSecondsLow: 2.5,
    maxSecondsHigh: 1.5,
    channels: 2,
    kbps: 112,
    ramMB: 12,
  },
  {
    kind: 'files',
    id: 'xylophone',
    name: 'Xylophone',
    family: 'chromatic',
    gm: [14],
    source: 'vsco2',
    dir: 'Percussion/Xylo',
    envelope: PLUCK,
    velCurve: 1.5,
    maxSecondsLow: 1.5,
    maxSecondsHigh: 1,
    channels: 2,
    kbps: 112,
    ramMB: 8,
  },
  {
    kind: 'files',
    id: 'pipe-organ',
    name: 'Pipe Organ',
    family: 'organ',
    gm: [20],
    source: 'vsco2',
    dir: 'Keys/Organ/Loud',
    envelope: { attack: 0.02, decay: 0, sustain: 1, release: 0.4 },
    velCurve: 0.5,
    maxSecondsLow: 5,
    maxSecondsHigh: 4,
    loop: true,
    channels: 2,
    kbps: 112,
    ramMB: 40,
    maxRR: 1,
    indexBase: 36,
  }, // manual numbered from C2 — check by ear

  // Strings
  strings('violins', 'Violin Section', 'Strings/Violin Section/susVib', [41, 49, 50]),
  strings('violas', 'Viola Section', 'Strings/Viola Section/susvib', [42]),
  strings('cellos', 'Cello Section', 'Strings/Cello Section/susvib', [43]),
  strings('contrabass', 'Contrabass', 'Strings/Solo Contrabass/SusVib', [44]),
  strings('tremolo-strings', 'Tremolo Strings', 'Strings/Violin Section/Trem', [45]),
  {
    ...strings('pizzicato', 'Pizzicato Strings', 'Strings/Violin Section/Pizz', [46]),
    envelope: PLUCK,
    loop: false,
    maxSecondsLow: 1.5,
    maxSecondsHigh: 1,
    maxRR: 2,
    ramMB: 16,
  },
  {
    kind: 'files',
    id: 'harp',
    name: 'Concert Harp',
    family: 'strings',
    gm: [47],
    source: 'vsco2',
    dir: 'Strings/Harp',
    envelope: PLUCK,
    velCurve: 1.4,
    maxSecondsLow: 4,
    maxSecondsHigh: 2,
    channels: 2,
    kbps: 112,
    ramMB: 24,
  },
  {
    kind: 'files',
    id: 'timpani',
    name: 'Timpani',
    family: 'strings',
    gm: [48],
    source: 'vcsl',
    dir: 'Membranophones/Struck Membranophones/Timpani 2',
    detectPitch: { minHz: 65, maxHz: 240 },
    envelope: { attack: 0.001, decay: 0, sustain: 1, release: 0.8 },
    velCurve: 1.6,
    maxSecondsLow: 4,
    maxSecondsHigh: 3,
    channels: 2,
    kbps: 112,
    ramMB: 40,
    maxLayers: 3,
    maxRR: 1,
  },

  // Brass
  brass('trumpet', 'Trumpet', 'Brass/Trumpet/sus', [57]),
  brass('trombone', 'Trombone', 'Brass/Tenor Trombone/sus', [58]),
  brass('tuba', 'Tuba', 'Brass/Tuba/sus', [59]),
  brass('muted-trumpet', 'Muted Trumpet', 'Brass/Trumpet/straightM-sus', [60]),
  brass('french-horn', 'French Horn', 'Brass/F Horn/sus', [61, 62]),

  // From VCSL
  {
    kind: 'files',
    id: 'harpsichord',
    name: 'Harpsichord',
    family: 'piano',
    gm: [7],
    source: 'vcsl',
    dir: 'Chordophones/Zithers/Harpsichord, Italian/Sustains/stop1',
    envelope: { attack: 0.001, decay: 0, sustain: 1, release: 0.3 },
    velCurve: 0.8,
    maxSecondsLow: 4,
    maxSecondsHigh: 2,
    channels: 2,
    kbps: 112,
    ramMB: 40,
    maxRR: 1,
  },
  {
    kind: 'files',
    id: 'vibraphone',
    name: 'Vibraphone',
    family: 'chromatic',
    gm: [12],
    source: 'vcsl',
    dir: 'Idiophones/Struck Idiophones/Vibraphone/Hard Mallets',
    envelope: { attack: 0.001, decay: 0, sustain: 1, release: 0.8 },
    velCurve: 1.5,
    maxSecondsLow: 4,
    maxSecondsHigh: 3,
    channels: 2,
    kbps: 112,
    ramMB: 30,
    maxRR: 1,
    maxLayers: 3,
  },
  {
    kind: 'files',
    id: 'tubular-bells',
    name: 'Tubular Bells',
    family: 'chromatic',
    gm: [15],
    source: 'vcsl',
    dir: 'Idiophones/Struck Idiophones/Tubular Bells 2',
    envelope: { attack: 0.001, decay: 0, sustain: 1, release: 1.5 },
    velCurve: 1.5,
    maxSecondsLow: 6,
    maxSecondsHigh: 5,
    channels: 2,
    kbps: 112,
    ramMB: 30,
    maxRR: 1,
  },
  {
    kind: 'files',
    id: 'kalimba',
    name: 'Kalimba',
    family: 'ethnic',
    gm: [109],
    source: 'vcsl',
    dir: 'Idiophones/Plucked Idiophones/Kalimba, Tanzania',
    envelope: PLUCK,
    velCurve: 1.4,
    maxSecondsLow: 2.5,
    maxSecondsHigh: 1.5,
    channels: 2,
    kbps: 112,
    ramMB: 12,
    maxRR: 1,
  },
  {
    kind: 'files',
    id: 'tenor-sax',
    name: 'Tenor Saxophone',
    family: 'reed',
    gm: [65, 66, 67, 68],
    source: 'vcsl',
    dir: 'Aerophones/Reed Aerophones/Tenor Saxophone',
    match: '_NV_Main_',
    envelope: { attack: 0.012, decay: 0, sustain: 1, release: 0.2 },
    velCurve: 1.5,
    maxSecondsLow: 4,
    maxSecondsHigh: 3,
    loop: true,
    channels: 2,
    kbps: 112,
    ramMB: 40,
    maxRR: 1,
    maxLayers: 3,
  },
  {
    kind: 'files',
    id: 'recorder',
    name: 'Alto Recorder',
    family: 'pipe',
    gm: [74, 73, 76, 77, 78, 79, 80],
    source: 'vcsl',
    dir: 'Aerophones/Edge-blown Aerophones/Baroque Alto Recorder',
    match: '_SusVib_',
    envelope: { attack: 0.02, decay: 0, sustain: 1, release: 0.15 },
    velCurve: 1.2,
    maxSecondsLow: 3,
    maxSecondsHigh: 3,
    loop: true,
    channels: 2,
    kbps: 96,
    ramMB: 16,
    maxRR: 1,
  },
  {
    kind: 'files',
    id: 'harmonica',
    name: 'Harmonica',
    family: 'reed',
    gm: [23],
    source: 'vcsl',
    dir: 'Aerophones/Free Aerophones/Harmonica-Hohner-Super64/Sustains/Normal',
    envelope: { attack: 0.015, decay: 0, sustain: 1, release: 0.15 },
    velCurve: 1.2,
    maxSecondsLow: 3,
    maxSecondsHigh: 3,
    loop: true,
    channels: 2,
    kbps: 96,
    ramMB: 16,
    maxRR: 1,
  },

  // Drum kit 1 — real acoustic kit, one stereo mic pair ("mid").
  {
    kind: 'kit',
    id: 'kit-acoustic',
    name: 'Kit 1 · Acoustic',
    family: 'drums',
    gm: [],
    kit: 1,
    source: 'virtuosity',
    envelope: { attack: 0.0005, decay: 0, sustain: 1, release: 0.15 },
    velCurve: 1.2,
    maxSecondsLow: 2.5,
    maxSecondsHigh: 2.5,
    channels: 2,
    kbps: 128,
    ramMB: 90,
    pieces: [
      { note: 35, dir: 'Samples/mid/kick', match: '_kick_snoff_', maxLayers: 4, maxRR: 2 },
      { note: 36, dir: 'Samples/mid/kick', match: '_kick_snon_', maxLayers: 4, maxRR: 3 },
      { note: 37, dir: 'Samples/mid/snare', match: '_snare_crossstick_', maxLayers: 3, maxRR: 2 },
      { note: 38, dir: 'Samples/mid/snare', match: '_snare_center_', maxLayers: 5, maxRR: 3 },
      { note: 40, dir: 'Samples/mid/snare', match: '_snare_rimshot_', maxLayers: 3, maxRR: 2 },
      { note: 41, dir: 'Samples/mid/ltom', match: '_ltom_center_', maxLayers: 3, maxRR: 1, tune: -300 },
      { note: 42, dir: 'Samples/mid/hh', match: '_hh_closed_', maxLayers: 4, maxRR: 3, group: 1 },
      { note: 43, dir: 'Samples/mid/ltom', match: '_ltom_center_', maxLayers: 3, maxRR: 1 },
      { note: 44, dir: 'Samples/mid/hh', match: '_hh_pedal_', maxLayers: 3, maxRR: 2, group: 1 },
      { note: 45, dir: 'Samples/mid/htom', match: '_htom_center_', maxLayers: 3, maxRR: 1, tune: -300 },
      { note: 46, dir: 'Samples/mid/hh', match: '_hh_open_', maxLayers: 3, maxRR: 2, group: 2, offBy: 1 },
      { note: 47, dir: 'Samples/mid/htom', match: '_htom_center_', maxLayers: 3, maxRR: 1, tune: -150 },
      { note: 48, dir: 'Samples/mid/htom', match: '_htom_center_', maxLayers: 3, maxRR: 1 },
      { note: 49, dir: 'Samples/mid/crash', match: '_crash_crash_', maxLayers: 3, maxRR: 2 },
      { note: 50, dir: 'Samples/mid/htom', match: '_htom_center_', maxLayers: 3, maxRR: 1, tune: 200 },
      { note: 51, dir: 'Samples/mid/ride', match: '_ride_ride_', maxLayers: 3, maxRR: 2 },
      { note: 53, dir: 'Samples/mid/ride', match: '_ride_bell_', maxLayers: 3, maxRR: 2 },
      { note: 55, dir: 'Samples/mid/hh', match: '_hh_splash_', maxLayers: 1, maxRR: 2 },
      { note: 57, dir: 'Samples/mid/crash', match: '_crash_sizzle_', maxLayers: 2, maxRR: 2 },
      { note: 59, dir: 'Samples/mid/flatride', match: '_flatride_ride_', maxLayers: 3, maxRR: 2 },
      ...GM_PERCUSSION,
    ],
  },
  // Drum kit 3 — Latin and hand percussion: cajón for kick and snare, congas and bongos for toms.
  {
    kind: 'kit',
    id: 'kit-latin',
    name: 'Kit 3 · Latin',
    family: 'drums',
    gm: [],
    kit: 3,
    source: 'vcsl',
    envelope: { attack: 0.0005, decay: 0, sustain: 1, release: 0.15 },
    velCurve: 1.2,
    maxSecondsLow: 2.5,
    maxSecondsHigh: 2.5,
    channels: 2,
    kbps: 128,
    ramMB: 60,
    pieces: [
      { note: 35, dir: 'Idiophones/Struck Idiophones/Cajon', match: 'Cajon_hit1_', maxLayers: 3, maxRR: 2 },
      { note: 36, dir: 'Idiophones/Struck Idiophones/Cajon', match: 'Cajon_hit1_', maxLayers: 3, maxRR: 2 },
      { note: 37, dir: 'Idiophones/Struck Idiophones/Cajon', match: 'Cajon_hit3_', maxLayers: 3, maxRR: 2 },
      { note: 38, dir: 'Idiophones/Struck Idiophones/Cajon', match: 'Cajon_hit2_', maxLayers: 3, maxRR: 2 },
      {
        note: 40,
        dir: 'Idiophones/Struck Idiophones/Cajon',
        match: 'Cajon_hit2_',
        maxLayers: 3,
        maxRR: 2,
        gainDb: 2,
      },
      {
        note: 41,
        dir: 'Membranophones/Struck Membranophones/Conga',
        match: 'Tumba_HitN',
        maxLayers: 2,
        maxRR: 2,
      },
      {
        note: 42,
        dir: 'Idiophones/Struck Idiophones/Shaker, Small',
        match: 'Shaker_Slap',
        maxLayers: 1,
        maxRR: 2,
        group: 1,
      },
      {
        note: 43,
        dir: 'Membranophones/Struck Membranophones/Conga',
        match: 'Conga_HitN',
        maxLayers: 2,
        maxRR: 2,
      },
      {
        note: 44,
        dir: 'Idiophones/Struck Idiophones/Cabasa',
        match: 'Cabasa1_Hit',
        maxLayers: 1,
        maxRR: 2,
        group: 1,
      },
      {
        note: 45,
        dir: 'Membranophones/Struck Membranophones/Conga',
        match: 'Quinto_HitN',
        maxLayers: 2,
        maxRR: 2,
      },
      {
        note: 46,
        dir: 'Idiophones/Struck Idiophones/Tambourine 1',
        match: 'Tamb1_Shake',
        maxLayers: 1,
        maxRR: 2,
        group: 2,
        offBy: 1,
      },
      {
        note: 47,
        dir: 'Membranophones/Struck Membranophones/Bongos',
        match: 'BongoL_Hit1_',
        maxLayers: 2,
        maxRR: 2,
      },
      {
        note: 48,
        dir: 'Membranophones/Struck Membranophones/Bongos',
        match: 'BongoH_Hit1_',
        maxLayers: 2,
        maxRR: 2,
      },
      {
        note: 49,
        dir: 'Samples/mid/crash',
        match: '_crash_crash_',
        maxLayers: 2,
        maxRR: 2,
        source: 'virtuosity',
        normalizeTo: -10,
      },
      {
        note: 50,
        dir: 'Membranophones/Struck Membranophones/Conga',
        match: 'Quinto_HitFM',
        maxLayers: 2,
        maxRR: 1,
      },
      {
        note: 51,
        dir: 'Samples/mid/ride',
        match: '_ride_ride_',
        maxLayers: 2,
        maxRR: 2,
        source: 'virtuosity',
        normalizeTo: -12,
      },
      {
        note: 53,
        dir: 'Samples/mid/ride',
        match: '_ride_bell_',
        maxLayers: 2,
        maxRR: 2,
        source: 'virtuosity',
        normalizeTo: -12,
      },
      ...GM_PERCUSSION.filter((p) => ![60, 61, 62, 63, 64].includes(p.note)),
      {
        note: 60,
        dir: 'Membranophones/Struck Membranophones/Bongos',
        match: 'BongoH_Hit1_',
        maxLayers: 2,
        maxRR: 2,
      },
      {
        note: 61,
        dir: 'Membranophones/Struck Membranophones/Bongos',
        match: 'BongoL_Hit1_',
        maxLayers: 2,
        maxRR: 2,
      },
      {
        note: 62,
        dir: 'Membranophones/Struck Membranophones/Conga',
        match: 'Conga_HitFM',
        maxLayers: 2,
        maxRR: 1,
      },
      {
        note: 63,
        dir: 'Membranophones/Struck Membranophones/Conga',
        match: 'Conga_HitN',
        maxLayers: 2,
        maxRR: 2,
      },
      {
        note: 64,
        dir: 'Membranophones/Struck Membranophones/Conga',
        match: 'Tumba_HitN',
        maxLayers: 2,
        maxRR: 2,
      },
    ],
  },
  // PADLAB drums: 27 drum types x 5 choices, one instrument each, synthesized by tools/drums/make_drums.py.
  ...padlabDrums(),
];

function padlabDrums(): KitRecipe[] {
  const list = JSON.parse(execFileSync('python3', [DRUMS_SCRIPT, '--list']).toString()) as {
    id: string;
    dir: string;
    name: string;
    note: number;
  }[];
  return list.map((d) => ({
    kind: 'kit',
    id: d.id,
    name: d.name,
    family: 'drums',
    gm: [],
    piece: d.note,
    source: 'padlab',
    envelope: { attack: 0.0005, decay: 0, sustain: 1, release: 0.15 },
    velCurve: 1,
    maxSecondsLow: 5,
    maxSecondsHigh: 5,
    channels: 2,
    kbps: 112,
    ramMB: 16,
    pieces: [{ note: d.note, dir: d.dir, match: `${d.dir}_`, maxLayers: 3, maxRR: 3, span: true }],
  }));
}
