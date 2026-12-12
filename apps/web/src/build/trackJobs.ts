/**
 * FREEZE and BOUNCE IN PLACE (Windows TrackJobs / freeze::*): render one track on its own, faster than
 * real time, then play the render (FREEZE) or put it on a new SONG audio row and mute the track (BOUNCE IN PLACE).
 */
import { encodeWav } from '@padlab/engine';
import { barBeats, soloCopy, uniqueId, makeTrack, type ArrangeClip, type Song } from '@padlab/model';
import { projectFiles, store } from '../state';
import { renderOffline } from '../render';

let busy = false;
export const isBusy = () => busy;

const safe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Track';
const wav = (buf: AudioBuffer) =>
  encodeWav(
    [buf.getChannelData(0), buf.getChannelData(Math.min(1, buf.numberOfChannels - 1))],
    buf.sampleRate,
    24,
  );
function freePath(base: string) {
  let p = `${base}.wav`;
  for (let k = 2; projectFiles.has(p); k++) p = `${base} ${k}.wav`;
  return p;
}

/** FREEZE: one loop render per Pattern that plays something on this track. */
export async function freezeTrack(trackId: string, say: (m: string) => void) {
  if (busy) return say('Still rendering the last track: wait for it to finish.');
  const song = store.get();
  const t = song.tracks.find((x) => x.id === trackId);
  if (!t) return;
  const blocks = song.blocks
    .map((b, bi) => ({ b, bi }))
    .filter(({ b }) => b.parts.some((p) => p.trackId === trackId && (p.steps.length || p.notes.length)));
  if (!blocks.length) return say(`${t.name} has nothing to play yet: nothing to freeze.`);
  busy = true;
  try {
    const copy = soloCopy(song, trackId, 'freeze');
    const files: string[] = [];
    for (const [k, { b, bi }] of blocks.entries()) {
      say(`Freezing ${t.name}: ${k + 1} / ${blocks.length}`);
      const seconds = ((b.lengthSteps / (b.stepsPerBeat || 4)) * 60) / song.transport.bpm;
      const buf = await renderOffline(copy, { pattern: bi, seconds, tail: 0, mode: 'block' });
      const path = freePath(`freeze/${safe(t.name)} (frozen ${safe(b.name)})`);
      projectFiles.set(path, wav(buf));
      files.push(`${b.id}=${path}`);
    }
    store.edit(`Freeze ${t.name}`, (d) => {
      const x = d.tracks.find((y) => y.id === trackId);
      if (x) x.freeze = { frozenSong: '', frozenBlocks: files.join(';') };
    });
    say(
      `${t.name} is FROZEN: it plays its render (less CPU). Fader, pan, EQ and sends still work; UNFREEZE to change its sound or notes.`,
    );
  } catch (e) {
    say(`Could not render ${t.name}: ${e instanceof Error ? e.message : String(e)}`);
  } finally {
    busy = false;
  }
}

export function unfreezeTrack(trackId: string) {
  const t = store.get().tracks.find((x) => x.id === trackId);
  if (!t?.freeze) return;
  store.edit(`Unfreeze ${t.name}`, (d) => {
    const x = d.tracks.find((y) => y.id === trackId);
    if (x) delete x.freeze;
  });
}

/** BOUNCE IN PLACE: the song as arranged, this track alone, on a new audio row "<track> (audio)" at bar 1. */
export async function bounceInPlace(trackId: string, say: (m: string) => void) {
  if (busy) return say('Still rendering the last track: wait for it to finish.');
  const song = store.get();
  const t = song.tracks.find((x) => x.id === trackId);
  if (!t) return;
  if (!song.arrange.clips.some((c) => c.blockId))
    return say('BOUNCE IN PLACE renders the song: place some Patterns in SONG first.');
  busy = true;
  try {
    say(`Bouncing ${t.name}…`);
    const buf = await renderOffline(soloCopy(song, trackId, 'bounceInPlace'), {
      mode: 'song',
      tail: 2,
      onProgress: (f) => say(`Bouncing ${t.name}: ${Math.round(f * 100)}%`),
    });
    const path = freePath(`audio/${safe(t.name)} (bounced)`);
    projectFiles.set(path, wav(buf));
    const seconds = buf.length / buf.sampleRate;
    store.edit(`Bounce ${t.name} in place`, (d) => {
      const name = `${t.name} (audio)`;
      const tid = uniqueId(
        'a',
        d.tracks.map((x) => x.id),
      );
      const id = uniqueId(
        'A',
        d.arrange.lanes.map((l) => l.id),
      );
      d.tracks.push(makeTrack(tid, name, t.color, { type: 'audio', id: 'audio' }, false));
      d.arrange.lanes.push({ id, name, type: 'audio', trackId: tid });
      const clip: ArrangeClip = {
        laneId: id,
        audio: path,
        startBar: 0,
        lengthBars: Math.max(0.25, (seconds * d.transport.bpm) / (60 * barBeats(d as Song))),
        gainDb: 0,
        fadeIn: 0,
        fadeOut: 0,
        reverse: false,
        trimStart: 0,
        sourceBpm: d.transport.bpm,
      };
      d.arrange.clips.push(clip);
      const x = d.tracks.find((y) => y.id === trackId);
      if (x) x.mute = true;
    });
    say(`${t.name} is bounced to a new audio row in SONG; the track is muted. Ctrl+Z undoes it.`);
  } catch (e) {
    say(`Could not render ${t.name}: ${e instanceof Error ? e.message : String(e)}`);
  } finally {
    busy = false;
  }
}
