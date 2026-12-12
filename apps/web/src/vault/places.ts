/**
 * Where you left off (Windows projects::Place, "lastPlace"): the screen, Pattern and track per song on the recent
 * list, kept on this device. Recorded when the song is saved or put on the list, when START opens and when the page
 * is hidden; restored when the song is opened again from PROJECTS or FILE > OPEN.
 */
import type { ScreenId } from '../screens';

export interface Place {
  screen: ScreenId;
  block: number;
  track?: string;
}
const KEY = 'padlab.places';
const MAX = 50;

let source: (() => Place) | null = null;
let restorer: ((p: Place) => void) | null = null;
/** The app tells where it is now, and how to go back to a place. */
export function setPlaceHandlers(get: () => Place, restore: (p: Place) => void) {
  source = get;
  restorer = restore;
}

let currentId: string | null = null;
/** The recent-list id of the open song ("device:Song.padlab", "google:<id>"), or null for an unsaved song. */
export const setCurrentSongId = (id: string | null) => {
  currentId = id;
};

const read = (): Record<string, Place & { at: string }> => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Place & { at: string }>;
  } catch {
    return {};
  }
};

/** Records where the open song is (under `id`, or the open song's own id). */
export function recordPlace(id: string | null = currentId) {
  if (!id || !source) return;
  currentId = id;
  const all = { ...read(), [id]: { ...source(), at: new Date().toISOString() } };
  const keep = Object.entries(all)
    .sort((a, b) => b[1].at.localeCompare(a[1].at))
    .slice(0, MAX);
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(keep)));
  } catch {
    /* private mode */
  }
}

export const placeOf = (id: string): Place | undefined => read()[id];

/** After opening a song from the recent list: back to where it was left. */
export function restorePlace(id: string) {
  currentId = id;
  const p = placeOf(id);
  if (p) restorer?.(p);
}
