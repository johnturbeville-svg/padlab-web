/**
 * EXPORT: project files written next to the mix, no render (Windows MidiExport / DawExport): a Standard MIDI File,
 * a REAPER project and a DAWproject. All three come from one list of notes per track, the way the engine plays
 * them: pad steps at the track's note (ratchets split), PIANO GRID notes (ARP written out), Patterns repeated
 * where a SONG clip is longer than its Pattern. Swing and Human Feel stay off the grid (the DAW has its own).
 */
import { gunzipSync, gzipSync, strFromU8, strToU8, zipSync } from 'fflate';
import { arpOf, arpRender, barBeats, type Song, type Track } from '@padlab/model';
import { ALS_TEMPLATE } from './alsTemplate';
import { FLEX_SETTINGS, FLEX_STATE, FLEX_WRAPPER } from './flexTemplate';
import { seedFor, stepNoteFor } from './snapshot';

export const EXPORT_PPQ = 960;

export interface ExpNote {
  tick: number;
  dur: number;
  pitch: number;
  vel: number;
}
export interface ExpTrack {
  t: Track;
  drums: boolean;
  /** MIDI channel 0–15 (9 = drums). */
  channel: number;
  /** GM program 0–127 when the track plays a GM sound. */
  program?: number;
  notes: ExpNote[];
}
export interface ExpSong {
  tracks: ExpTrack[];
  endTick: number;
  markers: { tick: number; name: string; color: string }[];
}

/** The notes one track plays in one Pattern, from its start. */
function patternNotes(song: Song, bi: number, t: Track): ExpNote[] {
  const b = song.blocks[bi]!;
  const p = b.parts.find((x) => x.trackId === t.id);
  if (!p) return [];
  const stepTicks = Math.round(EXPORT_PPQ / (b.stepsPerBeat || 4));
  const lengthTicks = b.lengthSteps * stepTicks;
  const out: ExpNote[] = [];
  const pitch = stepNoteFor(t);
  for (const s of p.steps) {
    if (s.i < 0 || s.i >= b.lengthSteps) continue;
    const r = Math.max(1, Math.min(8, s.ratchet || 1));
    for (let k = 0; k < r; k++)
      out.push({
        tick: s.i * stepTicks + Math.round((k * stepTicks) / r),
        dur: Math.max(1, Math.round(stepTicks / r)),
        pitch,
        vel: s.vel,
      });
  }
  const arp = t.pitched ? arpOf(t) : undefined;
  const notes = arp?.on
    ? arpRender(
        p.notes.map((n, order) => ({
          start: Math.round(n.start * EXPORT_PPQ),
          length: Math.max(1, Math.round(n.length * EXPORT_PPQ)),
          pitch: n.pitch,
          vel: n.vel,
          order,
        })),
        arp,
        lengthTicks,
        seedFor(`${t.id}|${b.id}`),
      ).map((x) => ({ tick: x.tick, dur: x.length, pitch: x.pitch, vel: x.vel }))
    : p.notes.map((n) => ({
        tick: Math.round(n.start * EXPORT_PPQ),
        dur: Math.max(1, Math.round(n.length * EXPORT_PPQ)),
        pitch: n.pitch,
        vel: n.vel,
      }));
  for (const n of notes)
    if (n.tick >= 0 && n.tick < lengthTicks) out.push({ ...n, dur: Math.min(n.dur, lengthTicks - n.tick) });
  return out;
}

const patternTicks = (song: Song, bi: number) => {
  const b = song.blocks[bi]!;
  return b.lengthSteps * Math.round(EXPORT_PPQ / (b.stepsPerBeat || 4));
};

/** One Pattern placed on the song: SONG clip span in ticks, `offset` ticks into the Pattern at its start. */
export interface Placement {
  bi: number;
  start: number;
  end: number;
  offset: number;
  /** Index of its SONG lane among the Pattern lanes. */
  lane: number;
}

