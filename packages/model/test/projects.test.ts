import { describe, expect, it } from 'vitest';
import {
  addMilestone,
  listMilestones,
  newSong,
  readMilestone,
  replaceSong,
  songFromMyTemplate,
  SongStore,
  templateFrom,
} from '../src';

function demo() {
  const s = newSong();
  s.meta.title = 'Night Drive';
  s.transport.bpm = 92;
  s.blocks[0]!.parts.push({
    trackId: 't1',
    steps: [{ i: 0, vel: 100, chance: 100, ratchet: 1, nudgeMs: 0 }],
    notes: [],
  });
  s.blocks[0]!.chords = [{ start: 0, length: 4, name: 'Am' }] as never;
  s.arrange.clips.push({ laneId: 'L1', blockId: 'b1', startBar: 0, lengthBars: 2, offsetSteps: 0 });
  s.arrange.sections.push({ name: 'Intro', startBar: 0, lengthBars: 2, color: '#fff' });
  s.notebook.text = 'lyrics';
  return s;
}

describe('My Templates', () => {
  it('SOUNDS keeps tracks, MIXER, tempo and key with one empty 4-bar Pattern', () => {
    const t = templateFrom(demo(), 'sounds', 'My Kit');
    expect(t.tracks).toHaveLength(16);
    expect(t.transport.bpm).toBe(92);
    expect(t.blocks).toHaveLength(1);
    expect(t.blocks[0]).toMatchObject({ lengthSteps: 64, parts: [], chords: [] });
    expect([t.arrange.clips, t.arrange.sections, t.notebook.text]).toEqual([[], [], '']);
    expect(t.meta).toMatchObject({ templateKind: 'sounds', templateName: 'My Kit' });
  });
  it('SOUNDS + PATTERNS keeps the Patterns and chords, SONG empty; WHOLE PROJECT keeps everything', () => {
    const p = templateFrom(demo(), 'patterns', 'P');
    expect(p.blocks[0]!.parts).toHaveLength(1);
    expect(p.blocks[0]!.chords).toHaveLength(1);
    expect(p.arrange.clips).toEqual([]);
    expect(p.notebook.text).toBe('lyrics');
    expect(templateFrom(demo(), 'project', 'W').arrange.clips).toHaveLength(1);
  });
  it('a new song from a template is untitled, dated now, and says where it came from', () => {
    const s = songFromMyTemplate(templateFrom(demo(), 'sounds', 'My Kit'), new Date('2026-12-11T10:00:00Z'));
    expect(s.meta).toMatchObject({
      title: 'Untitled Song',
      created: '2026-12-11T10:00:00.000Z',
      templateSource: 'My Kit',
    });
    expect(s.meta.templateKind).toBeUndefined();
  });
});

describe('Time Machine milestones', () => {
  it('adds milestones to the file, lists them, and restores one as a single undo step', () => {
    const files = new Map<string, Uint8Array>();
    const store = new SongStore(demo());
    for (const [k, v] of Object.entries(
      addMilestone(files, store.get(), 'First mix', 'before the bridge', new Date('2026-12-01T09:00:00Z')),
    ))
      files.set(k, v);
    store.edit('Faster', (d) => {
      d.transport.bpm = 128;
    });
    for (const [k, v] of Object.entries(
      addMilestone(files, store.get(), 'Faster', '', new Date('2026-12-02T09:00:00Z')),
    ))
      files.set(k, v);
    const list = listMilestones(files);
    expect(list.map((m) => [m.name, m.notes])).toEqual([
      ['First mix', 'before the bridge'],
      ['Faster', ''],
    ]);
    const first = readMilestone(files, list[0]!);
    store.edit('Restore “First mix”', (d) => replaceSong(d, first));
    expect(store.get().transport.bpm).toBe(92);
    expect(store.get().meta.title).toBe('Night Drive');
    store.undo();
    expect(store.get().transport.bpm).toBe(128);
  });
  it('a damaged index lists nothing instead of failing', () => {
    expect(listMilestones({ 'milestones/index.json': new TextEncoder().encode('{oops') })).toEqual([]);
  });
});
