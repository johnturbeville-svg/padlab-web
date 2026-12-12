import { describe, expect, it } from 'vitest';
import {
  MemoryDrive,
  STYLES,
  STYLE_TEMPLATES,
  MOOD_TEMPLATES,
  MODE_1989,
  allHearts,
  changeSongKey,
  demoSong,
  keepBothName,
  midiToSong,
  newSong,
  parseMidi,
  positionStamp,
  readPadlab,
  safeFileName,
  saveToCloud,
  searchCatalog,
  songFromTemplate,
  tapTempo,
  toggleHeartIn,
  transposeChordText,
  uniqueName,
  uploadExport,
  writePadlab,
  type CatalogItem,
} from '../src';

const bytes = (s: string) => new TextEncoder().encode(s);

describe('VAULT (W11)', () => {
  it('makes safe file names', () => {
    expect(safeFileName('My: Song/Mix?')).toBe('My Song Mix');
    expect(safeFileName('   ')).toBe('Untitled Song');
    expect(safeFileName('trailing dots...')).toBe('trailing dots');
  });
  it('names the second copy with device and time', () => {
    expect(keepBothName('Song.padlab', 'Latitude', new Date(2026, 11, 8, 17, 5))).toBe(
      'Song (Latitude 2026-12-08 17.05).padlab',
    );
    expect(uniqueName('Mix.wav', ['mix.wav', 'Mix (2).wav'])).toBe('Mix (3).wav');
  });
  it('updates in place when nobody else changed the file', async () => {
    const d = new MemoryDrive('google');
    const a = await saveToCloud(d, null, 'Song.padlab', bytes('v1'), 'Desktop');
    expect(a.keptBoth).toBe(false);
    const b = await saveToCloud(d, a.link, 'Song.padlab', bytes('v2'), 'Desktop');
    expect(b.keptBoth).toBe(false);
    expect(b.file.id).toBe(a.file.id);
    expect(await d.list('Projects')).toHaveLength(1);
    expect(new TextDecoder().decode(await d.download(a.file.id))).toBe('v2');
  });
  it('never overwrites: two devices editing the same song give two versions', async () => {
    const d = new MemoryDrive('google');
    const first = await saveToCloud(d, null, 'Song.padlab', bytes('base'), 'Desktop');
    const desktop = first.link,
      tablet = { ...first.link };
    await saveToCloud(d, desktop, 'Song.padlab', bytes('desktop edit'), 'Desktop');
    const t = await saveToCloud(
      d,
      tablet,
      'Song.padlab',
      bytes('tablet edit'),
      'Tab S8',
      new Date(2026, 11, 8, 9, 30),
    );
    expect(t.keptBoth).toBe(true);
    const files = await d.list('Projects');
    expect(files.map((f) => f.name).sort()).toEqual(['Song (Tab S8 2026-12-08 09.30).padlab', 'Song.padlab']);
    const texts = await Promise.all(files.map(async (f) => new TextDecoder().decode(await d.download(f.id))));
    expect(texts.sort()).toEqual(['desktop edit', 'tablet edit']);
  });
  it('keeps both when a new song has the same name as one already there', async () => {
    const d = new MemoryDrive();
    await saveToCloud(d, null, 'Song.padlab', bytes('one'), 'Desktop');
    const r = await saveToCloud(d, null, 'Song.padlab', bytes('two'), 'Desktop');
    expect(r.keptBoth).toBe(true);
    expect(await d.list('Projects')).toHaveLength(2);
  });
  it('saves again as new when the cloud copy was deleted', async () => {
    const d = new MemoryDrive();
    const a = await saveToCloud(d, null, 'Song.padlab', bytes('one'), 'Desktop');
    d.remove(a.file.id);
    const b = await saveToCloud(d, a.link, 'Song.padlab', bytes('two'), 'Desktop');
    expect(b.file.id).not.toBe(a.file.id);
    expect(b.keptBoth).toBe(false);
  });
  it('exports never replace an older export', async () => {
    const d = new MemoryDrive();
    await uploadExport(d, 'Mixes', 'Song.wav', bytes('a'), 'audio/wav');
    const f = await uploadExport(d, 'Mixes', 'Song.wav', bytes('b'), 'audio/wav');
    expect(f.name).toBe('Song (2).wav');
  });
  it('keeps the device and template in the file', () => {
    const s = newSong();
    s.meta.device = 'Latitude 7220';
    s.meta.template = 'style:Pop';
    const back = readPadlab(writePadlab(s)).song;
    expect(back.meta.device).toBe('Latitude 7220');
    expect(back.meta.template).toBe('style:Pop');
  });
});