/** Where the SONG clips play their Patterns. */
function songPlacements(song: Song): Placement[] {
  const barTicks = Math.round(barBeats(song) * EXPORT_PPQ);
  const blockIndex = new Map(song.blocks.map((b, i) => [b.id, i]));
  const lanes = song.arrange.lanes.filter((l) => l.type === 'block');
  const laneOf = new Map(lanes.map((l, i) => [l.id, i]));
  const out: Placement[] = [];
  for (const c of song.arrange.clips) {
    const i = c.blockId === undefined ? undefined : blockIndex.get(c.blockId);
    const lane = laneOf.get(c.laneId);
    if (i === undefined || lane === undefined || patternTicks(song, i) <= 0) continue;
    const stepTicks = Math.round(EXPORT_PPQ / (song.blocks[i]!.stepsPerBeat || 4));
    out.push({
      bi: i,
      start: Math.round(c.startBar * barTicks),
      end: Math.round((c.startBar + c.lengthBars) * barTicks),
      offset: (c.offsetSteps ?? 0) * stepTicks,
      lane,
    });
  }
  return out;
}

/** Where Patterns play: the SONG clips, or Pattern `bi` once from bar 1 when nothing is placed in SONG. */
export function placements(song: Song, bi: number): Placement[] {
  const out = songPlacements(song);
  if (out.length || !song.blocks.length) return out;
  const i = Math.max(0, Math.min(song.blocks.length - 1, bi));
  return [{ bi: i, start: 0, end: patternTicks(song, i), offset: 0, lane: 0 }];
}

/** Every track's notes over the song (SONG clips), or over Pattern `bi` when nothing is placed in SONG. */
export function exportSong(song: Song, bi: number): ExpSong {
  const barTicks = Math.round(barBeats(song) * EXPORT_PPQ);
  const fromSong = songPlacements(song);
  const placed = fromSong.length ? fromSong : placements(song, bi);
  const endTick = Math.max(0, ...placed.map((p) => p.end));
  let nextChannel = 0;
  const tracks: ExpTrack[] = [];
  for (const t of song.tracks) {
    if (t.instrument.type === 'audio') continue;
    const drums = t.instrument.type === 'kit' || !!t.kitId;
    let channel = 9;
    if (!drums) {
      channel = Math.min(15, nextChannel++);
      if (channel === 9) channel = Math.min(15, nextChannel++);
    }
    const notes: ExpNote[] = [];
    for (const pl of placed) {
      const len = patternTicks(song, pl.bi);
      const pn = patternNotes(song, pl.bi, t);
      for (let base = pl.start - pl.offset; base < pl.end; base += len)
        for (const n of pn) {
          const at = base + n.tick;
          if (at >= pl.start && at < pl.end)
            notes.push({ ...n, tick: at, dur: Math.min(n.dur, pl.end - at) });
        }
    }
    notes.sort((a, z) => a.tick - z.tick || a.pitch - z.pitch);
    tracks.push({
      t,
      drums,
      channel,
      program:
        !drums && t.instrument.type === 'gm'
          ? Math.max(0, Math.min(127, (t.instrument.program ?? 1) - 1))
          : undefined,
      notes,
    });
  }
  const markers = fromSong.length
    ? song.arrange.sections.map((s) => ({
        tick: Math.round(s.startBar * barTicks),
        name: s.name,
        color: s.color,
      }))
    : [];
  return { tracks, endTick, markers };
}

// ---------------------------------------------------------------- MIDI

const vlq = (v: number) => {
  const out = [v & 0x7f];
  while ((v >>= 7) > 0) out.unshift((v & 0x7f) | 0x80);
  return out;
};
const text = (s: string) => [...new TextEncoder().encode(s)];
const be32 = (v: number) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];

/** At one tick: meta events, then note-offs, then everything else. */
const order = (d: number[]) => (d[0] === 0xff ? 0 : (d[0]! & 0xf0) === 0x80 ? 1 : 2);
function chunk(events: [number, number[]][]): number[] {
  events.sort((a, z) => a[0] - z[0] || order(a[1]) - order(z[1]));
  const body: number[] = [];
  let last = 0;
  for (const [tick, data] of events) {
    body.push(...vlq(tick - last), ...data);
    last = tick;
  }
  body.push(0, 0xff, 0x2f, 0);
  return [...text('MTrk'), ...be32(body.length), ...body];
}

