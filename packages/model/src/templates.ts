/**
 * START templates (W13): 20 Styles (tempo + kit + AutoMix style), 6 Moods, 1989 Mode and a demo song.
 * Each template is an ordinary new song with a few settings changed, so it saves and opens like any song.
 */
import type { Song, Step, Track } from './types';
import { makeTrack, newSong } from './song';
import { placeChords } from './pianoGrid';
import { parseChord, splitChords } from './chords';
import { placeBlock } from './arrange';
import { isDrumSound } from './families';

type Groove = 'none' | 'backbeat' | 'four' | 'trap' | 'half' | 'latin' | 'shuffle' | 'march';

export interface Template {
  id: string;
  group: 'Styles' | 'Moods' | 'Special';
  name: string;
  desc: string;
  bpm: number;
  /** Drum kit 1–4 (Kit 4 · Brush plays Kit 1 until a brush library is added). */
  kit: number;
  mixStyle: string;
  key?: Song['notebook']['key'];
  groove: Groove;
}

const T = (
  name: string,
  bpm: number,
  kit: number,
  groove: Groove,
  desc: string,
  mixStyle = name,
): Template => ({ id: `style:${name}`, group: 'Styles', name, desc, bpm, kit, mixStyle, groove });

/** One per AutoMix style, same order as FINISH. */
export const STYLE_TEMPLATES: Template[] = [
  T('Pop', 112, 1, 'backbeat', 'Bright and polished, 112 BPM'),
  T('Hip-Hop/Trap', 140, 2, 'trap', '808 kit, rolling hats, 140 BPM'),
  T('R&B', 84, 2, 'half', 'Smooth and warm, 84 BPM'),
  T('Rock', 128, 1, 'backbeat', 'Live kit, driving backbeat, 128 BPM'),
  T('Metal', 160, 1, 'backbeat', 'Tight and heavy, 160 BPM'),
  T('Country', 104, 1, 'shuffle', 'Train-beat feel, 104 BPM'),
  T('Folk', 92, 4, 'half', 'Brush kit, gentle, 92 BPM'),
  T('Jazz', 120, 4, 'shuffle', 'Brush kit, swung, 120 BPM'),
  T('Latin', 100, 3, 'latin', 'Latin kit and congas, 100 BPM'),
  T('Reggaeton', 94, 2, 'latin', 'Dembow groove, 94 BPM'),
  T('Disco', 118, 1, 'four', 'Four on the floor, open hats, 118 BPM'),
  T('House', 124, 2, 'four', 'Four on the floor, 124 BPM'),
  T('EDM', 128, 2, 'four', 'Big room, sidechain pump, 128 BPM'),
  T('Techno', 132, 2, 'four', 'Driving and dark, 132 BPM'),
  T('Rave', 140, 2, 'four', '90s energy, 140 BPM'),
  T('Dubstep', 140, 2, 'half', 'Half-time drop, 140 BPM'),
  T('BroStep', 150, 2, 'half', 'Aggressive half-time, 150 BPM'),
  T('Orchestral', 90, 1, 'none', 'Strings and timpani, no drum loop, 90 BPM'),
  T('Symphonic Band', 108, 1, 'march', 'Concert band, 108 BPM'),
  T('Marching Band', 116, 1, 'march', 'Drumline cadence, 116 BPM'),
];

const M = (
  name: string,
  bpm: number,
  kit: number,
  groove: Groove,
  mixStyle: string,
  root: number,
  scale: 'major' | 'minor',
  desc: string,
): Template => ({
  id: `mood:${name}`,
  group: 'Moods',
  name,
  desc,
  bpm,
  kit,
  mixStyle,
  key: { root, scale },
  groove,
});

export const MOOD_TEMPLATES: Template[] = [
  M('Late Night', 78, 2, 'half', 'R&B', 9, 'minor', 'Slow, warm and low, A minor'),
  M('Sunday Morning', 92, 4, 'half', 'Folk', 7, 'major', 'Easy brushes, G major'),
  M('Stadium', 128, 1, 'backbeat', 'Rock', 4, 'major', 'Big drums, E major'),
  M('Rainy Drive', 86, 1, 'backbeat', 'Pop', 2, 'minor', 'Moody pop, D minor'),
  M('Sunrise Run', 124, 2, 'four', 'House', 0, 'major', 'Bright and steady, C major'),
  M('Campfire', 100, 4, 'shuffle', 'Country', 2, 'major', 'Acoustic and loose, D major'),
];

export const MODE_1989: Template = {
  id: '1989',
  group: 'Special',
  name: '1989 Mode',
  desc: '16 MIDI tracks, General MIDI only, no effects, green LCDs. Patterns are called Parts.',
  bpm: 120,
  kit: 1,
  mixStyle: 'Pop',
  groove: 'backbeat',
};

export const TEMPLATES: Template[] = [...STYLE_TEMPLATES, ...MOOD_TEMPLATES, MODE_1989];

const step = (i: number, vel = 100): Step => ({ i, vel, chance: 100, ratchet: 1, nudgeMs: 0 });

