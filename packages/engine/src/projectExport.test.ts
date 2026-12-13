import { describe, expect, it } from 'vitest';
import { gunzipSync, strFromU8 } from 'fflate';
import {
  newSong,
  readAbleton,
  readDawProject,
  readFlp,
  readMidi,
  readReaper,
  type Arrangement,
  type Song,
} from '@padlab/model';
import {
  exportSong,
  flexPresetFor,
  writeAbleton,
  writeDawProject,
  writeFlp,
  writeMidi,
  writeReaper,
} from './projectExport';

/** The starter song with a kick on beats 1 and 3, a piano C–E, and the 2-bar Pattern placed for 3 bars from bar 2. */
function demo(): Song {
  const s = newSong();
  s.transport.bpm = 100;
  const b = s.blocks[0]!;
  b.parts.push({
    trackId: 't1',
    steps: [0, 8].map((i) => ({ i, vel: 110, chance: 100, ratchet: 1, nudgeMs: 0 })),
    notes: [],
  });
  b.parts.push({
    trackId: 't9',
    steps: [],
    notes: [
      { pitch: 60, start: 0, length: 1, vel: 90 },
      { pitch: 64, start: 4, length: 2, vel: 80 },
    ],
  });
  s.arrange.clips.push({ laneId: 'L1', blockId: b.id, startBar: 1, lengthBars: 3, offsetSteps: 0 });
  s.arrange.sections.push({ name: 'Verse', startBar: 1, lengthBars: 3, color: '#3AA0FF' });
  return s;
}

describe('EXPORT: MIDI, REAPER, DAWproject', () => {
  it('SONG clips repeat their Pattern and are cut at the clip end; drums on channel 10', () => {
    const x = exportSong(demo(), 0);
    const kick = x.tracks.find((t) => t.t.id === 't1')!;
    expect(kick.channel).toBe(9);
    expect(kick.notes.map((n) => n.tick / 960)).toEqual([4, 6, 12, 14]); // bars 2 and 4, beats 1 and 3
    const piano = x.tracks.find((t) => t.t.id === 't9')!;
    expect(piano.program).toBe(0);
    // the 3-bar clip ends inside the second pass: its E (beat 16) is past the end
    expect(piano.notes.map((n) => [n.pitch, n.tick / 960, n.dur / 960])).toEqual([
      [60, 4, 1],
      [64, 8, 2],
      [60, 12, 1],
    ]);
    expect(x.endTick).toBe(16 * 960);
    expect(x.markers).toEqual([{ tick: 4 * 960, name: 'Verse', color: '#3AA0FF' }]);
  });
  it('the MIDI file reads back with the same notes, tempo and marker', () => {
    const a = readMidi(writeMidi(demo(), 0), 'Back');
    expect(a.bpm).toBe(100);
    expect(a.markers).toEqual([{ beat: 4, name: 'Verse' }]);
    const drums = a.parts.find((p) => p.drums)!;
    expect(drums.notes.map((n) => [n.pitch, n.start])).toEqual([
      [36, 4],
      [36, 6],
      [36, 12],
      [36, 14],
    ]);
    const piano = a.parts.find((p) => p.name === 'Acoustic Grand Piano')!;
    expect(piano.notes.map((n) => [n.pitch, n.start, n.length])).toEqual([
      [60, 4, 1],
      [64, 8, 2],
      [60, 12, 1],
    ]);
  });
  it('REAPER and DAWproject read back through PADLAB’s own importers', () => {
    for (const a of [
      readReaper(new TextEncoder().encode(writeReaper(demo(), 0)), 'R'),
      readDawProject(writeDawProject(demo(), 0), 'D'),
    ]) {
      expect(a.bpm).toBe(100);
      expect(a.markers).toEqual([{ beat: 4, name: 'Verse' }]);
      const piano = a.parts.find((p) => p.name === 'Acoustic Grand Piano')!;
      expect(piano.notes.map((n) => [n.pitch, +n.start.toFixed(3), +n.length.toFixed(3)])).toEqual([
        [60, 4, 1],
        [64, 8, 2],
        [60, 12, 1],
      ]);
    }
  });
});

/** demo() plus a 1-bar clip at bar 6 that starts 4 beats into the Pattern (its E). */
function withOffset(): Song {
  const s = demo();
  s.arrange.clips.push({
    laneId: 'L1',
    blockId: s.blocks[0]!.id,
    startBar: 5,
    lengthBars: 1,
    offsetSteps: 16,
  });
  return s;
}
/** Every track's notes as [pitch, start, length] in beats, by track name. */
const byName = (a: Arrangement) =>
  Object.fromEntries(
    a.parts
      .filter((p) => p.notes.length)
      .map((p) => [p.name, p.notes.map((n) => [n.pitch, +n.start.toFixed(3), +n.length.toFixed(3)]).sort()]),
  );