/** Standard MIDI File, format 1, 960 PPQ: a tempo track (title, tempo, meter, markers), then one track per PADLAB track. */
export function writeMidi(song: Song, bi: number): Uint8Array {
  const x = exportSong(song, bi);
  const [num, den] = song.transport.timeSig;
  const meta: [number, number[]][] = [
    [0, [0xff, 0x03, ...vlq(text(song.meta.title).length), ...text(song.meta.title)]],
    [0, [0xff, 0x51, 3, ...be32(Math.round(60000000 / song.transport.bpm)).slice(1)]],
    [0, [0xff, 0x58, 4, num, Math.round(Math.log2(den)), 24, 8]],
    ...x.markers.map((m): [number, number[]] => [
      m.tick,
      [0xff, 0x06, ...vlq(text(m.name).length), ...text(m.name)],
    ]),
  ];
  const chunks = [chunk(meta)];
  for (const tr of x.tracks) {
    const ev: [number, number[]][] = [[0, [0xff, 0x03, ...vlq(text(tr.t.name).length), ...text(tr.t.name)]]];
    if (tr.program !== undefined) ev.push([0, [0xc0 | tr.channel, tr.program]]);
    for (const n of tr.notes) {
      const p = Math.max(0, Math.min(127, n.pitch)),
        v = Math.max(1, Math.min(127, n.vel));
      ev.push([n.tick, [0x90 | tr.channel, p, v]], [n.tick + n.dur, [0x80 | tr.channel, p, 0]]);
    }
    chunks.push(chunk(ev));
  }
  const head = [
    ...text('MThd'),
    ...be32(6),
    0,
    1,
    (chunks.length >> 8) & 255,
    chunks.length & 255,
    (EXPORT_PPQ >> 8) & 255,
    EXPORT_PPQ & 255,
  ];
  return new Uint8Array([...head, ...chunks.flat()]);
}

// ---------------------------------------------------------------- REAPER

const q = (s: string) => `"${s.replace(/"/g, "'")}"`;
const hex = (v: number) => v.toString(16).padStart(2, '0');

/** REAPER project: tempo, meter, markers, one track per PADLAB track with one MIDI item over the song. */
export function writeReaper(song: Song, bi: number): string {
  const x = exportSong(song, bi);
  const [num, den] = song.transport.timeSig;
  const sec = (tick: number) => ((tick / EXPORT_PPQ) * 60) / song.transport.bpm;
  const L = [`<REAPER_PROJECT 0.1 "6.0/PADLAB" 0`, `  TEMPO ${song.transport.bpm} ${num} ${den}`];
  x.markers.forEach((m, i) => L.push(`  MARKER ${i + 1} ${sec(m.tick).toFixed(6)} ${q(m.name)} 0`));
  for (const tr of x.tracks) {
    L.push('  <TRACK', `    NAME ${q(tr.t.name)}`);
    L.push(
      `    VOLPAN ${(10 ** ((tr.t.fader || 0) / 20)).toFixed(6)} ${Math.max(-1, Math.min(1, tr.t.pan || 0)).toFixed(3)} -1 -1 1`,
    );
    L.push(`    MUTESOLO ${tr.t.mute ? 1 : 0} ${tr.t.solo ? 2 : 0} 0`);
    if (tr.notes.length) {
      L.push(
        '    <ITEM',
        '      POSITION 0',
        `      LENGTH ${sec(x.endTick).toFixed(6)}`,
        `      NAME ${q(tr.t.name)}`,
      );
      L.push('      <SOURCE MIDI', `        HASDATA 1 ${EXPORT_PPQ} QN`);
      const ev: [number, number, number, number][] = []; // tick, status, d1, d2
      for (const n of tr.notes) {
        const p = Math.max(0, Math.min(127, n.pitch));
        ev.push(
          [n.tick, 0x90 | tr.channel, p, Math.max(1, Math.min(127, n.vel))],
          [n.tick + n.dur, 0x80 | tr.channel, p, 0],
        );
      }
      ev.sort((a, z) => a[0] - z[0] || (a[1] & 0xf0) - (z[1] & 0xf0)); // offs (0x80) before ons (0x90)
      let last = 0;
      for (const [tick, st, d1, d2] of ev) {
        L.push(`        E ${tick - last} ${hex(st)} ${hex(d1)} ${hex(d2)}`);
        last = tick;
      }
      L.push(`        E ${Math.max(0, x.endTick - last)} b0 7b 00`, '      >', '    >');
    }
    L.push('  >');
  }
  L.push('>');
  return L.join('\n') + '\n';
}

