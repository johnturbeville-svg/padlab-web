/** CONSOLE defaults and helpers (W08). */
import type { ConsoleState, Song, Track } from './types';

export const defaultReturns = (): NonNullable<ConsoleState['returns']> => ({
  A: { effect: 'reverb', preset: 'Vocal Plate', level: 0, pan: 0 },
  B: { effect: 'delay', preset: 'Tempo 1/8 dot', level: -3, pan: 0 },
});
export const defaultMaster = (): NonNullable<ConsoleState['master']> => ({
  fader: 0,
  eqLow: 0,
  eqHigh: 0,
  width: 1,
  balance: 0,
  inserts: [],
});
export const defaultDrums = (): NonNullable<ConsoleState['drums']> => ({ fader: 0, inserts: [] });

/** Kit pieces and GM percussion go to the drums bus unless the song says otherwise. */
export const routeOf = (t: Track): 'master' | 'drums' =>
  t.route ?? (t.kitId || t.instrument.id === 'gm-perc' ? 'drums' : 'master');

/** Fills CONSOLE fields older songs don't have (in place, on a draft or a fresh copy). */
export function ensureConsole(song: Song) {
  const c = song.console;
  c.returns ??= defaultReturns();
  c.master ??= defaultMaster();
  c.drums ??= defaultDrums();
}

/** Fader law used on the CONSOLE (from the Mixer mockup): position 0–100, 75 = 0 dB, 100 = +5 dB. */
export const faderPos = (db: number) =>
  db <= -100 ? 0 : Math.max(0, Math.min(100, 75 * Math.pow(10, db / 40)));
export const faderDb = (pos: number) => (pos <= 0.5 ? -120 : 40 * Math.log10(pos / 75));
