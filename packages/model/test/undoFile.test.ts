import { describe, expect, it } from 'vitest';
import { newSong, readPadlab, readUndoFile, SongStore, UNDO_FILE, undoFileBytes, writePadlab } from '../src';

describe('undo history in the song file (Windows C15)', () => {
  it('a reopened song can still undo its last steps', () => {
    const store = new SongStore(newSong());
    store.edit('Tempo 100', (d) => void (d.transport.bpm = 100));
    store.edit('Rename Bass Drum', (d) => void (d.tracks[0]!.name = 'Kick'));
    const bytes = writePadlab(store.get(), { [UNDO_FILE]: undoFileBytes(store) });

    const c = readPadlab(bytes);
    const again = new SongStore(c.song);
    expect(again.restoreUndo(readUndoFile(c.files[UNDO_FILE]))).toBe(2);
    expect(again.nextUndoLabel()).toBe('Rename Bass Drum');
    again.undo();
    expect(again.get().tracks[0]!.name).toBe('Bass Drum');
    again.undo();
    expect(again.get().transport.bpm).toBe(120);
    expect(again.canRedo()).toBe(true); // redo works again in the same session
  });
  it('keeps the last 200 steps, and drops them all when they no longer fit the song', () => {
    const store = new SongStore(newSong());
    for (let i = 0; i < 230; i++) store.edit(`Tempo ${100 + i}`, (d) => void (d.transport.bpm = 100 + i));
    expect(store.undoForFile()).toHaveLength(200);
    // the song was changed elsewhere (a track removed): its saved steps can't undo cleanly
    const steps = [
      {
        label: 'Rename',
        patches: [],
        inverse: [{ op: 'replace', path: ['tracks', 40, 'name'], value: 'x' }],
      },
    ];
    const other = new SongStore(newSong());
    expect(other.restoreUndo(steps)).toBe(0);
    expect(other.canUndo()).toBe(false);
    expect(other.restoreUndo(readUndoFile(new TextEncoder().encode('{oops')))).toBe(0);
  });
});
