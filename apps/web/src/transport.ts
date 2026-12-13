import { useEffect, useState } from 'react';
import { buildSnapshot, createEngine, type Engine, type EngineStatus } from '@padlab/engine';
import { store } from './state';
import { audioSlotFor, loadSongAudio, loadSongInstruments, resolverFor, setLiveEngine } from './sounds';
import { onKitSamples } from './kitSamples';

/**
 * The one audio engine for the app (W03). It starts on the first PLAY or pad tap (browsers only allow
 * audio after a user gesture) and then follows every song change.
 */
let engine: Engine | null = null;
let starting: Promise<Engine> | null = null;
const listeners = new Set<() => void>();
let lastError = '';

export const getEngine = () => engine;
/** Where SONG playback starts (tap the bar ruler on SONG), in ticks. */
export const songCursor = { tick: 0 };

/** FINISH A/B: 'A' plays the pre-AutoMix mix, unmastered and level-matched. A listening aid, not a song edit. */
let listenMode: 'A' | 'B' = 'B';
let resync: (() => void) | null = null;
export const getListen = () => listenMode;
export function setListen(m: 'A' | 'B') {
  listenMode = m;
  resync?.();
  listeners.forEach((l) => l());
}
export const engineError = () => lastError;

export function ensureEngine(): Promise<Engine> {
  if (engine) return Promise.resolve(engine);
  if (!starting) {
    starting = createEngine()
      .then(async (e) => {
        setLiveEngine(e);
        e.onError((m) => {
          lastError = m;
          listeners.forEach((l) => l());
        });
        const sync = () => {
          const s = store.get();
          e.setSong(s, { resolve: resolverFor(e), audioSlot: audioSlotFor(e), listen: listenMode });
          e.setMetronome(s.transport.metronome);
          // PUNCH: record only inside the loop range and play straight through it (Windows).
          e.setLoop(
            s.transport.loop.on && !s.transport.loop.punch,
            s.transport.loop.startBar,
            s.transport.loop.endBar,
          );
        };
        resync = sync;
        sync();
        // Download the library instruments the song uses (then re-send the song so they play).
        const fetchSounds = () => {
          void loadSongAudio(e, sync);
          return loadSongInstruments(e, sync);
        };
        const firstSounds = fetchSounds();
        // a Kit Samples folder chosen, read or forgotten: load its pieces (or go back to the built-in kits)
        onKitSamples(() => {
          void fetchSounds();
          sync();
        });
        // Coalesce bursts of edits (e.g. a knob drag) into one snapshot per frame.
        let queued = false;
        store.subscribe(() => {
          if (!queued) {
            queued = true;
            requestAnimationFrame(() => {
              queued = false;
              sync();
              void fetchSounds();
            });
          }
        });
        // The first hit plays the real sound, not a stand-in that then changes (John 2026-12-13): the engine is handed
        // out once the song's sounds are in it. START already decoded them, so this is short; a slow download stops
        // holding things up after 3 s and the stand-ins fill in as before.
        await Promise.race([firstSounds, new Promise((r) => setTimeout(r, 3000))]);
        engine = e;
        listeners.forEach((l) => l());
        return e;
      })
      .catch((err) => {
        starting = null;
        lastError = err instanceof Error ? err.message : String(err);
        listeners.forEach((l) => l());
        throw err;
      });
  }
  return starting;
}

/** Re-renders when the engine starts or reports an error. */
export function useEngine(): Engine | null {
  const [, bump] = useState(0);
  useEffect(() => {
    const l = () => bump((n) => n + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  return engine;
}

/** Engine status read once per screen refresh, driven by the audio clock (never a UI timer). */
export function useEngineStatus(): EngineStatus | null {
  const e = useEngine();
  const [status, setStatus] = useState<EngineStatus | null>(null);
  useEffect(() => {
    if (!e) return;
    let raf = 0;
    const tick = () => {
      setStatus(e.status());
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [e]);
  return status;
}

const COUNT_IN_KEY = 'padlab.countIn';
export function readCountIn(): boolean {
  try {
    return localStorage.getItem(COUNT_IN_KEY) === '1';
  } catch {
    return false;
  }
}
export function writeCountIn(on: boolean) {
  try {
    localStorage.setItem(COUNT_IN_KEY, on ? '1' : '0');
  } catch {
    /* private mode */
  }
}

// Debug handle for tests and troubleshooting: open the app with ?debug to use window.padlab in the console.
if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug')) {
  (globalThis as unknown as { padlab: unknown }).padlab = {
    /** The engine snapshot of the current song, as bytes (for null tests against a block-by-block render). */
    snapshot: (sampleRate = 48000) => Array.from(new Uint8Array(buildSnapshot(store.get(), { sampleRate }))),
    getEngine,
    store,
    engineError,
    /** The engine slot track i plays from (a library or Kit Samples instrument), if any. */
    resolve: (i: number) => {
      const e = getEngine(),
        t = store.get().tracks[i];
      return e && t ? resolverFor(e)(t.instrument) : undefined;
    },
    audioSlot: (p: string) => {
      const e = getEngine();
      return e ? audioSlotFor(e)(p) : undefined;
    },
  };
}
