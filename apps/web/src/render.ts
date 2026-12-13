import { createEngine, integratedLufs, truePeakDb } from '@padlab/engine';
import { TARGETS, barBeats, blockBars, songLength, type Song } from '@padlab/model';
import { getEngine } from './transport';
import { audioSlotFor, loadSongAudio, loadSongInstruments, resolverFor } from './sounds';

/**
 * Renders a song faster than real time through the same engine (an OfflineAudioContext with its own
 * worklet): used by FINISH to measure loudness and by EXPORT to export.
 * Plays the arrangement if the song has one, otherwise loops the given Pattern for at least 8 seconds.
 */
export interface RenderOptions {
  listen?: 'A' | 'B';
  pattern?: number;
  /** Seconds of tail after the last bar (reverb and delay ring-out). */
  tail?: number;
  sampleRate?: number;
  /** Bounce only the loop range from the SONG screen. */
  range?: 'song' | 'loop';
  onProgress?: (fraction: number) => void;
  /** Checked as rendering goes; returning true stops the render (the promise rejects with "Cancelled"). */
  cancelled?: () => boolean;
  /** Render exactly this many seconds (before the tail) — SOUNDS previews. */
  seconds?: number;
  /** 'block' loops the Pattern even when the song has an arrangement (FREEZE renders). */
  mode?: 'block' | 'song';
}

export async function renderOffline(song: Song, opts: RenderOptions = {}): Promise<AudioBuffer> {
  const sr = opts.sampleRate ?? getEngine()?.context.sampleRate ?? 48000;
  const barSecs = (60 / song.transport.bpm) * barBeats(song);
  const hasSong = opts.mode ? opts.mode === 'song' : song.arrange.clips.length > 0;
  const bi = Math.min(opts.pattern ?? 0, song.blocks.length - 1);
  const loop = song.transport.loop;
  const useLoop = opts.range === 'loop' && loop.endBar > loop.startBar;
  const seconds =
    opts.seconds ??
    (useLoop
      ? (loop.endBar - loop.startBar) * barSecs
      : hasSong
        ? songLength(song) * barSecs
        : Math.max(8, 2 * blockBars(song, song.blocks[bi]!) * barSecs));
  const total = seconds + (opts.tail ?? 2);
  const ctx = new OfflineAudioContext(2, Math.ceil(total * sr), sr);
  const e = await createEngine(undefined, ctx);
  // this song's sounds, not the open song's: a SOUNDS preview renders a sound the song may not use yet
  await loadSongInstruments(e, () => {}, song);
  await loadSongAudio(e, () => {}, song);
  e.setSong(song, { resolve: resolverFor(e), audioSlot: audioSlotFor(e), listen: opts.listen });
  e.setMetronome(false);
  e.setLoop(false, 0, 0);
  e.play({
    mode: hasSong || useLoop ? 'song' : 'block',
    block: bi,
    startTick: useLoop ? loop.startBar * barBeats(song) * 960 : 0,
  });
  await e.flush();
  // Progress and cancel: the render pauses every ~half second of audio, reports, and carries on (or stops for good).
  return new Promise<AudioBuffer>((resolve, reject) => {
    if (opts.onProgress || opts.cancelled) {
      const step = Math.max(0.5, total / 100);
      for (let t = step; t < total - 0.01; t += step) {
        const at = t;
        void ctx.suspend((Math.round((at * sr) / 128) * 128) / sr).then(() => {
          if (opts.cancelled?.()) {
            reject(new Error('Cancelled'));
            return;
          } // left suspended: no more CPU spent
          opts.onProgress?.(at / total);
          void ctx.resume();
        });
      }
    }
    ctx.startRendering().then((b) => {
      opts.onProgress?.(1);
      resolve(b);
    }, reject);
  });
}

export interface Measure {
  lufs: number;
  truePeak: number;
}
export function measure(buf: AudioBuffer): Measure {
  const ch = [buf.getChannelData(0), buf.getChannelData(buf.numberOfChannels > 1 ? 1 : 0)];
  return { lufs: integratedLufs(ch, buf.sampleRate), truePeak: truePeakDb(ch) };
}

/**
 * ANALYZE & MATCH: finds the gain into the FINISH limiter that lands the song on its loudness target
 * (a few renders, since the limiter takes some loudness back), then measures the original mix for a fair A/B.
 */
export async function matchLoudness(
  song: Song,
  pattern: number,
  onStep: (msg: string) => void,
  cancelled?: () => boolean,
) {
  const target = TARGETS[song.finish.target ?? 'stream'];
  const withGain = (g: number): Song => ({ ...song, finish: { ...song.finish, master: true, gainDb: g } });
  let gain = 0,
    m: Measure = { lufs: -Infinity, truePeak: -Infinity };
  for (let pass = 1; pass <= 4; pass++) {
    onStep(`Listening… pass ${pass}`);
    m = measure(await renderOffline(withGain(gain), { pattern, cancelled }));
    if (!Number.isFinite(m.lufs)) throw new Error('The song is silent, so there is nothing to measure.');
    const miss = target.lufs - m.lufs;
    if (Math.abs(miss) < 0.4) break;
    gain = Math.max(-24, Math.min(24, gain + miss));
  }
  onStep('Measuring the original mix for A/B…');
  const a = song.finish.original
    ? measure(
        await renderOffline(
          { ...song, finish: { ...song.finish, matchDb: 0 } },
          { listen: 'A', pattern, cancelled },
        ),
      )
    : m;
  return {
    gainDb: Math.round(gain * 10) / 10,
    lufs: m.lufs,
    truePeak: m.truePeak,
    matchDb: Number.isFinite(a.lufs) ? Math.round((m.lufs - a.lufs) * 10) / 10 : 0,
  };
}