const expected = (s: Song) =>
  Object.fromEntries(
    exportSong(s, 0)
      .tracks.filter((t) => t.notes.length)
      .map((t) => [t.t.name, t.notes.map((n) => [n.pitch, n.tick / 960, n.dur / 960]).sort()]),
  );

describe('EXPORT: FL Studio and Ableton Live', () => {
  it('the FL Studio project reads back with the same notes, tempo and playlist', () => {
    const s = withOffset();
    const bytes = writeFlp(s, 0);
    // FL Studio reads its version as ASCII, as in John's own projects ("21.1.1.3750\0")
    expect(new TextDecoder('latin1').decode(bytes)).toContain('20.8.4.2576\0');
    const a = readFlp(bytes, 'F');
    expect(a.bpm).toBe(100);
    expect(byName(a)).toEqual(expected(s));
    expect(a.report[0]).toContain('3 playlist clips'); // 2 passes of the 3-bar clip + the offset clip
  });
  it('every FL Studio channel is FLEX with a preset that exists in its General Midi Library', () => {
    const x = exportSong(demo(), 0);
    const preset = (id: string) => flexPresetFor(x.tracks.find((t) => t.t.id === id)!).preset;
    expect(preset('t1')).toBe('Drum Analog Kit'); // every drum (John 2026-12-12)
    expect(preset('t7')).toBe('Electric Finger Bass'); // Bass Guitar, GM 34
    expect(preset('t9')).toBe('Acoustic Piano');
    expect(preset('t6')).toBe('Sine Wave'); // HALO SUBS
    const text = new TextDecoder('latin1').decode(writeFlp(demo(), 0));
    for (const n of ['Drum Analog Kit', 'Electric Finger Bass', 'Strings 1', 'General Midi Library'])
      expect(text).toContain(`${n}\0`);
    expect(text.split('F\0L\0E\0X\0\0\0').length - 1).toBe(x.tracks.length); // the plugin name, UTF-16
  });
  it('FL Studio reads its FLEX presets back as the same sounds', () => {
    const s = demo();
    for (const id of ['t6', 't7'])
      s.blocks[0]!.parts.push({
        trackId: id,
        steps: [],
        notes: [{ pitch: 36, start: 0, length: 1, vel: 100 }],
      });
    const a = readFlp(writeFlp(s, 0), 'F');
    const part = (id: string) => a.parts.find((p) => p.name === s.tracks.find((t) => t.id === id)!.name)!;
    expect(part('t1').drums).toBe(true); // Drum Analog Kit
    expect(part('t7').program).toBe(33); // Electric Finger Bass = Bass Guitar
    expect(part('t9').program).toBe(0); // Acoustic Piano
    expect(part('t6').instrument).toEqual({ type: 'vrfx', id: 'halo-subs' }); // Sine Wave
    expect(a.report.some((l) => l.includes('(FLEX: Electric Finger Bass)'))).toBe(true);
  });
  it('the Ableton Live set reads back with the same notes, tempo and locator', () => {
    const s = withOffset();
    s.tracks.find((t) => t.id === 't9')!.mute = true;
    const bytes = writeAbleton(s, 0);
    const a = readAbleton(bytes, 'A');
    expect(a.bpm).toBe(100);
    expect(a.markers).toEqual([{ beat: 4, name: 'Verse' }]);
    expect(byName(a)).toEqual(expected(s));
    expect(a.parts.find((p) => p.name === s.tracks.find((t) => t.id === 't9')!.name)!.muted).toBe(true);
    // Live refuses a set whose shared ids repeat or reach NextPointeeId
    const xml = strFromU8(gunzipSync(bytes));
    const ids = [
      ...xml.matchAll(/<(?:\w*ModulationTarget|AutomationTarget|Pointee|ControllerTargets\.\d+) Id="(\d+)"/g),
    ].map((m) => +m[1]!);
    expect(new Set(ids).size).toBe(ids.length);
    expect(Math.max(...ids)).toBeLessThan(+xml.match(/<NextPointeeId Value="(\d+)"/)![1]!);
    expect(xml).not.toMatch(/__[A-Z]+__|Id="@"/);
    expect(xml).toContain('<Manual Value="201" />'); // 4/4
  });
});