describe('NOTEBOOK (W12)', () => {
  it('changing the key lock only leaves notes alone and moves Force to Key', () => {
    const s = demoSong();
    const before = JSON.stringify(s.blocks);
    expect(changeSongKey(s, { root: 0, scale: 'major' }, false)).toBe(0);
    expect(JSON.stringify(s.blocks)).toBe(before);
    expect(s.forceToKey.root).toBe(0);
  });
  it('also moving notes transposes pitched tracks, never drums, and maps the scale', () => {
    const s = newSong();
    s.notebook.key = { root: 9, scale: 'minor' };
    s.blocks[0]!.parts = [
      {
        trackId: 't10',
        steps: [],
        notes: [
          { pitch: 57, start: 0, length: 1, vel: 100 },
          { pitch: 60, start: 1, length: 1, vel: 100 },
        ],
      },
      {
        trackId: 't1',
        steps: [{ i: 0, vel: 100, chance: 100, ratchet: 1, nudgeMs: 0 }],
        notes: [{ pitch: 36, start: 0, length: 1, vel: 100 }],
      },
    ];
    s.blocks[0]!.chords = [{ name: 'Am', start: 0, length: 4 }];
    s.notebook.progressions = [{ name: 'Verse', chords: 'Am F C G' }];
    // A minor → C major is the relative key: same notes, nothing moves.
    expect(changeSongKey(structuredClone(s), { root: 0, scale: 'major' }, true)).toBe(0);
    // A minor → C minor: +3; A → C, C → D#.
    changeSongKey(s, { root: 0, scale: 'minor' }, true);
    expect(s.blocks[0]!.parts[0]!.notes.map((n) => n.pitch)).toEqual([60, 63]);
    expect(s.blocks[0]!.parts[1]!.notes[0]!.pitch).toBe(36);
    expect(s.blocks[0]!.chords![0]!.name).toBe('Cm');
    expect(s.notebook.progressions[0]!.chords).toBe('Cm G# D# A#');
    const t = newSong();
    t.notebook.progressions = [{ name: 'A', chords: 'Am7 G' }];
    changeSongKey(t, { root: 9, scale: 'major' }, true);
    // A minor → A major keeps degrees: i7 → I maj7, VII → vii°.
    expect(t.notebook.progressions[0]!.chords).toBe('Amaj7 G#dim');
    expect(transposeChordText('Am7-F | C/E', 2)).toBe('Bm7-G | D/F#');
  });
  it('taps tempo', () => {
    expect(tapTempo([0])).toBeNull();
    expect(tapTempo([0, 500, 1000, 1500])).toBe(120);
    expect(tapTempo([0, 500, 5000, 5600])).toBe(100);
  });
  it('stamps the song position', () => {
    const s = demoSong();
    expect(positionStamp(s, 8)).toBe('[Bar 9 · Late Night Groove · VERSE]');
    expect(positionStamp(newSong(), 0, 'Pattern 1')).toBe('[Bar 1 · Pattern 1]');
  });
});

describe('START templates (W13)', () => {
  it('has a template for every AutoMix style and six moods', () => {
    expect(STYLE_TEMPLATES.map((t) => t.name)).toEqual(STYLES.map((s) => s.name));
    expect(MOOD_TEMPLATES.map((t) => t.name)).toEqual([
      'Late Night',
      'Sunday Morning',
      'Stadium',
      'Rainy Drive',
      'Sunrise Run',
      'Campfire',
    ]);
  });
  it('each template opens with its tempo, kit and AutoMix style', () => {
    for (const t of [...STYLE_TEMPLATES, ...MOOD_TEMPLATES]) {
      const s = songFromTemplate(t);
      expect(s.transport.bpm).toBe(t.bpm);
      expect(s.finish.style).toBe(t.mixStyle);
      expect(s.notebook.mixStyle).toBe(t.mixStyle);
      const kick = s.tracks.find((x) => x.id === 't1')!;
      expect(kick.instrument.id).toBe(`kit${t.kit}:36`);
    }
  });
  it('1989 Mode: 16 GM tracks, no effects, Parts', () => {
    const s = songFromTemplate(MODE_1989);
    expect(s.tracks).toHaveLength(16);
    expect(s.tracks.every((t) => t.instrument.type === 'gm' || t.instrument.type === 'kit')).toBe(true);
    expect(s.console.fxBypassAll).toBe(true);
    expect(s.blocks[0]!.name).toBe('Part 1');
    expect(s.meta.template).toBe('1989');
  });
  it('the demo song has drums, bass, chords and a SONG layout', () => {
    const s = demoSong();
    expect(s.blocks[0]!.parts.length).toBeGreaterThanOrEqual(4);
    expect(s.arrange.clips).toHaveLength(3);
  });
});

/** A tiny MIDI file writer for the import tests. */
function smf(tracks: number[][], ppq = 480): Uint8Array {
  const out: number[] = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, tracks.length, ppq >> 8, ppq & 255];
  for (const t of tracks) {
    const data = [...t, 0, 0xff, 0x2f, 0];
    out.push(
      0x4d,
      0x54,
      0x72,
      0x6b,
      (data.length >> 24) & 255,
      (data.length >> 16) & 255,
      (data.length >> 8) & 255,
      data.length & 255,
      ...data,
    );
  }
  return new Uint8Array(out);
}
const vlq = (n: number) => {
  const b = [n & 0x7f];
  while ((n >>= 7)) b.unshift((n & 0x7f) | 0x80);
  return b;
};