// ---------------------------------------------------------------- DAWproject

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const beats = (tick: number) => +(tick / EXPORT_PPQ).toFixed(6);

/** DAWproject (Bitwig, Studio One, Cubase): instrument tracks with one note clip each, tempo, meter, markers. */
export function writeDawProject(song: Song, bi: number): Uint8Array {
  const x = exportSong(song, bi);
  const [num, den] = song.transport.timeSig;
  let id = 0;
  const nid = () => `id${++id}`;
  const master = nid();
  const tracks: string[] = [];
  const lanes: string[] = [];
  for (const tr of x.tracks) {
    const tid = nid();
    const pan = (Math.max(-1, Math.min(1, tr.t.pan || 0)) + 1) / 2;
    tracks.push(
      `    <Track contentType="notes" loaded="true" id="${tid}" name="${esc(tr.t.name)}" color="${esc(tr.t.color)}">`,
      `      <Channel audioChannels="2" destination="${master}" role="regular" solo="${tr.t.solo}" id="${nid()}">`,
      `        <Mute value="${tr.t.mute}" id="${nid()}" name="Mute"/>`,
      `        <Pan max="1.0" min="0.0" unit="normalized" value="${pan.toFixed(4)}" id="${nid()}" name="Pan"/>`,
      `        <Volume max="2.0" min="0.0" unit="linear" value="${(10 ** ((tr.t.fader || 0) / 20)).toFixed(4)}" id="${nid()}" name="Volume"/>`,
      '      </Channel>',
      '    </Track>',
    );
    if (!tr.notes.length) continue;
    lanes.push(
      `      <Lanes track="${tid}" id="${nid()}">`,
      `        <Clips id="${nid()}">`,
      `          <Clip time="0" duration="${beats(x.endTick)}" playStart="0" name="${esc(tr.t.name)}">`,
      `            <Notes id="${nid()}">`,
      ...tr.notes.map(
        (n) =>
          `              <Note time="${beats(n.tick)}" duration="${beats(n.dur)}" channel="${tr.channel}" key="${Math.max(0, Math.min(127, n.pitch))}" vel="${(Math.max(1, Math.min(127, n.vel)) / 127).toFixed(4)}" rel="0.5"/>`,
      ),
      '            </Notes>',
      '          </Clip>',
      '        </Clips>',
      '      </Lanes>',
    );
  }
  const markers = x.markers.length
    ? [
        `    <Markers id="${nid()}">`,
        ...x.markers.map(
          (m) => `      <Marker time="${beats(m.tick)}" name="${esc(m.name)}" color="${esc(m.color)}"/>`,
        ),
        '    </Markers>',
      ]
    : [];
  const xml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Project version="1.0">',
    '  <Application name="PADLAB by VR.FX" version="1.0"/>',
    '  <Transport>',
    `    <Tempo unit="bpm" value="${song.transport.bpm}" id="${nid()}" name="Tempo"/>`,
    `    <TimeSignature numerator="${num}" denominator="${den}" id="${nid()}"/>`,
    '  </Transport>',
    '  <Structure>',
    ...tracks,
    `    <Channel audioChannels="2" role="master" solo="false" id="${master}" name="Master">`,
    `      <Volume max="2.0" min="0.0" unit="linear" value="1.0" id="${nid()}" name="Volume"/>`,
    '    </Channel>',
    '  </Structure>',
    `  <Arrangement id="${nid()}">`,
    `    <Lanes timeUnit="beats" id="${nid()}">`,
    ...lanes,
    '    </Lanes>',
    ...markers,
    '  </Arrangement>',
    '</Project>',
  ].join('\n');
  const metadata = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<MetaData>',
    `  <Title>${esc(song.meta.title)}</Title>`,
    song.meta.artist ? `  <Artist>${esc(song.meta.artist)}</Artist>` : '',
    '</MetaData>',
  ]
    .filter(Boolean)
    .join('\n');
  return zipSync({ 'metadata.xml': strToU8(metadata), 'project.xml': strToU8(xml) });
}

