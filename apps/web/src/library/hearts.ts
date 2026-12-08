/**
 * Hearts (♥) — global favourites (W15). Kept in the song (so they travel with it and sync through VAULT)
 * and in this browser's profile (so they show in every song). LIBRARY's ♥ Hearted shows both.
 */
import { useSyncExternalStore } from 'react';
import { allHearts, toggleHeartIn } from '@padlab/model';
import { store } from '../state';

const KEY = 'padlab.hearts';
let profile: string[] = (() => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
})();
let version = 0;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  const off = store.subscribe(l);
  return () => {
    listeners.delete(l);
    off();
  };
};

let cache: { v: number; rev: number; set: Set<string> } | null = null;
function snapshot(): Set<string> {
  if (!cache || cache.v !== version || cache.rev !== store.revision)
    cache = { v: version, rev: store.revision, set: new Set(allHearts(store.get().hearts, profile)) };
  return cache.set;
}

/** Every hearted key (song + this browser). */
export const useHearts = (): Set<string> => useSyncExternalStore(subscribe, snapshot);
export const isHearted = (key: string) => snapshot().has(key);

/** Heart or unheart anything: "gm:34", "sampler:violins", "kit:2", "preset:reverb:Vocal Plate"… */
export function setHeart(key: string, on: boolean, what: string) {
  profile = toggleHeartIn(profile, key, on);
  try {
    localStorage.setItem(KEY, JSON.stringify(profile));
  } catch {
    /* private mode: the song still keeps it */
  }
  version++;
  store.edit(on ? `Heart ${what}` : `Remove heart from ${what}`, (d) => {
    d.hearts = toggleHeartIn(d.hearts, key, on);
  });
  listeners.forEach((l) => l());
}
