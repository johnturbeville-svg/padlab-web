/** ▶ preview in SOUNDS (W15): renders a short phrase offline (the song is not touched) and plays it. */
import { renderOffline } from '../render';
import { ensureEngine } from '../transport';
import { projectFiles } from '../state';
import { previewSong } from './catalog';
import { library } from '../sounds';

let playing: AudioBufferSourceNode | null = null;
const cache = new Map<string, AudioBuffer>();

export function stopPreview() {
  try {
    playing?.stop();
  } catch {
    /* already stopped */
  }
  playing = null;
}

/** Returns false when this item has nothing to preview. */
export async function preview(key: string, onEnd?: () => void): Promise<boolean> {
  stopPreview();
  const engine = await ensureEngine();
  const ctx = engine.context as AudioContext;
  let buf = cache.get(key);
  if (!buf) {
    if (key.startsWith('sample:')) {
      const bytes = projectFiles.get(key.slice(7));
      if (!bytes) return false;
      buf = await ctx.decodeAudioData(bytes.slice().buffer);
    } else {
      const piece = key.startsWith('sampler:') ? library.get(key.slice(8))?.piece : undefined;
      const song = previewSong(key, piece);
      if (!song) return false;
      buf = await renderOffline(song, { pattern: 0, seconds: 4, tail: 1, sampleRate: ctx.sampleRate });
      if (cache.size > 40) cache.clear();
    }
    cache.set(key, buf);
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const g = ctx.createGain();
  g.gain.value = 0.8;
  src.connect(g).connect(ctx.destination);
  src.onended = () => {
    if (playing === src) playing = null;
    onEnd?.();
  };
  src.start();
  playing = src;
  return true;
}
