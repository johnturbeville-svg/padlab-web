import { describe, expect, it } from 'vitest';
import { gzipSync, strToU8, zipSync } from 'fflate';
import {
  arrangementToSong,
  importInto,
  newSong,
  parseXml,
  pieceFromName,
  readAbleton,
  readAny,
  readDawProject,
  readFlp,
  readReaper,
  readWrk,
  ImportError,
  type Arrangement,
} from '../src';

const u16 = (v: number) => [v & 255, (v >> 8) & 255];
const u32 = (v: number) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255];
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const arr = (parts: Arrangement['parts'], extra: Partial<Arrangement> = {}): Arrangement => ({
  title: 'Groove',
  bpm: 100,
  num: 4,
  den: 4,
  parts,
  markers: [],
  report: [],
  ...extra,
});
const part = (name: string, notes: [number, number][], extra = {}) => ({
  name,
  channel: 1,
  program: 0,
  drums: false,
  muted: false,
  source: '',
  notes: notes.map(([pitch, start]) => ({ pitch, start, length: 0.5, vel: 100 })),
  ...extra,
});

describe('XML reader', () => {
  it('reads elements, attributes and entities, ignores comments and text', () => {
    const x = parseXml('<?xml version="1.0"?><!-- c --><A n="a &amp; b"><B v=\'1\'/>text<C><D/></C></A>');
    expect(x.tag).toBe('A');
    expect(x.attrs.n).toBe('a & b');
    expect(x.kids.map((k) => k.tag)).toEqual(['B', 'C']);
    expect(x.kids[1]!.kids[0]!.tag).toBe('D');
  });
});

describe('Cakewalk .WRK', () => {
  it('reads tracks, tempo, ticks per beat and notes (with the track transpose)', () => {
    const chunk = (id: number, data: number[]) => [id, ...u32(data.length), ...data];
    const bytes = new Uint8Array([
      ...ascii('CAKEWALK'),
      0x1a,
      0, // minor
      3, // major
      ...chunk(1, [...u16(0), 4, ...ascii('Bass'), 0, 1, 2, 0, 0, 0]), // channel 2, transpose +2
      ...chunk(4, [...u16(1), ...u32(0), ...u32(0), ...u16(12000)]),
      ...chunk(10, [...u16(120)]),
      ...chunk(2, [
        ...u16(0),
        ...u16(2),
        ...u16(0),
        0,
        0x91,
        40,
        100,
        ...u16(60),
        ...u16(240),
        0,
        0x91,
        43,
        90,
        ...u16(120),
      ]),
      255,
    ]);
    const a = readWrk(bytes, 'Old Song');
    expect(a.bpm).toBe(120);
    expect(a.parts).toHaveLength(1);
    expect(a.parts[0]!.name).toBe('Bass');
    expect(a.parts[0]!.channel).toBe(2);
    expect(a.parts[0]!.notes).toEqual([
      { pitch: 42, start: 0, length: 0.5, vel: 100 },
      { pitch: 45, start: 2, length: 1, vel: 90 },
    ]);
    expect(a.report[0]).toMatch(/^Cakewalk 3\.0 song, 120 BPM/);
  });
  it('refuses other files', () => {
    expect(() => readWrk(new Uint8Array(ascii('hello there friend')), 'x')).toThrow(ImportError);
  });
});

