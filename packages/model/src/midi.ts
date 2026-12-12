/**
 * MIDI import (W13 START → IMPORT): a Standard MIDI File becomes a PADLAB song.
 * Channel 10 drums go to kit tracks (one per drum piece, played as steps); every other channel becomes a
 * General MIDI track. The song is cut into 4-bar Patterns; identical stretches share one Pattern, and SONG
 * lays them out in order.
 */
import type { Block, Note, Part, Song, Step, Track } from './types';
import { makeTrack, newSong } from './song';
import { GM_PROGRAMS } from './gm';
import { placeBlock } from './arrange';
import { regroup } from './families';

export class MidiFileError extends Error {}

export interface MidiNote {
  channel: number;
  pitch: number;
  vel: number;
  /** In quarter notes (beats). */
  start: number;
  length: number;
}
export interface MidiData {
  ppq: number;
  bpm: number;
  timeSig: [number, number];
  notes: MidiNote[];
  /** Program per channel (0–127), from the first program change. */
  programs: Map<number, number>;
  /** Track names by the first channel used on that track. */
  names: Map<number, string>;
}

export function parseMidi(bytes: Uint8Array): MidiData {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const str = (o: number) => String.fromCharCode(...bytes.subarray(o, o + 4));
  if (bytes.length < 14 || str(0) !== 'MThd') throw new MidiFileError('This is not a MIDI file.');
  const ntracks = dv.getUint16(10);
  const division = dv.getUint16(12);
  if (division & 0x8000) throw new MidiFileError('MIDI files timed in SMPTE frames are not supported.');
  const ppq = division || 480;
  let bpm = 120;
  let timeSig: [number, number] = [4, 4];
  let tempoSet = false,
    sigSet = false;
  const notes: MidiNote[] = [];
  const programs = new Map<number, number>();
  const names = new Map<number, string>();
  let pos = 8 + dv.getUint32(4);
  for (let t = 0; t < ntracks && pos + 8 <= bytes.length; t++) {
    const len = dv.getUint32(pos + 4);
    if (str(pos) !== 'MTrk') {
      pos += 8 + len;
      continue;
    }
    let p = pos + 8;
    const end = Math.min(bytes.length, p + len);
    pos = end;
    let tick = 0,
      status = 0;
    let trackName = '';
    let firstChannel = -1;
    const open = new Map<number, { tick: number; vel: number }[]>();
    const vlq = () => {
      let v = 0;
      for (let i = 0; i < 4 && p < end; i++) {
        const b = bytes[p++]!;
        v = (v << 7) | (b & 0x7f);
        if (!(b & 0x80)) break;
      }
      return v;
    };
    while (p < end) {
      tick += vlq();
      let s = bytes[p]!;
      if (s & 0x80) p++;
      else s = status;
      if (s === 0xff) {
        const type = bytes[p++]!;
        const l = vlq();
        if (type === 0x51 && l === 3 && !tempoSet) {
          bpm = 60000000 / ((bytes[p]! << 16) | (bytes[p + 1]! << 8) | bytes[p + 2]!);
          tempoSet = true;
        } else if (type === 0x58 && l >= 2 && !sigSet) {
          const num = bytes[p] ?? 0,
            den = 2 ** (bytes[p + 1] ?? 9);
          // A damaged signature (0 beats, 1/512 notes) would make zero-length bars: keep 4/4.
          if (num >= 1 && num <= 32 && den >= 1 && den <= 64) timeSig = [num, den];
          sigSet = true;
        } else if (type === 0x03) trackName = new TextDecoder().decode(bytes.subarray(p, p + l)).trim();
        p += l;
        continue;
      }
      if (s === 0xf0 || s === 0xf7) {
        p += vlq();
        continue;
      }
      status = s;
      const kind = s & 0xf0,
        ch = s & 0x0f;
      const d1 = bytes[p++]!;
      const d2 = kind === 0xc0 || kind === 0xd0 ? 0 : bytes[p++]!;
      if (kind === 0xc0) {
        if (!programs.has(ch)) programs.set(ch, d1);
        continue;
      }
      const key = (ch << 8) | d1;
      if (kind === 0x90 && d2 > 0) {
        if (firstChannel < 0) firstChannel = ch;
        const list = open.get(key) ?? [];
        list.push({ tick, vel: d2 });
        open.set(key, list);
      } else if (kind === 0x80 || (kind === 0x90 && d2 === 0)) {
        const on = open.get(key)?.shift();
        if (on)
          notes.push({
            channel: ch,
            pitch: d1,
            vel: on.vel,
            start: on.tick / ppq,
            length: Math.max(1 / 16, (tick - on.tick) / ppq),
          });
      }
    }
    if (trackName && firstChannel >= 0 && !names.has(firstChannel)) names.set(firstChannel, trackName);
  }
  if (!notes.length) throw new MidiFileError('This MIDI file has no notes in it.');
  notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  return { ppq, bpm: Math.round(bpm * 10) / 10, timeSig, notes, programs, names };
}

const DRUM_NAMES: Record<number, string> = {
  37: 'Side Stick',
  39: 'Clap',
  41: 'Low Tom',
  43: 'Floor Tom',
  45: 'Mid Tom',
  46: 'Open Hat',
  47: 'Mid Tom 2',
  48: 'High Tom',
  50: 'High Tom 2',
  51: 'Ride',
  53: 'Ride Bell',
  54: 'Tambourine',
  56: 'Cowbell',
  60: 'Hi Bongo',
  61: 'Lo Bongo',
  62: 'Mute Conga',
  63: 'Open Conga',
  64: 'Low Conga',
  70: 'Maracas',
  75: 'Claves',
};
/** GM drum notes that play on the four default kit tracks. */
const KIT_TRACK: Record<number, string> = {
  35: 't1',
  36: 't1',
  38: 't2',
  40: 't2',
  42: 't3',
  44: 't3',
  49: 't4',
  57: 't4',
};
const COLORS = ['#3AA0FF', '#5B8CFF', '#22D3A6', '#7CE0FF', '#B07CFF', '#FF5FA2', '#FFB020', '#8B6CFF'];

