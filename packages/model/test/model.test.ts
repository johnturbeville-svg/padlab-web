import { describe, expect, it } from 'vitest';
import { strToU8, unzipSync, zipSync } from 'fflate';
import {
  Autosaver,
  KEEP_VERSIONS,
  MemoryStorage,
  SongStore,
  findRecovery,
  newSong,
  readPadlab,
  writePadlab,
  type Song,
} from '../src';

const strip = (s: Song) => {
  const c = structuredClone(s);
  c.meta.modified = '';
  return c;
};

/** A deterministic pseudo-random generator so failures can be replayed. */
function rng(seed: number) {
  return () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
}

function randomEdit(store: SongStore, r: () => number) {
  const s = store.get(),
    kind = Math.floor(r() * 8),
    t = Math.floor(r() * s.tracks.length);
  switch (kind) {
    case 0:
      return store.edit('Set tempo', (d) => {
        d.transport.bpm = 60 + Math.floor(r() * 120);
      });
    case 1:
      return store.edit('Mute', (d) => {
        d.tracks[t]!.mute = !d.tracks[t]!.mute;
      });
    case 2:
      return store.edit('Add hit', (d) => {
        const b = d.blocks[0]!;
        let p = b.parts.find((x) => x.trackId === d.tracks[t]!.id);
        if (!p) {
          p = { trackId: d.tracks[t]!.id, steps: [], notes: [] };
          b.parts.push(p);
        }
        p.steps.push({ i: Math.floor(r() * 16), vel: 100, chance: 100, ratchet: 1, nudgeMs: 0 });
      });
    case 3:
      return store.edit('Add note', (d) => {
        const b = d.blocks[0]!;
        let p = b.parts.find((x) => x.trackId === 't10');
        if (!p) {
          p = { trackId: 't10', steps: [], notes: [] };
          b.parts.push(p);
        }
        p.notes.push({
          pitch: 48 + Math.floor(r() * 24),
          start: Math.floor(r() * 16) / 4,
          length: 0.25,
          vel: 90,
        });
      });
    case 4:
      return store.edit('Rename', (d) => {
        d.tracks[t]!.name = 'Track ' + Math.floor(r() * 999);
      });
    case 5:
      return store.edit('Fader', (d) => {
        d.tracks[t]!.fader = Math.round(r() * -40);
      });
    case 6:
      return store.edit('New Block', (d) => {
        d.blocks.push({
          id: 'b' + d.blocks.length + 1,
          name: 'B',
          color: '#fff',
          lengthSteps: 16,
          stepsPerBeat: 4,
          parts: [],
          chords: [],
          voicing: {},
        });
      });
    default:
      return store.edit('Notes text', (d) => {
        d.notebook.text += 'x';
      });
  }
}

describe('Undo (native M02 acceptance)', () => {
  it('200 random edits then 200 undos returns to the original song', () => {
    const store = new SongStore(newSong()),
      start = strip(store.get()),
      r = rng(42);
    let made = 0;
    while (made < 200) {
      const before = store.revision;
      randomEdit(store, r);
      if (store.revision !== before) made++;
    }
    for (let i = 0; i < 200; i++) expect(store.undo()).not.toBeNull();
    expect(strip(store.get())).toEqual(start);
    expect(store.canUndo()).toBe(false);
  });

  it('redo replays edits after undo', () => {
    const store = new SongStore(newSong());
    store.edit('Set tempo 124', (d) => {
      d.transport.bpm = 124;
    });
    store.undo();
    expect(store.get().transport.bpm).toBe(120);
    expect(store.redo()).toBe('Set tempo 124');
    expect(store.get().transport.bpm).toBe(124);
  });

  it('a drag made of many edits is one undo step', () => {
    const store = new SongStore(newSong());
    store.begin('Move fader');
    for (let v = -1; v >= -12; v--)
      store.edit('fader', (d) => {
        d.tracks[0]!.fader = v;
      });
    store.commit();
    expect(store.history()).toEqual(['Move fader']);
    store.undo();
    expect(store.get().tracks[0]!.fader).toBe(0);
  });

  it('an edit that changes nothing adds no undo step', () => {
    const store = new SongStore(newSong());
    store.edit('Nothing', (d) => {
      d.transport.bpm = 120;
    });
    expect(store.canUndo()).toBe(false);
  });
});

