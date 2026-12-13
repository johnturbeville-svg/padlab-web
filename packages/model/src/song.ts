import type { Song, Track } from './types';

/** The sound a new song's Bass Drum starts on: PADLAB's Kick 2 · Punch (it stands for Kit 1's kick: Kit Samples replace it). */
export const STARTER_KICK = 'drum-kick-2';

/**
 * The starter tracks of a new song (PADLAB for Windows Song::createStarter, John 2026-11-14): 16 tracks in his order,
 * each in its family colour (families.ts). Kit pieces use the GM notes the web kits have (Windows uses its studio
 * closed hat 96 and crash 102); the riser is GM 120 Reverse Cymbal, the web's nearest to Windows' EDM riser piece.
 */
const DEFAULT_TRACKS: Array<[string, string, string, Track['instrument'], boolean, Partial<Track>?]> = [
  // John 2026-12-13: new songs start on PADLAB's punchy Kick 2 (the recorded Kit 1 kick sounded hollow to him)
  [
    't1',
    'Bass Drum',
    '#FF3B3B',
    { type: 'sampler', id: STARTER_KICK },
    false,
    { kitId: 'kit1', kitPiece: 36 },
  ],
  ['t2', 'Snare', '#FF3B3B', { type: 'kit', id: 'kit1:38' }, false, { kitId: 'kit1', kitPiece: 38 }],
  ['t3', 'Closed Hat', '#FF3B3B', { type: 'kit', id: 'kit1:42' }, false, { kitId: 'kit1', kitPiece: 42 }],
  ['t4', 'Open Hat', '#FF3B3B', { type: 'kit', id: 'kit1:46' }, false, { kitId: 'kit1', kitPiece: 46 }],
  ['t5', 'Crash', '#FF3B3B', { type: 'kit', id: 'kit1:49' }, false, { kitId: 'kit1', kitPiece: 49 }],
  ['t6', 'Sub / 808', '#3A7BFF', { type: 'vrfx', id: 'halo-subs' }, true],
  ['t7', 'Bass Guitar', '#3A7BFF', { type: 'gm', id: 'gm', program: 34 }, true],
  ['t8', 'Bass Synth', '#3A7BFF', { type: 'gm', id: 'gm', program: 39 }, true],
  ['t9', 'Acoustic Grand Piano', '#3BD95A', { type: 'gm', id: 'gm', program: 1 }, true],
  ['t10', 'Plucked Strings', '#FFD23A', { type: 'gm', id: 'gm', program: 46 }, true],
  ['t11', 'Sustained Strings', '#FFD23A', { type: 'gm', id: 'gm', program: 49 }, true],
  ['t12', 'Horns Sustained', '#FFD23A', { type: 'gm', id: 'gm', program: 62 }, true],
  ['t13', 'Horns Short', '#FFD23A', { type: 'gm', id: 'gm', program: 63 }, true],
  ['t14', 'Bells', '#3BD95A', { type: 'gm', id: 'gm', program: 15 }, true],
  ['t15', 'Pad', '#FF8A1F', { type: 'gm', id: 'gm', program: 90 }, true],
  ['t16', 'Riser', '#A65CFF', { type: 'gm', id: 'gm', program: 120 }, true],
];

export function makeTrack(
  id: string,
  name: string,
  color: string,
  instrument: Track['instrument'],
  pitched: boolean,
  extra: Partial<Track> = {},
): Track {
  return {
    id,
    name,
    color,
    instrument,
    pitched,
    mute: false,
    solo: false,
    arm: false,
    groove: { swingOn: false, swing: 30, humanOn: false, human: 40 },
    quickEq: { lowCutOn: false, lowCutHz: 50, highCutOn: false, highCutHz: 16000 },
    inserts: [],
    sends: { A: 0, B: 0 },
    fader: 0,
    pan: 0,
    automixLocked: false,
    ...extra,
  };
}

export function newSong(now = new Date()): Song {
  const iso = now.toISOString();
  return {
    format: 'padlab',
    version: 1,
    meta: { title: 'Untitled Song', artist: '', created: iso, modified: iso, app: 'PADLAB.Web 0.0' },
    notebook: {
      bpm: 120,
      bpmSynced: true,
      key: { root: 9, scale: 'minor' },
      timeSig: [4, 4],
      mixStyle: 'Pop',
      progressions: [],
      text: '',
    },
    transport: { bpm: 120, timeSig: [4, 4], loop: { on: false, startBar: 0, endBar: 4 }, metronome: false },
    forceToKey: {
      root: 9,
      scale: 'chromatic',
      allow2: false,
      allow6: false,
      allow7: false,
      useSongKey: true,
    },
    tracks: DEFAULT_TRACKS.map(([id, name, color, inst, pitched, extra]) =>
      makeTrack(id, name, color, inst, pitched, extra),
    ),
    kits: [{ id: 'kit1', name: 'Kit 1 · GM Standard', folded: false }],
    blocks: [
      {
        id: 'b1',
        name: 'Pattern 1',
        color: '#FF6A3D',
        lengthSteps: 32, // John: the grid starts with 2 full bars
        stepsPerBeat: 4,
        parts: [],
        chords: [],
        voicing: {},
      },
    ],
    arrange: {
      lanes: [{ id: 'L1', name: '', type: 'block' }], // shown as ROW 1
      clips: [],
      sections: [],
      automation: [],
    },
    console: {},
    finish: {},
    bounce: { lastSettings: {} },
    hearts: [],
  };
}
