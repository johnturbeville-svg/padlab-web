import { createContext, useContext, useEffect, useSyncExternalStore } from 'react';
import type { ActionBarHandlers } from '@padlab/ui-kit';

/** Screens hand their COPY / PASTE / DUPLICATE / DELETE … to the Touch Mode action bar through this. */
export const ScreenActionsContext = createContext<(h: ActionBarHandlers) => void>(() => {});

export function useScreenActions(handlers: ActionBarHandlers, deps: unknown[]) {
  const set = useContext(ScreenActionsContext);
  useEffect(() => {
    set(handlers);
    return () => set({});
    // the caller names what the handlers depend on
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/** The Touch Mode SHIFT latch (ActionBar): BEAT GRID draws a run while it is on, as Shift+drag does. */
export const shiftLatch = { on: false };

/** The track picked on BEAT GRID, PIANO GRID and MIXER (Windows `selectTrackId`): one choice for all screens. */
let selectedTrack = '';
const selListeners = new Set<() => void>();
export function setSelectedTrack(id: string) {
  if (id === selectedTrack) return;
  selectedTrack = id;
  selListeners.forEach((l) => l());
}
export const getSelectedTrack = () => selectedTrack;
export function useSelectedTrack(): string {
  return useSyncExternalStore(
    (l) => {
      selListeners.add(l);
      return () => selListeners.delete(l);
    },
    () => selectedTrack,
  );
}

/** The track PIANO GRID edits (Windows keeps it apart from BEAT GRID's selected track). */
let pianoTrack = '';
const pianoListeners = new Set<() => void>();
export function setPianoTrack(id: string) {
  if (id === pianoTrack) return;
  pianoTrack = id;
  pianoListeners.forEach((l) => l());
}
export const getPianoTrack = () => pianoTrack;
export function usePianoTrack(): string {
  return useSyncExternalStore(
    (l) => {
      pianoListeners.add(l);
      return () => pianoListeners.delete(l);
    },
    () => pianoTrack,
  );
}
