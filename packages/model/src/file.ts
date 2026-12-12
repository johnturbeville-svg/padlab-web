/**
 * .padlab read/write (native "Song file .padlab"): a zip with song.json, notebook.txt,
 * audio/, samples/, cover.png and optional versions/. Same format as the native app (decision 4).
 */
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import type { Block, Instrument, Song, Track } from './types';
import { newSong } from './song';
import { upgradeMixes } from './console';
import { regroup } from './families';

export interface PadlabContents {
  song: Song;
  /** Every other file in the zip (audio/…, samples/…, cover.png), kept byte-for-byte. */
  files: Record<string, Uint8Array>;
  /** Human-readable notes about VST3 tracks that got built-in stand-ins. */
  standIns: string[];
}

export class PadlabFileError extends Error {}

type WebTrack = Track & { webStandIn?: Instrument };

/** Pick a built-in stand-in for a VST3 instrument from the track name. */
export function guessStandIn(trackName: string): Instrument {
  const n = trackName.toLowerCase();
  if (/kick|bass drum/.test(n)) return { type: 'kit', id: 'kit1:36' };
  if (/snare|clap/.test(n)) return { type: 'kit', id: 'kit1:38' };
  if (/hat/.test(n)) return { type: 'kit', id: 'kit1:42' };
  if (/cym|crash|ride/.test(n)) return { type: 'kit', id: 'kit1:49' };
  if (/sub|808/.test(n)) return { type: 'vrfx', id: 'halo-subs' };
  if (/bass/.test(n)) return { type: 'gm', id: 'gm', program: 34 };
  if (/pad|atmos/.test(n)) return { type: 'gm', id: 'gm', program: 90 };
  if (/string/.test(n)) return { type: 'gm', id: 'gm', program: 49 };
  if (/lead|synth/.test(n)) return { type: 'gm', id: 'gm', program: 81 };
  return { type: 'gm', id: 'gm', program: 1 };
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Fill missing keys from defaults without ever removing unknown keys (they must survive a round trip). */
function fill<T>(target: unknown, defaults: T): T {
  if (!isObj(target) || !isObj(defaults)) return (target === undefined ? defaults : target) as T;
  for (const [k, v] of Object.entries(defaults)) {
    if (target[k] === undefined) target[k] = structuredClone(v);
    else if (isObj(v) && isObj(target[k])) fill(target[k], v);
  }
  return target as T;
}

/** Turn parsed song.json into a complete Song the web app can use. */
export function normalizeSong(raw: unknown): { song: Song; standIns: string[] } {
  if (!isObj(raw) || raw.format !== 'padlab') throw new PadlabFileError('This file is not a PADLAB song.');
  if (typeof raw.version === 'number' && raw.version > 1)
    throw new PadlabFileError('This song was saved by a newer PADLAB. Update PADLAB.Web to open it.');
  const base = newSong();
  const { tracks: _t, blocks: _b, ...topDefaults } = base;
  void _t;
  void _b;
  const song = fill(raw, topDefaults as unknown as Song);
  if (!Array.isArray(song.tracks)) song.tracks = base.tracks;
  if (!Array.isArray(song.blocks) || !song.blocks.length) song.blocks = base.blocks;

  const trackDefaults = base.tracks[0]!;
  const standIns: string[] = [];
  song.tracks.forEach((t: WebTrack) => {
    const { id: _i, name: _n, color: _c, instrument: _in, kitId: _k, kitPiece: _p, ...rest } = trackDefaults;
    void _i;
    void _n;
    void _c;
    void _in;
    void _k;
    void _p;
    fill(t, rest);
    if (t.instrument?.type === 'vst3') {
      // Decision 4: keep the real plugin untouched; play a built-in stand-in on the web.
      t.originalInstrument = t.instrument;
      t.instrument = t.webStandIn ?? guessStandIn(t.name);
      delete t.webStandIn;
      standIns.push(`${t.name}: VST3 "${t.originalInstrument.id}" plays a built-in stand-in on the web`);
    }
  });
  song.blocks.forEach((b) => {
    // Windows keeps the chord lane as `chordLane`; the web works with `chords` (older web files used that name).
    const lane = (b as Block & { chordLane?: Block['chords'] }).chordLane;
    if (Array.isArray(lane) && !b.chords?.length) b.chords = lane;
    delete (b as Block & { chordLane?: unknown }).chordLane;
    fill(b, { parts: [], chords: [], voicing: {}, stepsPerBeat: 4, lengthSteps: 16 });
    b.parts.forEach((p) => fill(p, { steps: [], notes: [] }));
  });
  upgradeMixes(song); // old SNAPSHOT A / B → named snapshots
  regroup(song); // family order and colours (Windows regroups every song it opens)
  return { song, standIns };
}

/** The song.json the file should contain: VST3 tracks go back to their original plugin. */
export function songForFile(song: Song): unknown {
  const out = structuredClone(song) as Song;
  out.tracks = out.tracks.map((t) => {
    if (!t.originalInstrument) return t;
    const { originalInstrument, ...rest } = t;
    return { ...rest, instrument: originalInstrument, webStandIn: t.instrument } as WebTrack;
  });
  // the chord lane goes back under its Windows name
  out.blocks = out.blocks.map((b) => {
    const { chords, ...rest } = b;
    return { ...rest, chordLane: chords ?? [] } as unknown as Block;
  });
  return out;
}

export function writePadlab(song: Song, files: Record<string, Uint8Array> = {}): Uint8Array {
  const zip: Zippable = {};
  for (const [path, data] of Object.entries(files)) {
    if (path === 'song.json' || path === 'notebook.txt') continue;
    // Audio is already compressed or large; store it as-is for speed.
    zip[path] = [data, { level: /\.(wav|mp3|flac|ogg|png|jpg)$/i.test(path) ? 0 : 6 }];
  }
  zip['song.json'] = [strToU8(JSON.stringify(songForFile(song), null, 1)), { level: 6 }];
  zip['notebook.txt'] = [strToU8(song.notebook.text ?? ''), { level: 6 }];
  return zipSync(zip);
}

export function readPadlab(bytes: Uint8Array): PadlabContents {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes);
  } catch {
    // A bare song.json is accepted too (handy for tests and hand-edited files).
    try {
      const { song, standIns } = normalizeSong(JSON.parse(strFromU8(bytes)));
      return { song, files: {}, standIns };
    } catch (e) {
      if (e instanceof PadlabFileError) throw e;
      throw new PadlabFileError('This file is not a PADLAB song, or it is damaged.');
    }
  }
  const json = entries['song.json'];
  if (!json) throw new PadlabFileError('This .padlab file has no song.json inside.');
  let raw: unknown;
  try {
    raw = JSON.parse(strFromU8(json));
  } catch {
    throw new PadlabFileError('The song.json inside this file is damaged.');
  }
  const { song, standIns } = normalizeSong(raw);
  const files: Record<string, Uint8Array> = {};
  for (const [path, data] of Object.entries(entries)) {
    if (path !== 'song.json' && path !== 'notebook.txt' && !path.endsWith('/')) files[path] = data;
  }
  return { song, files, standIns };
}