// ---------------------------------------------------------------- FL Studio

/** FL Studio's own pulses per quarter note for exported projects (Windows FlpExport). */
export const FLP_PPQ = 96;

/** FL Studio's FLEX "General Midi Library" preset for each GM program 1–128 (its own spellings: "Glockenspeil"). */
// prettier-ignore
export const GM_FLEX = [
  'Acoustic Piano', 'Piano Bright', 'Electric Grand Piano', 'Honky Tonk Piano', 'Electric Piano 1', 'Electric Piano 2',
  'Harpsichord', 'Clavi', 'Celeste', 'Glockenspeil', 'Music Box', 'Vibraphone', 'Marimba', 'Xylophone', 'Tubular Bells',
  'Dulcimer', 'Organ 1', 'Organ 2', 'Organ 3', 'Church Org.1', 'Reed Organ', 'Accordion 1', 'Harmonica', 'Bandoneon',
  'Nylon Guitar', 'Steel Guitar', 'Jazz Guitar', 'Electric Guitar Clean', 'Electric Muted Guitar', 'Overdriven Guitar',
  'Distortion Guitar', 'Guitar Harmonics', 'Acoustic Bass 1', 'Electric Finger Bass', 'Electric Pick Bass',
  'Fretless Bass', 'Slap Bass 1', 'Slap Bass 2', 'Synth Bass 1', 'Synth Bass 2', 'Violin', 'Viola', 'Cello',
  'Contrabass', 'Tremolo Strings', 'Pizzcato Strings', 'Harp', 'Timpani', 'Strings 1', 'Strings 2', 'Synth Strings 1',
  'Synth Strings 2', 'Choir Aahs', 'Voice Oohs', 'Synth Voice', 'Orchestra Hit 1', 'Trumpet', 'Trombone', 'Tuba',
  'Muted Trumpet', 'French Horns', 'Brass Section 1', 'Synth Brass 1', 'Synth Brass 2', 'Soprano Sax', 'Alto Sax',
  'Tenor Sax', 'Baritone Sax', 'Oboe', 'English Horn', 'Bassoon', 'Clarinet 1', 'Piccolo', 'Flute', 'Recorder',
  'Pan Flute', 'Bottle Blow', 'Shakuhachi', 'Whistle', 'Ocarina', 'Square Wave', 'Saw Wave', 'Syn Calliope',
  'Chiffer Lead', 'Charang', 'Solo Vox', '5th Saw Wave', 'Bass _ Lead', 'Fantasia', 'Warm Pad', 'Polysynth',
  'Space Voice', 'Bowed Glass', 'Metal Pad', 'Halo Pad', 'Sweep Pad', 'Ice Rain', 'Soundtrack', 'Crystal', 'Atmosphere',
  'Brightness', 'Goblin', 'Echo Drop', 'Star Theme', 'Sitar', 'Banjo', 'Shamisen', 'Koto', 'Kalimba', 'Bagpipe',
  'Fiddle', 'Shenai', 'Tinke Bell', 'Agogo', 'Steel Drums', 'Woodblock', 'Taiko', 'Tom', 'Synth Drum', 'Rev Cymbal',
  'Guitar Fret Noise', 'Breath NoisE', 'Seashore', 'Bird 1', 'Telephone', 'Helicopter', 'Applause', 'Gunshot',
];
/** A preset whose own settings PADLAB has not seen borrows those of a known one from its GM family (8 programs each). */
const SETTINGS_FROM = [
  'Acoustic Piano',
  'Tinke Bell',
  'Synth Strings 2',
  'Steel Guitar',
  'Electric Finger Bass',
  'Synth Strings 2',
  'Synth Strings 2',
  'Brass Section 1',
  'Alto Sax',
  'Alto Sax',
  'Sine Wave',
  'Synth Strings 2',
  'Echo Drop',
  'Steel Guitar',
  'Woodblock',
  'Rev Cymbal',
];