describe('MIDI import (W13)', () => {
  const tempo = [0, 0xff, 0x51, 3, 0x07, 0xa1, 0x20]; // 500000 µs = 120 BPM
  const name = (s: string) => [0, 0xff, 0x03, s.length, ...[...s].map((c) => c.charCodeAt(0))];
  // Piano on channel 1: C4 for a beat at bar 1 and bar 5; drums: kick on 1, snare on 2, a cowbell.
  const piano = [
    ...name('Grand'),
    0,
    0xc0,
    0,
    0,
    0x90,
    60,
    100,
    ...vlq(480),
    0x80,
    60,
    0,
    ...vlq(480 * 15),
    0x90,
    64,
    90,
    ...vlq(480),
    0x80,
    64,
    0,
  ];
  const drums = [
    0,
    0x99,
    36,
    110,
    ...vlq(240),
    0x89,
    36,
    0,
    ...vlq(240),
    0x99,
    38,
    100,
    0,
    0x99,
    56,
    90,
    ...vlq(240),
    0x89,
    38,
    0,
    0,
    0x89,
    56,
    0,
  ];
  const file = smf([tempo, piano, drums]);

  it('a damaged time signature (0 beats per bar) keeps 4/4 instead of hanging', () => {
    const bad = smf([[...tempo, 0, 0xff, 0x58, 4, 0, 2, 24, 8], piano, drums]);
    const { song } = midiToSong(bad, 'Bad');
    expect(song.transport.timeSig).toEqual([4, 4]);
    expect(song.arrange.clips.map((c) => c.startBar)).toEqual([0]);
  });
  it('parses notes, tempo and programs', () => {
    const m = parseMidi(file);
    expect(m.bpm).toBe(120);
    expect(m.notes).toHaveLength(5);
    expect(m.notes.find((n) => n.pitch === 64)!.start).toBe(16);
    expect(m.names.get(0)).toBe('Grand');
  });
  it('becomes a song with kit tracks, a GM track and 8-bar Patterns in SONG', () => {
    const { song, report } = midiToSong(file, 'Imported');
    expect(song.transport.bpm).toBe(120);
    expect(song.tracks.map((t) => t.name)).toEqual([
      'Bass Drum',
      'Snare',
      'Closed Hat',
      'Open Hat',
      'Crash',
      'Cowbell', // family order: drums first
      'Grand',
    ]);
    expect(song.blocks).toHaveLength(1); // 5 bars fit one 8-bar section (Windows: markers, else 8 bars)
    expect(song.arrange.clips.map((c) => [c.startBar, c.lengthBars])).toEqual([[0, 5]]);
    const p1 = song.blocks[0]!;
    expect(p1.parts.find((p) => p.trackId === 't1')!.steps.map((s) => s.i)).toEqual([0]);
    expect(p1.parts.find((p) => p.trackId === 't2')!.steps.map((s) => s.i)).toEqual([4]);
    const grand = song.tracks.find((t) => t.name === 'Grand')!;
    expect(p1.parts.find((p) => p.trackId === grand.id)!.notes.at(-1)).toMatchObject({
      pitch: 64,
      start: 16,
    });
    expect(report.join(' ')).toMatch(/5 notes/);
  });
  it('refuses files that are not MIDI', () => {
    expect(() => parseMidi(bytes('hello world, not midi'))).toThrow(/not a MIDI/);
  });
});

describe('LIBRARY (W15)', () => {
  const item = (
    key: string,
    name: string,
    desc: string,
    tag = 'SYNTH',
    category: CatalogItem['category'] = 'generators',
  ): CatalogItem => ({
    key,
    name,
    desc,
    tag,
    category,
    format: 'x',
    runsOn: 'Win11 + Android',
  });
  const items = [
    item('gm:1', 'Acoustic Grand Piano', 'GM Piano'),
    item('vrfx:halo-subs', 'HALO SUBS', '808 sub bass with glide', 'VR.FX', 'vrfx'),
    item('gm:34', 'Electric Bass (finger)', 'GM Bass'),
    item('preset:compressor:Bass Even', 'Bass Even', 'Compressor preset', 'PRESET', 'effects'),
  ];
  it('typing "bass" finds HALO SUBS, GM basses and bass presets', () => {
    const r = searchCatalog(items, 'bass').map((i) => i.key);
    expect(r).toContain('vrfx:halo-subs');
    expect(r).toContain('gm:34');
    expect(r).toContain('preset:compressor:Bass Even');
    expect(r).not.toContain('gm:1');
    expect(searchCatalog(items, 'grand pia')[0]!.key).toBe('gm:1');
  });
  it('merges and toggles hearts', () => {
    expect(allHearts(['gm:1'], ['gm:1', 'kit:2'])).toEqual(['gm:1', 'kit:2']);
    expect(toggleHeartIn(['a'], 'b', true)).toEqual(['a', 'b']);
    expect(toggleHeartIn(['a', 'b'], 'a', false)).toEqual(['b']);
  });
});