describe('FL Studio .flp', () => {
  const flp = (chanName: string, key: number) => {
    const note = (pos: number) => [
      ...u32(pos),
      ...u16(0),
      ...u16(0),
      ...u32(48),
      ...u16(key),
      ...[0, 0, 0, 0, 0, 0, 0], // bytes 14–20: fine pitch, release, pan…
      100, // byte 21: velocity
      0,
      0,
    ]; // 24 bytes per note
    const blob = (id: number, data: number[]) => [id, data.length, ...data];
    const data = [
      ...blob(199, ascii('20.8.4\0')),
      156,
      ...u32(128000), // 128 BPM
      64,
      ...u16(0), // channel 0
      ...blob(192, ascii(`${chanName}\0`)),
      65,
      ...u16(1), // pattern 1
      ...blob(224, [...note(0), ...note(96), ...note(192), ...note(288)]),
    ];
    return new Uint8Array([
      ...ascii('FLhd'),
      ...u32(6),
      ...u16(0),
      ...u16(1),
      ...u16(96),
      ...ascii('FLdt'),
      ...u32(data.length),
      ...data,
    ]);
  };
  it('reads tempo, channel names and pattern notes; a channel with no playlist plays once', () => {
    const a = readFlp(flp('Grand Piano', 60), 'Beat');
    expect(a.bpm).toBe(128);
    expect(a.parts).toHaveLength(1);
    expect(a.parts[0]!.program).toBe(0); // piano stand-in
    expect(a.parts[0]!.notes.map((n) => n.start)).toEqual([0, 1, 2, 3]);
    expect(a.report.join(' ')).toMatch(/no playlist/);
  });
  it('a one-sound channel called "Kick" plays the kick, whatever key FL kept it on', () => {
    const { song } = arrangementToSong(readFlp(flp('Kick', 60), 'Beat'));
    const kick = song.tracks.find((t) => t.kitPiece === 36)!;
    const steps = song.blocks[0]!.parts.find((p) => p.trackId === kick.id)!.steps;
    expect(steps.map((s) => s.i)).toEqual([0, 4, 8, 12]);
    expect(song.tracks.some((t) => t.kitPiece === 60)).toBe(false);
  });
  const file = (data: number[], channels = 1) =>
    new Uint8Array([
      ...ascii('FLhd'),
      ...u32(6),
      ...u16(0),
      ...u16(channels),
      ...u16(96),
      ...ascii('FLdt'),
      ...u32(data.length),
      ...data,
    ]);
  const blob = (id: number, data: number[]) => {
    const len: number[] = [];
    for (let n = data.length; ; n >>= 7) {
      len.push((n & 0x7f) | (n > 0x7f ? 0x80 : 0));
      if (n <= 0x7f) break;
    }
    return [id, ...len, ...data];
  };
  it('FL Studio 3 (2003): step-sequencer dots with their own key, 20-byte notes, playlist cells', () => {
    const note20 = (pos: number, key: number) => [
      ...u32(pos),
      ...u16(0x4000),
      ...u16(1),
      ...u32(24),
      key,
      120,
      0,
      0,
      64,
      100,
      128,
      128,
    ];
    const data = [
      ...blob(199, ascii('3.5.6\0')),
      66,
      ...u16(140), // 140 BPM
      17,
      16, // Pattern length 16 steps (not a time signature in FL 3)
      18,
      4,
      64,
      ...u16(0),
      ...blob(192, ascii('Kick\0')),
      65,
      ...u16(1),
      91,
      ...u16(0x100), // step 0
      77,
      ...u16((48 << 8) | 8), // step 8 plays key 48
      91,
      ...u16(0x108),
      64,
      ...u16(1),
      ...blob(192, ascii('Bass\0')),
      65,
      ...u16(1),
      ...blob(224, [...note20(0, 36), ...note20(48, 43)]),
      65,
      ...u16(9), // an automation Pattern, placed but with no notes
      129,
      ...u32((9 << 16) | 0),
      129,
      ...u32((1 << 16) | 0), // Pattern 1 in cells 0 and 2
      129,
      ...u32((1 << 16) | 2),
    ];
    const a = readFlp(file(data, 2), 'Old');
    expect([a.bpm, a.num, a.den]).toEqual([140, 4, 4]);
    const kick = a.parts.find((p) => p.name === 'Kick')!;
    expect(kick.notes.map((n) => [n.pitch, n.start])).toEqual([
      [60, 0],
      [48, 2],
      [60, 8],
      [48, 10],
    ]);
    expect(a.parts.find((p) => p.name === 'Bass')!.notes.map((n) => [n.pitch, n.start, n.length])).toEqual([
      [36, 0, 0.25],
      [43, 0.5, 0.25],
      [36, 8, 0.25],
      [43, 8.5, 0.25],
    ]);
  });
  it('FL Studio 24–25 playlist records are 80 bytes', () => {
    const note = (pos: number) => [
      ...u32(pos),
      ...u16(0x4000),
      ...u16(0),
      ...u32(24),
      ...u16(60),
      ...u16(0),
      120,
      0,
      64,
      0,
      64,
      100,
      128,
      128,
    ];
    const item = (pos: number, pattern: number) => [
      ...u32(pos),
      ...u16(20480),
      ...u16(20480 + pattern),
      ...u32(384),
      ...u16(499),
      ...u16(0),
      0,
      0,
      ...u16(0),
      0,
      0,
      0,
      0,
      ...u32(0xffffffff),
      ...u32(0xffffffff),
      ...new Array(48).fill(0),
    ];
    const data = [
      ...blob(199, ascii('25.1.6.4997\0')),
      156,
      ...u32(120000),
      64,
      ...u16(0),
      ...blob(192, ascii('Lead\0')),
      65,
      ...u16(1),
      ...blob(224, note(0)),
      65,
      ...u16(2),
      ...blob(224, note(96)),
      ...blob(233, [...item(0, 1), ...item(384, 2), ...item(768, 1)]),
    ];
    const a = readFlp(file(data), 'New');
    expect(a.parts[0]!.notes.map((n) => n.start)).toEqual([0, 5, 8]);
  });
  it('remembers a stand-in the person chose', () => {
    const a = readFlp(flp('Grand Piano', 60), 'Beat', (src) =>
      src === 'flp:Grand Piano' ? 'sampler|upright-piano' : undefined,
    );
    expect(a.parts[0]!.instrument).toEqual({ type: 'sampler', id: 'upright-piano' });
    expect(a.report.join(' ')).toMatch(/your earlier choice/);
  });
});