/** The FLEX preset a track gets in FL Studio (John 2026-12-12): drums the Drum Analog Kit, GM sounds their GM preset. */
export function flexPresetFor(tr: ExpTrack): { preset: string; program: number } {
  const i = tr.t.instrument;
  if (tr.drums || (i.type === 'gm' && i.id === 'gm-perc') || (i.type === 'vrfx' && i.id !== 'halo-subs'))
    return { preset: 'Drum Analog Kit', program: 0 };
  if (i.type === 'vrfx') return { preset: 'Sine Wave', program: 80 }; // HALO SUBS: an 808 sub
  const program = tr.program ?? 0; // no GM sound (a sampler, a VST3 stand-in): a piano plays the notes
  return { preset: GM_FLEX[program]!, program };
}

let flexBase: Uint8Array | undefined;
/** A FLEX state (FL event 213) that loads `preset` from the General Midi Library with its own settings. */
export function flexState(preset: string, program: number): Uint8Array {
  flexBase ??= gunzipSync(Uint8Array.from(atob(FLEX_STATE), (c) => c.charCodeAt(0)));
  const st = flexBase.slice();
  st.fill(0, 1041, 1041 + 64);
  for (let k = 0; k < Math.min(63, preset.length); k++) st[1041 + k] = preset.charCodeAt(k);
  const settings = FLEX_SETTINGS[preset] ?? FLEX_SETTINGS[SETTINGS_FROM[program >> 3]!]!;
  st.set(
    Uint8Array.from(atob(settings), (c) => c.charCodeAt(0)),
    2120,
  );
  return st;
}

/**
 * FL Studio project (.flp, FL 20 event layout, 96 PPQ): one plain Sampler channel per track, PADLAB's Patterns as
 * FL patterns and SONG clips as playlist clips on the same lanes, tempo, meter and Markers. Event ids and record
 * layouts follow PyFLP; `readFlp` reads it back.
 */
