import { describe, expect, it } from 'vitest';
import {
  addBus,
  applyAutoMix,
  copyInsert,
  deleteMix,
  ensureConsole,
  MAX_BUSES,
  newSong,
  normalizeSong,
  recallMix,
  removeBus,
  renameMix,
  resetAutoMix,
  routeName,
  saveMix,
  toggleStripEffects,
  updateMix,
  type Song,
} from '../src';

const song = (): Song => {
  const s = newSong();
  ensureConsole(s);
  return s;
};

describe('MIXER (batch 3)', () => {
  it('adds up to 8 buses named BUS n; removing one sends its tracks back to MASTER', () => {
    const s = song();
    const ids = Array.from({ length: MAX_BUSES }, () => addBus(s));
    expect(s.console.buses!.map((b) => b.name)).toEqual(ids.map((_, i) => `BUS ${i + 1}`));
    expect(addBus(s)).toBe('');
    const t = s.tracks[0]!;
    t.route = `bus:${ids[2]}`;
    expect(routeName(s, t.route)).toBe('BUS 3');
    removeBus(s, ids[2]!);
    expect(t.route).toBe('master');
    expect(addBus(s)).not.toBe(''); // a free slot again, named after the gap
    expect(s.console.buses!.at(-1)!.name).toBe('BUS 3');
  });

  it('copies an insert with its settings to another strip, never onto itself or past 8', () => {
    const s = song();
    const [a, b] = s.tracks;
    a!.inserts.push({
      type: 'stock',
      id: 'reverb',
      bypass: false,
      preset: 'Hall',
      params: { mix: 40 },
      mix: 0.5,
      auto: true,
    });
    expect(copyInsert(s, `track:${a!.id}`, 0, `track:${b!.id}`)).toBe(0);
    expect(b!.inserts[0]).toEqual({
      type: 'stock',
      id: 'reverb',
      bypass: false,
      preset: 'Hall',
      params: { mix: 40 },
      mix: 0.5,
    });
    b!.inserts[0]!.params!.mix = 10; // a real copy, not shared
    expect(a!.inserts[0]!.params!.mix).toBe(40);
    expect(copyInsert(s, `track:${a!.id}`, 0, `track:${a!.id}`)).toBe(-1);
    let n = 0;
    while (copyInsert(s, `track:${a!.id}`, 0, 'master') >= 0) n++;
    expect(n).toBeGreaterThan(0);
    expect(s.console.master!.inserts).toHaveLength(8);
  });

  it('E turns every effect off when any is on, then all on', () => {
    const s = song();
    const t = s.tracks[0]!;
    expect(toggleStripEffects(s, `track:${t.id}`)).toBe(false);
    t.inserts.push({ type: 'stock', id: 'eq', bypass: true }, { type: 'stock', id: 'comp', bypass: false });
    toggleStripEffects(s, `track:${t.id}`);
    expect(t.inserts.map((i) => i.bypass)).toEqual([true, true]);
    toggleStripEffects(s, `track:${t.id}`);
    expect(t.inserts.map((i) => i.bypass)).toEqual([false, false]);
  });

  it('named snapshots save, recall, update, rename and delete', () => {
    const s = song();
    const t = s.tracks[0]!;
    t.fader = -6;
    const id = saveMix(s);
    expect(s.console.mixes![0]!.name).toBe('Mix 1');
    t.fader = 2;
    t.mute = true;
    s.console.master!.fader = -3;
    expect(recallMix(s, id)).toBe(true);
    expect([t.fader, t.mute, s.console.master!.fader]).toEqual([-6, false, 0]);
    t.fader = -1;
    updateMix(s, id);
    t.fader = 4;
    recallMix(s, id);
    expect(t.fader).toBe(-1);
    renameMix(s, id, '  Chorus loud  ');
    expect(s.console.mixes![0]!.name).toBe('Chorus loud');
    deleteMix(s, id);
    expect(s.console.mixes).toEqual([]);
    expect(s.console.mixCurrent).toBeUndefined();
  });

  it('old SNAPSHOT A / B load as "Snapshot A" / "Snapshot B"', () => {
    const s = song();
    const t = s.tracks[0]!;
    s.console.snapshots = {
      A: {
        tracks: { [t.id]: { fader: -9, pan: 0.5, sends: { A: 0.2, B: 0 }, mute: false, solo: false } },
        master: { fader: -2 },
      },
      current: 'A',
    };
    const { song: loaded } = normalizeSong(JSON.parse(JSON.stringify(s)));
    expect(loaded.console.mixes!.map((m) => m.name)).toEqual(['Snapshot A']);
    recallMix(loaded, loaded.console.mixes![0]!.id);
    expect([loaded.tracks[0]!.fader, loaded.tracks[0]!.pan, loaded.console.master!.fader]).toEqual([
      -9, 0.5, -2,
    ]);
    expect(loaded.console.snapshots?.A).toBeDefined(); // kept untouched for Windows
  });

  it('AutoMix writes WHY? lines and MONO BASS; RESET takes both back', () => {
    const s = song();
    s.console.master!.monoBass = false;
    applyAutoMix(s, 'Pop', 100);
    expect(s.console.master!.monoBass).toBe(true);
    const why = s.tracks[0]!.automixWhy!.split('\n');
    expect(why[0]).toMatch(/^Pop: treated as /);
    expect(why.some((l) => l.startsWith('Level '))).toBe(true);
    resetAutoMix(s);
    expect(s.console.master!.monoBass).toBe(false);
    expect(s.tracks.every((t) => t.automixWhy === undefined)).toBe(true);
  });
});

