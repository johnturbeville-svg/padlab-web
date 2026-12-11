import type { Song, Track } from './types';

/** The 12 default tracks from the native blueprint's Decision Log, in order. */
const DEFAULT_TRACKS: Array<[string, string, string, Track['instrument'], boolean, Partial<Track>?]> = [
  ['t1', 'Bass Drum', '#FF6A3D', { type: 'kit', id: 'kit1:36' }, false, { kitId: 'kit1', kitPiece: 36 }],
  ['t2', 'Snare', '#FFB020', { type: 'kit', id: 'kit1:38' }, false, { kitId: 'kit1', kitPiece: 38 }],
  ['t3', 'Hats', '#FFE45C', { type: 'kit', id: 'kit1:42' }, false, { kitId: 'kit1', kitPiece: 42 }],
  ['t4', 'Cymbals', '#FFF3B0', { type: 'kit', id: 'kit1:49' }, false, { kitId: 'kit1', kitPiece: 49 }],
  ['t5', 'GM Percussion', '#FF9F6B', { type: 'gm', id: 'gm-perc' }, false],
  ['t6', 'CONGA LINE', '#22D3A6', { type: 'vrfx', id: 'conga-line' }, false],
  ['t7', 'HALO SUBS', '#8B6CFF', { type: 'vrfx', id: 'halo-subs' }, true],
  ['t8', 'Bass Guitar', '#5B8CFF', { type: 'gm', id: 'gm', program: 34 }, true],
  ['t9', 'Bass Synth', '#B07CFF', { type: 'gm', id: 'gm', program: 39 }, true],
  ['t10', 'Piano', '#3AA0FF', { type: 'gm', id: 'gm', program: 1 }, true],
  ['t11', 'Pad', '#7CE0FF', { type: 'gm', id: 'gm', program: 90 }, true],
  ['t12', 'Strings', '#FF5FA2', { type: 'gm', id: 'gm', program: 49 }, true],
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
        lengthSteps: 16,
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