export function writeFlp(song: Song, bi: number): Uint8Array {
  const x = exportSong(song, bi);
  const placed = placements(song, bi);
  const [num, den] = song.transport.timeSig;
  const fl = (tick: number) => Math.round(tick / (EXPORT_PPQ / FLP_PPQ));
  const out: number[] = [];
  const le = (v: number, n: number) => {
    for (let i = 0; i < n; i++) out.push(Math.floor(v / 256 ** i) & 255);
  };
  const byte = (id: number, v: number) => out.push(id, v & 255);
  const word = (id: number, v: number) => (out.push(id), le(v, 2));
  const dword = (id: number, v: number) => (out.push(id), le(v >>> 0, 4));
  const data = (id: number, b: number[]) => {
    out.push(id);
    let n = b.length;
    do {
      out.push((n & 0x7f) | (n > 0x7f ? 0x80 : 0));
      n >>>= 7;
    } while (n);
    for (const v of b) out.push(v); // a long song's notes are too many for push(...b)
  };
  const utf16 = (s: string) => [...s, '\0'].flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8]);
  const rec = (fields: [number, number][]) => {
    const b: number[] = [];
    for (const [v, n] of fields) for (let i = 0; i < n; i++) b.push(Math.floor((v >>> 0) / 256 ** i) & 255);
    return b;
  };

  // the version is always plain ASCII (FL reads it before it knows the encoding); it then says names are UTF-16.
  // Written as UTF-16 FL read "2", took the file for FL 2 and showed every name as "F" and the notes as invalid.
  data(
    199,
    [...'20.8.4.2576\0'].map((c) => c.charCodeAt(0)),
  );
  dword(159, 2576);
  dword(156, Math.round(song.transport.bpm * 1000));
  byte(17, num);
  byte(18, den);
  data(194, utf16(song.meta.title));
  // patterns: the Patterns SONG plays, numbered from 1 in song order
  const used = [...new Set(placed.map((p) => p.bi))];
  const patNo = new Map(used.map((b, k) => [b, k + 1]));
  for (const b of used) {
    const notes: number[] = [];
    x.tracks.forEach((tr, ch) => {
      for (const n of patternNotes(song, b, tr.t))
        notes.push(
          ...rec([
            [fl(n.tick), 4],
            [0x4000, 2], // flags
            [ch, 2],
            [Math.max(1, fl(n.dur)), 4],
            [Math.max(0, Math.min(127, n.pitch)), 2],
            [0, 2], // group
            [120, 1], // fine pitch (centre)
            [0, 1],
            [64, 1], // release
            [0, 1], // MIDI channel / colour
            [64, 1], // pan (centre)
            [Math.max(1, Math.min(128, Math.round((n.vel * 128) / 127))), 1],
            [128, 1], // mod X
            [128, 1], // mod Y
          ]),
        );
    });
    word(65, patNo.get(b)!);
    data(224, notes);
  }
  const wrapper = [...atob(FLEX_WRAPPER)].map((c) => c.charCodeAt(0));
  x.tracks.forEach((tr, ch) => {
    const { preset, program } = flexPresetFor(tr);
    word(64, ch);
    byte(21, 2); // a generator plugin: FLEX
    data(201, utf16('FLEX'));
    data(212, wrapper);
    data(203, utf16(tr.t.name));
    data(213, [...flexState(preset, program)]);
    byte(0, tr.t.mute ? 0 : 1);
  });
  for (const b of used) {
    word(65, patNo.get(b)!);
    data(193, utf16(song.blocks[b]!.name));
  }
  // playlist: a clip per Pattern repeat (FL pattern clips don't repeat), trimmed at the SONG clip's edges
  word(99, 0);
  data(241, utf16('Arrangement'));
  const items: number[] = [];
  for (const p of placed) {
    const len = patternTicks(song, p.bi);
    for (let base = p.start - (p.offset % len); base < p.end; base += len) {
      const from = Math.max(p.start, base),
        to = Math.min(p.end, base + len);
      if (fl(to) <= fl(from)) continue;
      items.push(
        ...rec([
          [fl(from), 4],
          [20480, 2],
          [20480 + patNo.get(p.bi)!, 2],
          [fl(to) - fl(from), 4],
          [499 - Math.min(499, p.lane), 2], // playlist track, stored reversed
          [0, 2],
          [0, 2],
          [0, 2], // flags
          [0, 4],
          [fl(from - base), 4], // start / end inside the pattern
          [fl(to - base), 4],
        ]),
      );
    }
  }
  data(233, items);
  for (const m of x.markers) {
    dword(148, fl(m.tick));
    data(205, utf16(m.name));
  }
  const body = out;
  const head = [...text('FLhd'), 6, 0, 0, 0, 0, 0];
  head.push(x.tracks.length & 255, x.tracks.length >> 8, FLP_PPQ & 255, FLP_PPQ >> 8);
  const dt = [...text('FLdt'), ...rec([[body.length, 4]])];
  return new Uint8Array([...head, ...dt, ...body]);
}

// ---------------------------------------------------------------- Ableton Live

interface AlsTemplate {
  set: string;
  track: string;
  clip: string;
  next: number;
}
let als: AlsTemplate | undefined;
const alsTemplate = () =>
  (als ??= JSON.parse(
    strFromU8(gunzipSync(Uint8Array.from(atob(ALS_TEMPLATE), (c) => c.charCodeAt(0)))),
  ) as AlsTemplate);