describe('fader law (Windows)', () => {
  it('0 dB at 3/4, +6 dB at the top, off at the bottom, and round-trips', async () => {
    const { faderDb, faderPos } = await import('../src');
    expect(faderPos(0)).toBe(75);
    expect(faderPos(6)).toBe(100);
    expect(faderPos(-120)).toBe(0);
    expect(faderDb(0)).toBe(-120);
    for (const db of [-48, -12, -3.5, 0, 2.5, 6]) expect(faderDb(faderPos(db))).toBeCloseTo(db, 6);
  });
});

describe('track families (Windows Families)', () => {
  it('orders tracks by John’s places and paints each its family colour, in one go', async () => {
    const { regroup, FAMILIES, familyOf, makeTrack, cutsItself } = await import('../src');
    const s = newSong();
    s.tracks = [
      makeTrack('a', 'Lead Synth', '#000', { type: 'gm', id: 'gm', program: 81 }, true),
      makeTrack('b', 'Kick', '#000', { type: 'kit', id: 'kit1:36' }, false, { kitId: 'kit1', kitPiece: 36 }),
      makeTrack('c', 'Riser', '#000', { type: 'gm', id: 'gm', program: 120 }, true),
      makeTrack('d', 'Upright', '#000', { type: 'gm', id: 'gm', program: 33 }, true),
      makeTrack('e', 'Rhodes', '#000', { type: 'gm', id: 'gm', program: 5 }, true),
    ];
    expect(regroup(s)).toBe(true);
    expect(s.tracks.map((t) => t.id)).toEqual(['b', 'd', 'e', 'a', 'c']);
    expect(s.tracks.map((t) => t.color)).toEqual(
      ['drums', 'bass', 'keys', 'pads', 'fx'].map((f) => FAMILIES[f as 'drums'].colour),
    );
    expect(regroup(s)).toBe(false);
    const piano = s.tracks.find((t) => t.id === 'e')!;
    piano.arp = { on: true, mode: 0, rate: 2, octaves: 1, gate: 50, latch: false };
    expect(familyOf(piano)).toBe('pads'); // an ARP makes it an arpeggiator
    expect([cutsItself(s.tracks[1]!), cutsItself(piano)]).toEqual([true, false]); // CUT ITSELF: on for bass
    s.tracks[1]!.cutItself = false;
    expect(cutsItself(s.tracks[1]!)).toBe(false);
  });

  it('files a PADLAB drum by the kit piece it plays, like a kit track', async () => {
    const { regroup, familyOf, iconOf, makeTrack, roleOf, isDrumTrack } = await import('../src');
    const s = newSong();
    const drum = makeTrack('z', 'Snare 2 · Funk', '#000', { type: 'sampler', id: 'drum-snare-2' }, false, {
      kitPiece: 38,
    });
    s.tracks.push(drum);
    regroup(s);
    expect([familyOf(drum), iconOf(drum), roleOf(drum), isDrumTrack(drum)]).toEqual([
      'drums',
      'snare',
      'snare',
      true,
    ]);
    const names = s.tracks.map((t) => t.name);
    expect(names.indexOf('Snare 2 · Funk')).toBeLessThan(names.indexOf('Closed Hat')); // beside the snares
  });

  it('starts new songs on Kick 2 · Punch; a style’s kit still swaps it', async () => {
    const { setKit } = await import('../src');
    const s = newSong();
    expect(s.tracks[0]!.instrument).toEqual({ type: 'sampler', id: 'drum-kick-2' });
    setKit(s, 2);
    expect(s.tracks[0]!.instrument).toEqual({ type: 'kit', id: 'kit2:36' });
  });

  it('gives every starter track the picture of its sound (Windows C18)', async () => {
    const { iconOf, makeTrack } = await import('../src');
    expect(newSong().tracks.map(iconOf)).toEqual([
      'kick',
      'snare',
      'hat',
      'hat',
      'cymbal',
      'sub',
      'bass',
      'bass',
      'piano',
      'strings',
      'strings',
      'brass',
      'brass',
      'bells',
      'synth',
      'fx',
    ]);
    const gm = (name: string, program: number) =>
      iconOf(makeTrack('x', name, '#000', { type: 'gm', id: 'gm', program }, true));
    expect([gm('Organ', 17), gm('Nylon', 25), gm('Choir', 53), gm('Sax', 66), gm('Ensemble', 49)]).toEqual([
      'organ',
      'guitar',
      'voice',
      'wind',
      'strings',
    ]);
    expect(iconOf(makeTrack('x', 'Harmonica', '#000', { type: 'sampler', id: 'harmonica' }, true))).toBe(
      'wind',
    );
    // one chosen by hand wins; an unknown name falls back to the sound's own
    const piano = makeTrack('x', 'Piano', '#000', { type: 'gm', id: 'gm', program: 1 }, true);
    expect(iconOf({ ...piano, icon: 'bells' })).toBe('bells');
    expect(iconOf({ ...piano, icon: 'banjo' })).toBe('piano');
    // library mallets sit with the bells even before the track is named after them
    expect(iconOf(makeTrack('x', 'Track 17', '#000', { type: 'sampler', id: 'vibraphone' }, true))).toBe(
      'bells',
    );
  });
});
