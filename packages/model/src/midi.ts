/**
 * Standard MIDI File reader. `readMidi` / `midiToSong` in importers.ts turn it into PADLAB tracks and Patterns.
 */
import { ImportError } from './importers';

export class MidiFileError extends ImportError {}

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
  /** Marker events (FF 06), in beats. */
  markers: { beat: number; name: string }[];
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
  const markers: { beat: number; name: string }[] = [];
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
        else if (type === 0x06) {
          const name = new TextDecoder().decode(bytes.subarray(p, p + l)).trim();
          if (name) markers.push({ beat: tick / ppq, name });
        }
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
  markers.sort((a, b) => a.beat - b.beat);
  return { ppq, bpm: Math.round(bpm * 10) / 10, timeSig, notes, programs, names, markers };
}