/** One bar of 16ths per drum: kick, snare, hats. */
function grooveSteps(g: Groove): { kick: Step[]; snare: Step[]; hats: Step[] } {
  const at = (list: number[], vel = 100) => list.map((i) => step(i, vel));
  const every = (n: number, vel = 80) =>
    at(
      Array.from({ length: 16 / n }, (_, i) => i * n),
      vel,
    );
  switch (g) {
    case 'four':
      return { kick: at([0, 4, 8, 12]), snare: at([4, 12], 90), hats: at([2, 6, 10, 14], 85) };
    case 'trap':
      return {
        kick: at([0, 7, 10]),
        snare: at([8], 100),
        hats: [...every(1, 70).filter((s) => s.i !== 14), { ...step(14, 75), ratchet: 3 }],
      };
    case 'half':
      return { kick: at([0, 10]), snare: at([8]), hats: every(2, 75) };
    case 'latin':
      return { kick: at([0, 3, 8, 11]), snare: at([3, 6, 11, 14], 85), hats: every(2, 70) };
    case 'shuffle':
      return { kick: at([0, 8]), snare: at([4, 12]), hats: at([0, 3, 4, 7, 8, 11, 12, 15], 70) };
    case 'march':
      return { kick: at([0, 8]), snare: at([4, 6, 12, 13, 14], 85), hats: every(4, 70) };
    case 'none':
      return { kick: [], snare: [], hats: [] };
    default:
      return { kick: at([0, 8, 10]), snare: at([4, 12]), hats: every(2, 80) };
  }
}

/** Point every kit track at drum kit n (1–4), the starter's PADLAB kick too. */
export function setKit(song: Song, n: number) {
  for (const t of song.tracks)
    if (t.kitId && (t.instrument.type === 'kit' || isDrumSound(t.instrument)))
      t.instrument = { type: 'kit', id: `kit${n}:${t.kitPiece ?? 36}` };
  const names = ['Kit 1 · Acoustic', 'Kit 2 · 808', 'Kit 3 · Latin', 'Kit 4 · Brush'];
  if (song.kits[0]) song.kits[0].name = names[n - 1] ?? names[0]!;
}

const GM_1989: Array<[string, number, string]> = [
  ['Piano', 1, '#3AA0FF'],
  ['E. Piano', 5, '#5BB8FF'],
  ['Organ', 17, '#7CE0FF'],
  ['Guitar', 26, '#22D3A6'],
  ['Bass', 34, '#5B8CFF'],
  ['Strings', 49, '#FF5FA2'],
  ['Choir', 53, '#FF8FC0'],
  ['Brass', 62, '#FFB020'],
  ['Sax', 66, '#FFD166'],
  ['Flute', 74, '#B5F2FF'],
  ['Lead', 81, '#B07CFF'],
  ['Pad', 90, '#8B6CFF'],
];

/** A new song from a START template. */
export function songFromTemplate(t: Template, now = new Date()): Song {
  const song = newSong(now);
  song.meta.template = t.id;
  song.transport.bpm = t.bpm;
  song.notebook.bpm = t.bpm;
  song.notebook.mixStyle = t.mixStyle;
  song.finish.style = t.mixStyle;
  if (t.key) {
    song.notebook.key = { ...t.key };
    song.forceToKey.root = t.key.root;
  }
  if (t.id === '1989') {
    const drums = song.tracks.filter((tr) => tr.kitId).slice(0, 4);
    song.tracks = [
      ...drums,
      ...GM_1989.map(([name, program, color], i): Track =>
        makeTrack(`t${i + 5}`, name, color, { type: 'gm', id: 'gm', program }, true),
      ),
    ];
    song.console.fxBypassAll = true;
    song.blocks[0]!.name = 'Part 1';
  }
  setKit(song, t.kit);
  const g = grooveSteps(t.groove);
  const b = song.blocks[0]!;
  b.name = t.id === '1989' ? 'Part 1' : `${t.name} Beat`;
  b.parts = (
    [
      ['t1', g.kick],
      ['t2', g.snare],
      ['t3', g.hats],
    ] as const
  )
    .filter(([, steps]) => steps.length)
    .map(([trackId, steps]) => ({ trackId, steps: [...steps], notes: [] }));
  song.meta.title = t.id === '1989' ? 'Untitled 1989 Song' : `Untitled ${t.name} Song`;
  return song;
}

/** The built-in demo: a four-bar groove with bass and pad chords, laid out in SONG. */
export function demoSong(now = new Date()): Song {
  const song = songFromTemplate(MOOD_TEMPLATES[0]!, now);
  song.meta.title = 'Late Night Demo';
  song.meta.artist = 'VR.FX';
  song.meta.template = 'demo';
  const b = song.blocks[0]!;
  b.name = 'Late Night Groove';
  b.lengthSteps = 64;
  // Repeat the one-bar beat across four bars.
  b.parts.forEach((p) => {
    p.steps = [0, 1, 2, 3].flatMap((bar) => p.steps.map((s) => ({ ...s, i: s.i + bar * 16 })));
  });
  const prog = 'Am7 Fmaj7 C G';
  const id = (name: string) => song.tracks.find((t) => t.name === name)!.id;
  placeChords(song, 0, id('Pad'), prog, 4, 0, 78);
  const bass = {
    trackId: id('Bass Guitar'),
    steps: [] as Step[],
    notes: [] as Song['blocks'][0]['parts'][0]['notes'],
  };
  splitChords(prog).forEach((c, i) => {
    const root = parseChord(c)!.root;
    const pitch = 36 + root;
    bass.notes.push(
      { pitch, start: i * 4, length: 1.5, vel: 100 },
      { pitch, start: i * 4 + 2.5, length: 1, vel: 88 },
    );
  });
  b.parts.push(bass);
  song.notebook.progressions = [{ name: 'Verse', chords: prog }];
  song.notebook.text = 'Late Night Demo — a starting point. Try AutoMix on FINISH, then BOUNCE.';
  song.arrange.sections = [
    { name: 'INTRO', startBar: 0, lengthBars: 4, color: '#7CE0FF' },
    { name: 'VERSE', startBar: 4, lengthBars: 8, color: '#FFB020' },
  ];
  for (const bar of [0, 4, 8]) placeBlock(song, 'L1', b.id, bar);
  return song;
}
