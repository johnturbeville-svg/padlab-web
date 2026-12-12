import { useSyncExternalStore } from 'react';
import {
  Autosaver,
  OpfsStorage,
  SongStore,
  UNDO_FILE,
  newSong,
  undoFileBytes,
  type Song,
} from '@padlab/model';

/** The one SongStore for the app (W02). */
export const store = new SongStore(newSong());
export const autosaveStorage = new OpfsStorage();
/**
 * Files that travel inside the .padlab next to song.json — imported audio (audio/…) for ARRANGE audio lanes.
 * Kept as raw bytes (the original WAV/MP3/FLAC/OGG); autosave and Save write them into the zip.
 */
export const projectFiles = new Map<string, Uint8Array>();
// the undo history goes into autosave too, so it survives a crash (Windows C15)
export const autosaver = new Autosaver(store, autosaveStorage, () => ({
  ...Object.fromEntries(projectFiles),
  [UNDO_FILE]: undoFileBytes(store),
}));

/** Read part of the song; re-renders only when that part changes. */
export function useSong<T>(select: (s: Song) => T): T {
  return useSyncExternalStore(store.subscribe, () => select(store.get()));
}

/** Re-render on any song change (for undo/redo button state). */
export function useRevision(): number {
  return useSyncExternalStore(store.subscribe, () => store.revision);
}
