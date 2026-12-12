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
  GM_FLEX,
  exportSong,
  flexPresetFor,
  writeAbleton,
  writeDawProject,
  writeFlp,
  writeMidi,
  writeReaper,
} from './projectExport';

/** The starter song with a kick on beats 1 and 3, a piano C–E, and the 2-bar Pattern placed for 3 bars from bar 2. */
// prettier-ignore
const GM_LIBRARY =
  '5th Saw Wave|12-String Guitar|808 Tom|Accordion 1|Accordion 2|Acoustic Bass 1|Acoustic Bass 2|Acoustic Bass 3|Acoustic Piano|Agogo|Alto Sax|Applause|Atmosphere|Bagpipe 2|Bagpipe|Bandoneon|Banjo|Baritone Sax|Bass _ Lead|Bassoon|Bird 1|Bird 2|Bottle Blow|Bowed Glass|Brass Section 1|Brass Section 2|Breath NoisE|Brightness 2|Brightness|Burst Noise|Car-Crash|Car-Engine|Carillon|Car-Pass|Car-Stop|Castanets|Celeste 2|Celeste|Cello|Charang|Chiffer Lead|Choir Aahs 2|Choir Aahs|Church Bell|Church Org.1|Church Org.2|Clarinet 1|Clarinet 2|Clavi 2|Clavi|Contrabass|Coupled Hps.|Cowbell|Crystal 2|Crystal|Detuned EP 1|Detuned EP 2|Detuned Or.1|Detuned Or.2|Distortion Guitar|Distortion Wah|Doctor Solo|Door|DoorCreaking|Drum Analog Kit|Drum Brush Kit|Drum Electronic Kit|Drum Jazz Kit|Drum Orchestra Kit|Drum Power Kit|Drum Room Kit|Drum Standard Kit|Dulcimer|Echo Drop|Electric 60s Guitar|Electric Chorus Guitar|Electric Doubled Guitar|Electric Finger Bass|Electric Funk Guitar|Electric Grand Piano|Electric Guitar Clean|Electric Muted Guitar|Electric Piano 1|Electric Piano 2|Electric Piano 3|Electric Pick Bass 2|Electric Pick Bass|Electric Picked Bass|English Horn|Explosion|Fantasia 2|Fantasia|Feedback Guitar|Fiddle|Flute|Footsteps|French Horns|Fretless Bass|Glockenspeil 2|Glockenspeil|Goblin|Guitar Cut Noise|Guitar Fret Noise|Guitar Harmonics|Gunshot|Halo Pad|Harmo Pad|Harmonica|Harp|Harpsichord|Hawaiian Guitar|Heart Beat|Helicopter|Honky Tonk Piano|Ice Rain|Jazz Guitar|Jetplane|Kalimba|Koto|Marimba|Metal Pad|Music Box 2|Music Box|Muted Trumpet 2|Muted Trumpet|Nylon Guitar|Oboe|Ocarina|Orch Horns|Orchestra Hit 1|Orchestra Hit 2|Orchestra Hit 3|Orchestra|Organ 1|Organ 2|Organ 3|Organ 4|Organ 5|Overdriven Guitar|Pan Flute|Piano Bright|Piano Dark|Piano Wide|Piccolo|Pizzcato Strings|Polysynth|Rain|Recorder|Reed Organ|Rev Cymbal|Royal|Rubber Bass|Saw Wave|Saw|Sax 1|Sax 2|Sax 3|Sci-Fi|Seashore|Sforzsando|SFX Kit|Shakuhachi|Shamisen|Shenai|Sine Wave|Siren|Sitar|Slap Bass 1|Slap Bass 2|Solo Vox|Soprano Sax|Soundtrack|Space Voice|Square Wave|Square|Star Theme|Starship|Steel Drums|Steel Guitar|Strings 1|Strings 2|Sweep Pad|Syn Calliope|Syn Mallet|Synth Bass 1|Synth Bass 2|Synth Bass 3|Synth Bass 4|Synth Brass 1|Synth Brass 2|Synth Drum|Synth Strings 1|Synth Strings 2|Synth Voice|SynthBass 101|Taiko|Telephone 2|Telephone|Tenor Sax|Thunder|Timpani|Tinke Bell|Tom|Train|Tremolo Strings|Trombone|Trumpet|Tuba|Tubular Bells|Tutti|Vibraphone|Viola|Violin|Voice Oohs|Warm Pad|Whistle|Wide Marimba|Wind 2|Wind|Woodblock|Xylophone|Xylophone 2';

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
    // the pack's preset list, from FL Studio's "General Midi Library.preset" (FLEX Packs folder)
    const library = new Set(GM_LIBRARY.split('|'));
    expect(GM_FLEX).toHaveLength(128);
    expect(GM_FLEX.filter((n) => !library.has(n))).toEqual([]);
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