describe('DAWproject, Ableton and REAPER', () => {
  it('DAWproject: instrument tracks, looped clips and markers', () => {
    const xml = `<?xml version="1.0"?><Project version="1.0"><Application name="Bitwig Studio" version="5.1"/>
      <Transport><Tempo value="90"/><TimeSignature numerator="4" denominator="4"/></Transport>
      <Structure><Track contentType="notes" name="Keys" id="t1"><Channel><Devices>
        <Vst3Plugin deviceRole="instrument" deviceName="Keyscape"/></Devices></Channel></Track>
        <Track contentType="audio" name="Vox" id="t2"/></Structure>
      <Arrangement><Lanes timeUnit="beats"><Lanes track="t1"><Clips>
        <Clip time="4" duration="8" playStart="0" loopStart="0" loopEnd="4"><Notes>
          <Note time="0" duration="1" key="60" vel="0.8"/><Note time="2" duration="1" key="64" vel="0.5"/></Notes></Clip>
      </Clips></Lanes></Lanes><Markers><Marker time="4" name="Verse"/></Markers></Arrangement></Project>`;
    const a = readDawProject(zipSync({ 'project.xml': strToU8(xml) }), 'Song');
    expect(a.bpm).toBe(90);
    expect(a.parts).toHaveLength(1);
    expect(a.parts[0]!.program).toBe(0); // "Keys" → piano
    expect(a.parts[0]!.notes.map((n) => [n.pitch, n.start])).toEqual([
      [60, 4],
      [64, 6],
      [60, 8],
      [64, 10],
    ]);
    expect(a.markers).toEqual([{ beat: 4, name: 'Verse' }]);
  });
  it('Ableton: arrangement MIDI clips (looped), tempo, locators; a Drum Rack is drums', () => {
    const notes = (key: number, times: number[]) =>
      `<KeyTrack><Notes>${times.map((t) => `<MidiNoteEvent Time="${t}" Duration="0.25" Velocity="110" IsEnabled="true"/>`).join('')}</Notes><MidiKey Value="${key}"/></KeyTrack>`;
    const xml = `<?xml version="1.0"?><Ableton MajorVersion="5"><LiveSet>
      <Tracks>
        <MidiTrack><Name><EffectiveName Value="Beat"/><UserName Value=""/></Name><DeviceChain>
          <Mixer><Speaker><Manual Value="true"/></Speaker></Mixer>
          <DeviceChain><Devices><DrumGroupDevice/></Devices></DeviceChain>
          <MainSequencer><ClipTimeable><ArrangerAutomation><Events>
            <MidiClip Time="0"><CurrentStart Value="0"/><CurrentEnd Value="8"/>
              <Loop><LoopStart Value="0"/><LoopEnd Value="4"/><StartRelative Value="0"/><LoopOn Value="true"/></Loop>
              <Notes><KeyTracks>${notes(36, [0, 2])}${notes(38, [1, 3])}</KeyTracks></Notes></MidiClip>
          </Events></ArrangerAutomation></ClipTimeable></MainSequencer></DeviceChain></MidiTrack>
        <AudioTrack><AudioClip/></AudioTrack>
      </Tracks>
      <MasterTrack><DeviceChain><Mixer><Tempo><Manual Value="124"/></Tempo></Mixer></DeviceChain></MasterTrack>
      <Locators><Locators><Locator><Time Value="0"/><Name Value="Intro"/></Locator></Locators></Locators>
    </LiveSet></Ableton>`;
    const a = readAbleton(gzipSync(strToU8(xml)), 'Live');
    expect(a.bpm).toBe(124);
    expect(a.parts[0]!.drums).toBe(true);
    expect(a.parts[0]!.notes.filter((n) => n.pitch === 36).map((n) => n.start)).toEqual([0, 2, 4, 6]);
    expect(a.markers).toEqual([{ beat: 0, name: 'Intro' }]);
    expect(a.report.join(' ')).toMatch(/1 audio clips were left out/);
  });
  it('REAPER: MIDI items in seconds, tempo, markers and the instrument name', () => {
    const rpp = `<REAPER_PROJECT 0.1 "7.0" 1700000000
  TEMPO 120 4 4
  MARKER 1 2 "Chorus" 0
  <TRACK {A}
    NAME "Lead"
    MUTESOLO 0 0 0
    <FXCHAIN
      <VST "VSTi: Serum (Xfer Records)" Serum.dll 0 "" 0
      >
    >
    <ITEM
      POSITION 2
      LENGTH 2
      SOFFS 0
      <SOURCE MIDI
        HASDATA 1 960 QN
        E 0 90 48 64
        E 480 80 48 00
        E 480 90 4c 50
        E 960 80 4c 00
        E 0 b0 7b 00
      >
    >
  >
>`;
    const a = readReaper(strToU8(rpp), 'Mix');
    expect(a.bpm).toBe(120);
    expect(a.markers).toEqual([{ beat: 4, name: 'Chorus' }]);
    expect(a.parts[0]!.program).toBe(81); // "lead" → a synth lead stand-in
    expect(a.parts[0]!.notes).toEqual([
      { pitch: 72, start: 4, length: 0.5, vel: 100 },
      { pitch: 76, start: 5, length: 1, vel: 80 },
    ]);
    expect(a.report.join(' ')).toMatch(/Lead \(Serum\)/);
  });
  it('readAny goes by the extension and says plainly what it cannot open', () => {
    expect(() => readAny('song.xyz', new Uint8Array(4))).toThrow(/can't open \.xyz/);
  });
});

describe('building Patterns', () => {
  it('cuts at markers, shares identical sections, adds the Markers to SONG', () => {
    const riff = (from: number) => [0, 1, 2, 3].map((b) => [60, from + b] as [number, number]);
    const a = arr([part('Piano', [...riff(0), ...riff(16), ...riff(32)])], {
      markers: [
        { beat: 0, name: 'Verse' },
        { beat: 16, name: 'Verse' },
        { beat: 32, name: 'Chorus' },
      ],
    });
    const { song } = arrangementToSong(a);
    // 3 sections of 4 bars at 4/4, the first two identical → 2 Patterns
    expect(song.blocks).toHaveLength(2);
    expect(song.arrange.clips.map((c) => [c.startBar, c.lengthBars])).toEqual([
      [0, 4],
      [4, 4],
      [8, 1],
    ]);
    expect(song.arrange.sections.map((s) => [s.name, s.startBar])).toEqual([
      ['Verse', 0],
      ['Verse', 4],
      ['Chorus', 8],
    ]);
  });
  it('without markers, Patterns are 8 bars', () => {
    const { song } = arrangementToSong(
      arr([
        part(
          'Bass',
          [
            [36, 0],
            [36, 40],
          ],
          { program: 33 },
        ),
      ]),
    );
    expect(song.arrange.clips.map((c) => [c.startBar, c.lengthBars])).toEqual([
      [0, 8],
      [8, 3],
    ]);
    expect(song.tracks.find((t) => t.name === 'Bass')!.instrument).toEqual({
      type: 'gm',
      id: 'gm',
      program: 34,
    });
  });
  it('IMPORT MIDI into this song: reuses an unused track of the same GM group, goes after the last clip', () => {
    const song = newSong();
    song.arrange.clips.push({ laneId: 'L1', blockId: 'b1', startBar: 0, lengthBars: 2, offsetSteps: 0 });
    const before = song.tracks.length;
    const report = importInto(
      song,
      arr([
        part('Grand', [[60, 0]], { program: 1 }), // Bright Acoustic: same group as the starter's piano
        part(
          'Drums',
          [
            [36, 0],
            [42, 0.5],
            [41, 1],
          ],
          { drums: true, gmDrums: true, channel: 10 },
        ),
      ]),
    );
    expect(song.tracks).toHaveLength(before + 1); // only a Low Floor Tom track was added
    expect(song.tracks.some((t) => t.name === 'Low Floor Tom')).toBe(true);
    const clip = song.arrange.clips.at(-1)!;
    expect(clip.startBar).toBe(2);
    const b = song.blocks.find((x) => x.id === clip.blockId)!;
    const piano = song.tracks.find((t) => t.name === 'Acoustic Grand Piano')!;
    expect(b.parts.find((p) => p.trackId === piano.id)!.notes[0]!.pitch).toBe(60);
    expect(report.join(' ')).toMatch(/Grand → Acoustic Grand Piano/);
    expect(report.join(' ')).toMatch(/song stays at 120 BPM/);
  });
  it('drum rolls inside one step become ratchets; doubled hits merge and are reported', () => {
    // 32nd hats over beat 1 (8 hits), a 16th-triplet roll on beat 2's first step, and a doubled kick
    const hats = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [42, k / 8] as [number, number]);
    const roll = [0, 1, 2].map((k) => [38, 1 + k / 12] as [number, number]);
    const { song, report } = arrangementToSong(
      arr([
        part('Drums', [...hats, ...roll, [36, 0], [36, 0], [36, 2.02]], {
          drums: true,
          gmDrums: true,
          channel: 10,
        }),
      ]),
    );
    const b = song.blocks[0]!;
    const steps = (piece: number) =>
      b.parts
        .find((p) => p.trackId === song.tracks.find((t) => t.kitPiece === piece)!.id)!
        .steps.map((s) => [s.i, s.ratchet]);
    expect(steps(42)).toEqual([
      [0, 2],
      [1, 2],
      [2, 2],
      [3, 2],
    ]);
    expect(steps(38)).toEqual([[4, 3]]);
    expect(steps(36)).toEqual([
      [0, 1],
      [8, 1], // a hit just late of the grid still snaps to its own step
    ]);
    expect(report).toContain('5 drum rolls inside one step kept as ratchets.');
    expect(report).toContain('1 doubled drum hit (same sound, same step) merged.');
  });
  it('a drum track muted in its own program keeps its beat on its own muted rows', () => {
    const playing = part(
      'Beat',
      [
        [36, 0],
        [36, 2],
      ],
      { drums: true, gmDrums: true, channel: 10 },
    );
    const alt = part(
      'Alt',
      [
        [36, 1],
        [38, 1],
      ],
      { drums: true, gmDrums: true, channel: 10 },
    );
    alt.muted = true;
    const { song, report } = arrangementToSong(arr([playing, alt]));
    const b = song.blocks[0]!;
    const hits = (name: string) => {
      const t = song.tracks.find((x) => x.name === name)!;
      return [t.mute, b.parts.find((p) => p.trackId === t.id)!.steps.map((st) => st.i)];
    };
    expect(hits('Bass Drum')).toEqual([false, [0, 8]]);
    expect(hits('Bass Drum · Alt')).toEqual([true, [4]]);
    expect(hits('Snare · Alt')).toEqual([true, [4]]);
    expect(report).toContain('Muted drum tracks kept on their own muted rows: Alt.');
  });
  it('names a drum channel’s piece', () => {
    expect([
      pieceFromName('Kick 1'),
      pieceFromName('Open HH'),
      pieceFromName('Clap'),
      pieceFromName('Pad'),
    ]).toEqual([36, 46, 39, undefined]);
  });
});