export interface MidiImport {
  song: Song;
  report: string[];
}

/** Turn a MIDI file into a song: kit tracks for channel 10, a GM track per other channel, 4-bar Patterns. */
export function midiToSong(bytes: Uint8Array, title: string, now = new Date()): MidiImport {
  const m = parseMidi(bytes);
  const song = newSong(now);
  song.meta.title = title;
  song.meta.template = 'midi';
  song.transport.bpm = song.notebook.bpm = Math.min(300, Math.max(40, m.bpm));
  song.transport.timeSig = [...m.timeSig];
  song.notebook.timeSig = [...m.timeSig];

  const tracks: Track[] = song.tracks.filter((t) => t.kitId);
  const trackFor = new Map<string, string>(); // "d:36" | "c:3" → track id
  let next = 5;
  for (const n of m.notes) {
    const k = n.channel === 9 ? `d:${n.pitch}` : `c:${n.channel}`;
    if (trackFor.has(k)) continue;
    if (n.channel === 9) {
      const fixed = KIT_TRACK[n.pitch];
      if (fixed) {
        trackFor.set(k, fixed);
        continue;
      }
      const id = `t${next++}`;
      tracks.push(
        makeTrack(
          id,
          DRUM_NAMES[n.pitch] ?? `Drum ${n.pitch}`,
          '#FF9F6B',
          { type: 'kit', id: `kit1:${n.pitch}` },
          false,
          {
            kitId: 'kit1',
            kitPiece: n.pitch,
          },
        ),
      );
      trackFor.set(k, id);
    } else {
      const program = (m.programs.get(n.channel) ?? 0) + 1;
      const id = `t${next++}`;
      const name = m.names.get(n.channel) || GM_PROGRAMS[program - 1] || `Channel ${n.channel + 1}`;
      tracks.push(
        makeTrack(
          id,
          name.slice(0, 24),
          COLORS[(next - 6) % COLORS.length]!,
          { type: 'gm', id: 'gm', program },
          true,
        ),
      );
      trackFor.set(k, id);
    }
  }
  song.tracks = tracks;

  const barBeats = m.timeSig[0] * (4 / m.timeSig[1]);
  const chunkBeats = barBeats * 4;
  const stepsPerChunk = Math.round(chunkBeats * 4);
  const lastBeat = m.notes.reduce((e, n) => Math.max(e, n.start + n.length), 0); // no spread: big files
  const chunks = Math.max(1, Math.ceil((lastBeat - 1e-6) / chunkBeats));
  const blocks: Block[] = [];
  const byKey = new Map<string, Block>();
  const layout: (string | null)[] = [];
  for (let c = 0; c < chunks; c++) {
    const from = c * chunkBeats,
      to = from + chunkBeats;
    const parts = new Map<string, Part>();
    const partFor = (id: string) => {
      let p = parts.get(id);
      if (!p) parts.set(id, (p = { trackId: id, steps: [], notes: [] }));
      return p;
    };
    for (const n of m.notes) {
      if (n.start < from - 1e-9 || n.start >= to - 1e-9) continue;
      const id = trackFor.get(n.channel === 9 ? `d:${n.pitch}` : `c:${n.channel}`)!;
      const p = partFor(id);
      if (n.channel === 9) {
        const i = Math.min(stepsPerChunk - 1, Math.round((n.start - from) * 4));
        if (!p.steps.some((s) => s.i === i))
          p.steps.push({ i, vel: n.vel, chance: 100, ratchet: 1, nudgeMs: 0 } as Step);
      } else {
        const start = Math.round((n.start - from) * 960) / 960;
        p.notes.push({
          pitch: n.pitch,
          start,
          length: Math.min(n.length, chunkBeats - start),
          vel: n.vel,
        } as Note);
      }
    }
    if (!parts.size) {
      layout.push(null);
      continue;
    }
    const list = [...parts.values()].sort((a, b) => a.trackId.localeCompare(b.trackId));
    list.forEach((p) => p.steps.sort((a, b) => a.i - b.i));
    const key = JSON.stringify(list);
    let b = byKey.get(key);
    if (!b) {
      b = {
        id: `b${blocks.length + 1}`,
        name: `Pattern ${blocks.length + 1}`,
        color: COLORS[blocks.length % COLORS.length]!,
        lengthSteps: stepsPerChunk,
        stepsPerBeat: 4,
        parts: list,
        chords: [],
        voicing: {},
      };
      blocks.push(b);
      byKey.set(key, b);
    }
    layout.push(b.id);
  }
  song.blocks = blocks;
  song.arrange.lanes = [{ id: 'L1', name: 'MIDI', type: 'block' }];
  layout.forEach((id, c) => id && placeBlock(song, 'L1', id, c * 4));
  const drumPieces = [...trackFor.keys()].filter((k) => k.startsWith('d:')).length;
  const report = [
    `${m.notes.length} notes at ${song.transport.bpm} BPM in ${m.timeSig[0]}/${m.timeSig[1]}.`,
    `${tracks.length} tracks (${drumPieces} drum pieces on Kit 1).`,
    `${chunks * 4} bars cut into ${blocks.length} Patterns of 4 bars, laid out in SONG.`,
  ];
  if (stepsPerChunk > 64) report.push('Bars longer than 4/4 may be cut short.');
  regroup(song); // family order and colours, as on Windows after an import
  return { song, report };
}
