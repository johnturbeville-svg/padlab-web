/**
 * EXPORT: project files written next to the mix, no render (Windows MidiExport / DawExport): a Standard MIDI File,
 * a REAPER project and a DAWproject. All three come from one list of notes per track, the way the engine plays
 * them: pad steps at the track's note (ratchets split), PIANO GRID notes (ARP written out), Patterns repeated
 * where a SONG clip is longer than its Pattern. Swing and Human Feel stay off the grid (the DAW has its own).
 */
import { zipSync, strToU8 } from 'fflate';
import { arpOf, arpRender, barBeats, type Song, type Track } from '@padlab/model';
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

/** Every track's notes over the song (SONG clips), or over Pattern `bi` when nothing is placed in SONG. */
export function exportSong(song: Song, bi: number): ExpSong {
  const barTicks = Math.round(barBeats(song) * EXPORT_PPQ);
  const blockIndex = new Map(song.blocks.map((b, i) => [b.id, i]));
  const lanes = new Map(song.arrange.lanes.map((l) => [l.id, l]));
  const clips = song.arrange.clips.filter(
    (c) => c.blockId && lanes.get(c.laneId)?.type === 'block' && blockIndex.has(c.blockId),
  );
  const lengthOf = (i: number) => {
    const b = song.blocks[i]!;
    return b.lengthSteps * Math.round(EXPORT_PPQ / (b.stepsPerBeat || 4));
  };
  let nextChannel = 0;
  let endTick = 0;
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
    if (clips.length)
      for (const c of clips) {
        const i = blockIndex.get(c.blockId!)!;
        const len = lengthOf(i);
        if (len <= 0) continue;
        const start = Math.round(c.startBar * barTicks),
          end = Math.round((c.startBar + c.lengthBars) * barTicks);
        const pn = patternNotes(song, i, t);
        const stepTicks = Math.round(EXPORT_PPQ / (song.blocks[i]!.stepsPerBeat || 4));
        for (let base = start - (c.offsetSteps ?? 0) * stepTicks; base < end; base += len)
          for (const n of pn) {
            const at = base + n.tick;
            if (at >= start && at < end) notes.push({ ...n, tick: at, dur: Math.min(n.dur, end - at) });
          }
        endTick = Math.max(endTick, end);
      }
    else {
      const i = Math.max(0, Math.min(song.blocks.length - 1, bi));
      if (song.blocks[i]) {
        notes.push(...patternNotes(song, i, t));
        endTick = Math.max(endTick, lengthOf(i));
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
  const markers = clips.length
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