describe('.padlab files (native M02 acceptance)', () => {
  it('round-trip: edit everything, save, reopen → identical', () => {
    const store = new SongStore(newSong()),
      r = rng(7);
    for (let i = 0; i < 300; i++) randomEdit(store, r);
    const audio = { 'audio/vocal.wav': new Uint8Array([1, 2, 3, 4]) };
    const back = readPadlab(writePadlab(store.get(), audio));
    expect(back.song).toEqual(store.get());
    expect(back.files['audio/vocal.wav']).toEqual(audio['audio/vocal.wav']);
  });

  it('keeps fields it does not know about', () => {
    const raw = { ...newSong(), futureFeature: { x: 1 } } as unknown as Song;
    (raw.tracks[0] as unknown as Record<string, unknown>).nativeOnly = 'keep me';
    const back = readPadlab(writePadlab(readPadlab(writePadlab(raw)).song));
    expect((back.song as unknown as Record<string, unknown>).futureFeature).toEqual({ x: 1 });
    expect((back.song.tracks[0] as unknown as Record<string, unknown>).nativeOnly).toBe('keep me');
  });

  it('decision 4: a VST3 track plays a stand-in on the web and returns to Windows intact', () => {
    const native = newSong();
    const vst = { type: 'vst3' as const, id: 'Serum', state: 'AAEC' };
    native.tracks[10] = { ...native.tracks[10]!, name: 'Big Pad', instrument: vst };
    const nativeFile = zipSync({ 'song.json': strToU8(JSON.stringify(native)) });

    const opened = readPadlab(nativeFile);
    const t = opened.song.tracks.find((x) => x.name === 'Big Pad')!; // opening regroups the tracks by family
    expect(t.instrument.type).not.toBe('vst3');
    expect(t.originalInstrument).toEqual(vst);
    expect(opened.standIns).toHaveLength(1);

    const saved = JSON.parse(new TextDecoder().decode(readRaw(writePadlab(opened.song))));
    expect(saved.tracks.find((x: { name: string }) => x.name === 'Big Pad').instrument).toEqual(vst);
    expect(readPadlab(writePadlab(opened.song)).song).toEqual(opened.song);
  });

  it('gives a clear error for files that are not songs', () => {
    expect(() => readPadlab(strToU8('hello'))).toThrow(/not a PADLAB song/);
    expect(() => readPadlab(zipSync({ 'x.txt': strToU8('x') }))).toThrow(/no song.json/);
    expect(() => readPadlab(strToU8(JSON.stringify({ ...newSong(), version: 2 })))).toThrow(/newer PADLAB/);
  });
});

function readRaw(bytes: Uint8Array): Uint8Array {
  return unzipSync(bytes)['song.json']!;
}

describe('Autosave (native M02 acceptance)', () => {
  it('saves only when something changed, keeps the last 20 versions, and recovers', async () => {
    const store = new SongStore(newSong()),
      storage = new MemoryStorage(),
      saver = new Autosaver(store, storage);
    await saver.onScreenChange();
    const first = (await storage.list()).length;
    await saver.onScreenChange(); // nothing changed
    expect((await storage.list()).length).toBe(first);

    for (let i = 0; i < 25; i++) {
      store.edit('Tempo', (d) => {
        d.transport.bpm = 100 + i;
      });
      await new Promise((r) => setTimeout(r, 2)); // distinct timestamps
      await saver.onScreenChange();
    }
    const versions = (await storage.list()).filter((n) => n.startsWith('v-'));
    expect(versions.length).toBe(KEEP_VERSIONS);

    // "Kill the app": a new session finds the last autosave.
    const rec = await findRecovery(storage);
    expect(rec?.song.transport.bpm).toBe(124);
  });

  it('keeps autosaving after a failed write (storage full)', async () => {
    const store = new SongStore(newSong()),
      storage = new MemoryStorage(),
      saver = new Autosaver(store, storage);
    const write = storage.write.bind(storage);
    storage.write = () => Promise.reject(new Error('QuotaExceededError'));
    store.edit('Tempo', (d) => {
      d.transport.bpm = 99;
    });
    await expect(saver.saveNow('timer')).rejects.toThrow('Quota');
    storage.write = write; // space freed
    await saver.saveNow('timer');
    expect((await findRecovery(storage))?.song.transport.bpm).toBe(99);
  });
});