const fill = (tpl: string, v: Record<string, string | number>) =>
  tpl.replace(/__([A-Z]+)__/g, (m, k: string) => (k in v ? String(v[k]) : m));

/**
 * Ableton Live set (.als, Live 11.1 layout, opens in Live 11.1 and later): a MIDI track per PADLAB track (no
 * instrument loaded) with a looping clip per SONG clip, so a Pattern repeats as it does in PADLAB; volume, pan,
 * mute and Return A / B sends; tempo, meter and Markers as locators. Built on a set Live saved (alsTemplate.ts).
 */
export function writeAbleton(song: Song, bi: number): Uint8Array {
  const T = alsTemplate();
  const x = exportSong(song, bi);
  const placed = placements(song, bi);
  const [num, den] = song.transport.timeSig;
  let next = T.next; // ids Live needs unique across the set start past the template's own
  const gain = (g: number) => Math.max(0.0003162277571, Math.min(1.99526238, g)).toFixed(7);
  const tracks = x.tracks.map((tr, k) => {
    const clips: string[] = [];
    for (const p of placed) {
      const notes = patternNotes(song, p.bi, tr.t);
      if (!notes.length) continue;
      const len = patternTicks(song, p.bi);
      const keys = new Map<number, ExpNote[]>();
      for (const n of notes) {
        const key = Math.max(0, Math.min(127, n.pitch));
        let list = keys.get(key);
        if (!list) keys.set(key, (list = []));
        list.push(n);
      }
      let noteId = 0;
      const keyTracks = [...keys]
        .sort((a, z) => a[0] - z[0])
        .map(
          ([key, list], i) =>
            `<KeyTrack Id="${i}"><Notes>${list
              .map(
                (n) =>
                  `<MidiNoteEvent Time="${beats(n.tick)}" Duration="${beats(n.dur)}" Velocity="${Math.max(1, Math.min(127, n.vel))}" VelocityDeviation="0" OffVelocity="64" Probability="1" IsEnabled="true" NoteId="${++noteId}" />`,
              )
              .join('')}</Notes><MidiKey Value="${key}" /></KeyTrack>`,
        )
        .join('');
      clips.push(
        fill(T.clip, {
          CID: clips.length,
          TIME: beats(p.start),
          END: beats(p.end),
          LEN: beats(len),
          REL: beats(p.offset % len),
          NAME: esc(song.blocks[p.bi]!.name),
          NUM: num,
          DEN: den,
          NEXTNOTE: noteId + 1,
          KEYTRACKS: keyTracks,
        }),
      );
    }
    return fill(T.track, {
      TID: 100 + k,
      NAME: esc(tr.t.name),
      VOL: gain(10 ** ((tr.t.fader || 0) / 20)),
      PAN: Math.max(-1, Math.min(1, tr.t.pan || 0)).toFixed(4),
      ON: tr.t.mute ? 'false' : 'true',
      SENDA: gain(tr.t.sends?.A ?? 0),
      SENDB: gain(tr.t.sends?.B ?? 0),
      CLIPS: clips.join(''),
    }).replace(/Id="@"/g, () => `Id="${next++}"`);
  });
  const locators = x.markers
    .map(
      (m, i) =>
        `<Locator Id="${i}"><LomId Value="0" /><Time Value="${beats(m.tick)}" /><Name Value="${esc(m.name)}" /><Annotation Value="" /><IsSongStart Value="false" /></Locator>`,
    )
    .join('');
  const xml = fill(T.set, {
    TRACKS: tracks.join(''),
    BPM: Math.max(20, Math.min(999, song.transport.bpm)),
    SIG: num - 1 + 99 * Math.round(Math.log2(den)), // Live's meter code: 4/4 = 201
    LOCATORS: locators,
    NEXTID: next,
  });
  return gzipSync(strToU8(xml));
}
