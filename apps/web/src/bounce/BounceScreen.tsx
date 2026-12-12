import { useMemo, useRef, useState } from 'react';
import { ChromeButton, GlossPanel } from '@padlab/ui-kit';
import { zipSync } from 'fflate';
import { NOTE_NAMES, TARGETS, barBeats, songLength, type FinishState, type Song } from '@padlab/model';
import {
  encodeAiff,
  encodeFlac,
  encodeMp3,
  encodeWav,
  exportSong,
  writeAbleton,
  writeDawProject,
  writeFlp,
  writeMidi,
  writeReaper,
  type Tags,
} from '@padlab/engine';
import { projectFiles, store, useSong } from '../state';
import { matchLoudness, renderOffline } from '../render';
import { googleConnected } from '../vault/google';
import { exportToGoogle } from '../vault/session';

/** EXPORT formats in Windows' order: MP3, WAV, FLAC, AIFF, then project files written next to the mix. */
interface Fmt {
  mp3: { on: boolean; br: number; sr: number };
  wav: { on: boolean; bits: 16 | 24 | 32; sr: number };
  flac: { on: boolean; bits: 16 | 24; sr: number };
  aiff: { on: boolean; bits: 16 | 24; sr: number };
  midi: { on: boolean };
  flp: { on: boolean };
  reaper: { on: boolean };
  als: { on: boolean };
  dawproject: { on: boolean };
}
type AudioKey = 'mp3' | 'wav' | 'flac' | 'aiff';
type ProjectKey = 'midi' | 'flp' | 'reaper' | 'als' | 'dawproject';
const AUDIO: AudioKey[] = ['mp3', 'wav', 'flac', 'aiff'];
const PROJECT: ProjectKey[] = ['midi', 'flp', 'reaper', 'als', 'dawproject'];
const NAMES: Record<keyof Fmt, string> = {
  mp3: 'MP3',
  wav: 'WAV',
  flac: 'FLAC',
  aiff: 'AIFF',
  midi: 'MIDI',
  flp: 'FL Studio',
  reaper: 'REAPER',
  als: 'Ableton Live',
  dawproject: 'DAWproject',
};
const PROJECT_INFO: Record<ProjectKey, { ext: string; mime: string; sub: string }> = {
  midi: {
    ext: 'mid',
    mime: 'audio/midi',
    sub: 'Notes of every track, tempo and Markers (any DAW)',
  },
  flp: {
    ext: 'flp',
    mime: 'application/octet-stream',
    sub: 'An FL Studio project: a channel per track, your Patterns in the playlist, tempo, Markers',
  },
  reaper: {
    ext: 'rpp',
    mime: 'text/plain',
    sub: 'A REAPER project: tracks, notes, tempo, Markers, volume and pan',
  },
  als: {
    ext: 'als',
    mime: 'application/octet-stream',
    sub: 'An Ableton Live 11+ set: MIDI tracks and clips, tempo, Markers, volume, pan, sends',
  },
  dawproject: {
    ext: 'dawproject',
    mime: 'application/zip',
    sub: 'Bitwig, Studio One, Cubase: tracks, notes, tempo, Markers',
  },
};
type Target = NonNullable<FinishState['target']> | 'off';
interface Settings {
  F: Fmt;
  range: 'song' | 'loop';
  what: 'mix' | 'stems';
  target: Target;
}

const DEFAULTS: Settings = {
  F: {
    mp3: { on: true, br: 320, sr: 44100 },
    wav: { on: true, bits: 24, sr: 48000 },
    flac: { on: false, bits: 24, sr: 48000 },
    aiff: { on: false, bits: 24, sr: 48000 },
    midi: { on: false },
    flp: { on: false },
    reaper: { on: false },
    als: { on: false },
    dawproject: { on: false },
  },
  range: 'song',
  what: 'mix',
  target: 'stream',
};
const LATER = ['OGG', 'M4A', 'video'];
const MIME: Record<AudioKey, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  flac: 'audio/flac',
  aiff: 'audio/aiff',
};
const mimeOf = (name: string) => {
  const ext = name.split('.').pop()!.toLowerCase();
  if (ext === 'aif') return MIME.aiff;
  if (ext in MIME) return MIME[ext as AudioKey];
  return ext === 'zip' || ext === 'dawproject'
    ? 'application/zip'
    : ext === 'mid'
      ? 'audio/midi'
      : ext === 'rpp'
        ? 'text/plain'
        : 'application/octet-stream';
};
/** Tracks that make a sound in what is exported: one stem each (muted tracks are left out). */
function stemTracks(song: Song, bi: number) {
  const playing = new Set(
    exportSong(song, bi)
      .tracks.filter((t) => t.notes.length)
      .map((t) => t.t.id),
  );
  for (const l of song.arrange.lanes)
    if (l.type === 'audio' && l.trackId && song.arrange.clips.some((c) => c.laneId === l.id))
      playing.add(l.trackId);
  return song.tracks.filter((t) => playing.has(t.id) && !t.mute);
}
const khz = (sr: number) => `${(sr / 1000).toString().replace(/\.0$/, '')} kHz`;
const mb = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${(b / 1e6).toFixed(1)} MB`);
const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '').trim() || 'PADLAB Song';

interface Done {
  name: string;
  url: string;
  bytes: number;
}

/** EXPORT (W10) — from Bounce.dc.html: get the song out as WAV and MP3, mastered to a target, with tags. */
export function BounceScreen({ blockIndex }: { blockIndex: number }) {
  const song = useSong((s) => s);
  const saved = song.bounce.lastSettings as Partial<Settings>;
  const [S, setS] = useState<Settings>({
    ...DEFAULTS,
    ...saved,
    F: { ...DEFAULTS.F, ...(saved.F ?? {}) },
    what: saved.what ?? 'mix',
    target: saved.target ?? song.finish.target ?? DEFAULTS.target,
  });
  const [edit, setEdit] = useState<AudioKey>('mp3');
  const [busy, setBusy] = useState('');
  const [progress, setProgress] = useState(0);
  const [done, setDone] = useState<Done[]>([]);
  const [cloudMsg, setCloudMsg] = useState('');
  const [err, setErr] = useState('');
  const cancel = useRef(false);

  const set = (patch: Partial<Settings>) => setS((s) => ({ ...s, ...patch }));
  const setF = <K extends keyof Fmt>(k: K, patch: Partial<Fmt[K]>) =>
    setS((s) => ({ ...s, F: { ...s.F, [k]: { ...s.F[k], ...patch } } }));

  const barSecs = (60 / song.transport.bpm) * barBeats(song);
  const loop = song.transport.loop;
  const hasLoop = loop.endBar > loop.startBar;
  const bars = song.arrange.clips.length ? songLength(song) : 0;
  const secs = (S.range === 'loop' && hasLoop ? loop.endBar - loop.startBar : bars || 4) * barSecs + 2;
  const title = safeName(song.meta.title || 'PADLAB Song');
  const tags: Tags = {
    title: song.meta.title || 'PADLAB Song',
    artist: song.meta.artist || undefined,
    bpm: song.transport.bpm,
    key: `${NOTE_NAMES[song.notebook.key.root]}${song.notebook.key.scale === 'minor' ? 'm' : ''}`,
    cover: projectFiles.get('cover.png'),
  };
  const stems = useMemo(() => stemTracks(song, blockIndex), [song, blockIndex]);
  const per = S.what === 'stems' ? Math.max(1, stems.length) : 1;
  const pcm = (f: { bits: number; sr: number }) => f.sr * (f.bits / 8) * 2 * secs * per;
  const audioOut = [
    S.F.mp3.on && {
      k: 'mp3',
      label: `MP3 · ${S.F.mp3.br} kbps · ${khz(S.F.mp3.sr)}`,
      bytes: S.F.mp3.br * 125 * secs * per,
    },
    S.F.wav.on && {
      k: 'wav',
      label: `WAV · ${S.F.wav.bits === 32 ? '32-bit float' : `${S.F.wav.bits}-bit`} · ${khz(S.F.wav.sr)}`,
      bytes: pcm(S.F.wav),
    },
    S.F.flac.on && {
      k: 'flac',
      label: `FLAC · ${S.F.flac.bits}-bit · ${khz(S.F.flac.sr)} · lossless`,
      bytes: pcm(S.F.flac) * 0.6,
    },
    S.F.aiff.on && {
      k: 'aiff',
      label: `AIFF · ${S.F.aiff.bits}-bit · ${khz(S.F.aiff.sr)}`,
      bytes: pcm(S.F.aiff),
    },
  ].filter(Boolean) as { k: AudioKey; label: string; bytes: number }[];
  const outputs = [
    ...audioOut.map((o) =>
      S.what === 'stems' ? { ...o, label: `${o.label} · ${stems.length} stems (zip)` } : o,
    ),
    ...PROJECT.filter((k) => S.F[k].on).map((k) => ({
      k,
      label: `${NAMES[k]} project (.${PROJECT_INFO[k].ext})`,
      bytes: 0,
    })),
  ];
  const ditherNote =
    (S.target === 'off'
      ? 'Mastering is off: files use the MIXER mix as-is.'
      : 'The FINISH chain is applied to the mix.') +
    (S.F.mp3.on || [S.F.wav, S.F.flac, S.F.aiff].some((f) => f.on && f.bits === 16)
      ? ' Dither is added automatically when going to 16-bit or MP3.'
      : '') +
    (S.what === 'stems' ? ' Stems are never mastered: each track as the MIXER plays it.' : '');

  const bounce = async () => {
    setErr('');
    setDone([]);
    cancel.current = false;
    setProgress(0);
    store.edit('Bounce settings', (d) => {
      d.bounce.lastSettings = S as unknown as Record<string, unknown>;
    });
    let s: Song = store.get();
    const files: Done[] = [];
    const add = (name: string, bytes: Uint8Array, mime: string) =>
      files.push({
        name,
        url: URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mime })),
        bytes: bytes.length,
      });
    const suffix = S.range === 'loop' ? ` (bars ${loop.startBar + 1}-${loop.endBar})` : '';
    try {
      // Project files: no render, written next to the mix (Windows).
      for (const k of PROJECT.filter((x) => S.F[x].on)) {
        const info = PROJECT_INFO[k];
        const write: Record<ProjectKey, () => Uint8Array> = {
          midi: () => writeMidi(s, blockIndex),
          flp: () => writeFlp(s, blockIndex),
          reaper: () => new TextEncoder().encode(writeReaper(s, blockIndex)),
          als: () => writeAbleton(s, blockIndex),
          dawproject: () => writeDawProject(s, blockIndex),
        };
        const bytes = write[k]();
        add(`${title}.${info.ext}`, bytes, info.mime);
      }
      const fmts = AUDIO.filter((k) => S.F[k].on);
      if (fmts.length && S.what === 'stems' && !stems.length)
        throw new Error('No track plays anything yet, so there are no stems to export.');
      if (fmts.length) {
        // Mastering (the mix only): reuse FINISH's match if it was for this target, otherwise match first.
        if (S.target === 'off' || S.what === 'stems') s = { ...s, finish: { ...s.finish, master: false } };
        else if (s.finish.target !== S.target || s.finish.gainDb === undefined || !s.finish.master) {
          setBusy('Matching loudness…');
          const tmp: Song = { ...s, finish: { ...s.finish, master: true, target: S.target } };
          const r = await matchLoudness(
            tmp,
            blockIndex,
            (m) => setBusy(m),
            () => cancel.current,
          );
          s = { ...tmp, finish: { ...tmp.finish, gainDb: r.gainDb } };
        }
        const rateOf = (k: AudioKey) => S.F[k].sr;
        const rates = [...new Set(fmts.map(rateOf))];
        // the mix, or one solo render per track (stems), each at every sample rate the formats ask for
        const jobs =
          S.what === 'stems'
            ? stems.map((t, i) => ({
                name: `${String(i + 1).padStart(2, '0')} ${safeName(t.name)}`,
                song: { ...s, tracks: s.tracks.map((x) => ({ ...x, solo: x.id === t.id, mute: false })) },
              }))
            : [{ name: `${title}${suffix}`, song: s }];
        const zipped: Record<string, Uint8Array> = {};
        const steps = jobs.length * (rates.length + fmts.length);
        let step = 0;
        const tick = (f = 0) => setProgress((step + f) / steps);
        for (const [ji, job] of jobs.entries()) {
          const renders = new Map<number, AudioBuffer>();
          for (const sr of rates) {
            setBusy(
              S.what === 'stems'
                ? `Rendering stem ${ji + 1} of ${jobs.length}: ${job.name.slice(3)}…`
                : `Rendering ${khz(sr)}${rates.length > 1 ? ` (${rates.indexOf(sr) + 1} of ${rates.length})` : ''}…`,
            );
            renders.set(
              sr,
              await renderOffline(job.song, {
                pattern: blockIndex,
                sampleRate: sr,
                range: S.range,
                cancelled: () => cancel.current,
                onProgress: tick,
              }),
            );
            step++;
          }
          for (const k of fmts) {
            if (S.what === 'mix') setBusy(`Writing ${NAMES[k]}…`);
            const b = renders.get(rateOf(k))!;
            const chans = [b.getChannelData(0), b.getChannelData(b.numberOfChannels > 1 ? 1 : 0)];
            const bytes =
              k === 'wav'
                ? encodeWav(chans, b.sampleRate, S.F.wav.bits, tags)
                : k === 'mp3'
                  ? await encodeMp3(chans, b.sampleRate, S.F.mp3.br, tags, tick)
                  : k === 'flac'
                    ? await encodeFlac(chans, b.sampleRate, S.F.flac.bits, tags, tick)
                    : encodeAiff(chans, b.sampleRate, S.F.aiff.bits, tags);
            if (cancel.current) throw new Error('Cancelled');
            const ext = k === 'aiff' ? 'aif' : k;
            if (S.what === 'stems') zipped[`${job.name}.${ext}`] = bytes;
            else add(`${job.name}.${ext}`, bytes, MIME[k]);
            step++;
          }
        }
        if (S.what === 'stems') {
          setBusy('Packing the stems…');
          add(`${title}${suffix} stems.zip`, zipSync(zipped, { level: 0 }), 'application/zip');
        }
      }
      setDone(files);
      for (const f of files) {
        const a = document.createElement('a');
        a.href = f.url;
        a.download = f.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      if (m !== 'Cancelled') setErr(m);
    }
    setBusy('');
    setProgress(0);
  };

  const opt = <T extends string | number>(
    label: string,
    vals: [T, string][],
    cur: T,
    pick: (v: T) => void,
  ) => (
    <div className="bopt">
      <span className="plate">{label}</span>
      <div className="row">
        {vals.map(([v, l]) => (
          <ChromeButton key={String(v)} on={cur === v} onClick={() => pick(v)}>
            {l}
          </ChromeButton>
        ))}
      </div>
    </div>
  );
  const preset = (name: string, sub: string, s: Settings, e: 'mp3' | 'wav') => (
    <ChromeButton
      onClick={() => {
        setS(s);
        setEdit(e);
      }}
      data-hint={sub}
    >
      <b>{name}</b>
      <span className="psub">{sub}</span>
    </ChromeButton>
  );

  return (
    <div className="bounce">
      <div className="bcol">
        <GlossPanel title="FORMATS">
          {AUDIO.map((k) => {
            const f = S.F[k],
              ed = edit === k;
            const depth = 'bits' in f ? (f.bits === 32 ? '32-bit float' : `${f.bits}-bit`) : '';
            const summary =
              k === 'mp3'
                ? `${S.F.mp3.br} kbps · ${khz(S.F.mp3.sr)}${S.F.mp3.br === 320 ? ' · highest quality' : ''}`
                : `${depth} · ${khz(f.sr)}${k === 'flac' ? ' · lossless, about half the size' : ''}${'bits' in f && f.bits === 16 && f.sr === 44100 ? ' · CD quality' : ''}`;
            return (
              <div key={k} className={`fmt${ed ? ' ed' : ''}`}>
                <button
                  className={`tick${f.on ? ' on' : ''}`}
                  role="checkbox"
                  aria-checked={f.on}
                  aria-label={NAMES[k]}
                  onClick={() => setF(k, { on: !f.on })}
                >
                  {f.on ? '✓' : ''}
                </button>
                <div className="fi">
                  <b>{NAMES[k]}</b>
                  <span>{summary}</span>
                </div>
                <ChromeButton on={ed} onClick={() => setEdit(k)}>
                  {ed ? 'EDITING' : 'Settings'}
                </ChromeButton>
              </div>
            );
          })}
          {PROJECT.map((k) => (
            <div key={k} className="fmt">
              <button
                className={`tick${S.F[k].on ? ' on' : ''}`}
                role="checkbox"
                aria-checked={S.F[k].on}
                aria-label={NAMES[k]}
                onClick={() => setF(k, { on: !S.F[k].on })}
              >
                {S.F[k].on ? '✓' : ''}
              </button>
              <div className="fi">
                <b>{NAMES[k]}</b>
                <span>{PROJECT_INFO[k].sub}</span>
              </div>
            </div>
          ))}
          <p className="hint">
            Project files are written next to the mix in a moment (no render). Coming later:{' '}
            {LATER.join(', ')}.
          </p>
        </GlossPanel>
        <GlossPanel title={`${NAMES[edit]} SETTINGS`}>
          {edit === 'mp3' ? (
            <>
              {opt(
                'BIT RATE (kbps)',
                [
                  [320, '320'],
                  [256, '256'],
                  [192, '192'],
                  [160, '160'],
                  [128, '128'],
                ],
                S.F.mp3.br,
                (v) => setF('mp3', { br: v }),
              )}
              {opt(
                'SAMPLE RATE (kHz)',
                [
                  [44100, '44.1'],
                  [48000, '48'],
                ],
                S.F.mp3.sr,
                (v) => setF('mp3', { sr: v }),
              )}
              <p className="hint">MP3 tops out at 320 kbps and 48 kHz. 320 is the default.</p>
            </>
          ) : (
            <>
              {opt(
                'BIT DEPTH',
                [
                  [16, '16-bit'],
                  [24, '24-bit'],
                  ...(edit === 'wav' ? ([[32, '32-bit float']] as [number, string][]) : []),
                ],
                S.F[edit].bits,
                (v) => setF(edit, { bits: v as 16 | 24 }),
              )}
              {opt(
                'SAMPLE RATE (kHz)',
                [
                  [44100, '44.1'],
                  [48000, '48'],
                  [96000, '96'],
                ],
                S.F[edit].sr,
                (v) => setF(edit, { sr: v }),
              )}
              <p className="hint">
                {edit === 'flac'
                  ? 'FLAC is lossless: the same sound as WAV in about half the space, with title and artist tags.'
                  : edit === 'aiff'
                    ? 'AIFF is the Mac / Logic Pro twin of WAV.'
                    : '16-bit / 44.1 kHz is classic CD quality. 24-bit keeps the most detail.'}
              </p>
            </>
          )}
        </GlossPanel>
      </div>

      <div className="bcol">
        <GlossPanel title="WHAT">
          <div className="choice2">
            <ChromeButton on={S.range === 'song'} onClick={() => set({ range: 'song' })}>
              <b>Whole Song</b>
              <span className="psub">{bars ? `All ${bars} bars` : 'The current Pattern, twice'}</span>
            </ChromeButton>
            <ChromeButton on={S.range === 'loop'} disabled={!hasLoop} onClick={() => set({ range: 'loop' })}>
              <b>Loop Range</b>
              <span className="psub">
                {hasLoop
                  ? `Bars ${loop.startBar + 1}–${loop.endBar} (set in SONG)`
                  : 'Set a loop in SONG first'}
              </span>
            </ChromeButton>
          </div>
          <div className="choice2">
            <ChromeButton on={S.what === 'mix'} onClick={() => set({ what: 'mix' })}>
              <b>Full Mix</b>
              <span className="psub">One stereo file per format</span>
            </ChromeButton>
            <ChromeButton
              on={S.what === 'stems'}
              onClick={() => set({ what: 'stems' })}
              data-hint="Stems: one file per track that plays (muted tracks left out), each with its MIXER effects, in one zip."
            >
              <b>Stems</b>
              <span className="psub">
                {stems.length} track{stems.length === 1 ? '' : 's'}: a file each per format, zipped
              </span>
            </ChromeButton>
          </div>
        </GlossPanel>
        <GlossPanel title="MASTERING">
          <div className="choice2">
            {(Object.keys(TARGETS) as (keyof typeof TARGETS)[]).map((k) => (
              <ChromeButton key={k} on={S.target === k} onClick={() => set({ target: k })}>
                <b>{TARGETS[k].name}</b>
                <span className="psub">{String(TARGETS[k].lufs).replace('-', '−')} LUFS</span>
              </ChromeButton>
            ))}
            <ChromeButton on={S.target === 'off'} onClick={() => set({ target: 'off' })}>
              <b>No mastering</b>
              <span className="psub">Raw mix from MIXER</span>
            </ChromeButton>
          </div>
          <p className="hint">{ditherNote}</p>
        </GlossPanel>
        <GlossPanel title="QUICK PRESETS">
          <div className="choice2">
            {preset(
              'Share',
              'MP3 320 + WAV 24/48',
              {
                ...S,
                F: { ...S.F, mp3: { on: true, br: 320, sr: 44100 }, wav: { on: true, bits: 24, sr: 48000 } },
              },
              'mp3',
            )}
            {preset(
              'CD Quality',
              'WAV 16-bit / 44.1 kHz',
              { ...S, F: { ...S.F, mp3: { ...S.F.mp3, on: false }, wav: { on: true, bits: 16, sr: 44100 } } },
              'wav',
            )}
            {preset(
              'SoundCloud',
              'WAV 24/48 at −14 LUFS',
              {
                ...S,
                target: 'soundcloud',
                F: { ...S.F, mp3: { ...S.F.mp3, on: false }, wav: { on: true, bits: 24, sr: 48000 } },
              },
              'wav',
            )}
            {preset(
              'Hi-Res',
              'WAV 24-bit / 96 kHz',
              { ...S, F: { ...S.F, mp3: { ...S.F.mp3, on: false }, wav: { on: true, bits: 24, sr: 96000 } } },
              'wav',
            )}
          </div>
        </GlossPanel>
      </div>

      <div className="bcol">
        <GlossPanel title="EXPORT">
          <div className="outlist">
            {outputs.length ? (
              outputs.map((o) => (
                <div key={o.k} className="outrow">
                  <span>{o.label}</span>
                  <b>≈ {mb(o.bytes)}</b>
                </div>
              ))
            ) : (
              <div className="outrow">
                <span>Nothing ticked yet</span>
                <b>—</b>
              </div>
            )}
          </div>
          <p className="hint">
            File name: <b>{title}</b> · tags: title, {tags.artist ? 'artist, ' : ''}key {tags.key},{' '}
            {song.transport.bpm} BPM{tags.cover ? ', cover art' : ''}.
          </p>
          <p className="hint">
            Saves to this device (your Downloads folder). With Google Drive connected, SAVE TO GOOGLE DRIVE
            appears afterwards.
          </p>
          {busy ? (
            <>
              <div
                className="bprog"
                role="progressbar"
                aria-valuenow={Math.round(progress * 100)}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Bounce progress"
              >
                <span style={{ width: `${Math.round(progress * 100)}%` }} />
                <b>
                  {busy}
                  {progress > 0 ? ` ${Math.round(progress * 100)}%` : ''}
                </b>
              </div>
              <ChromeButton
                onClick={() => {
                  cancel.current = true;
                }}
                data-testid="cancel"
              >
                CANCEL
              </ChromeButton>
            </>
          ) : (
            <ChromeButton
              className="go big"
              disabled={!outputs.length}
              onClick={() => void bounce()}
              data-testid="bounce"
              data-hint="Renders the song faster than real time and saves the files."
            >
              EXPORT
            </ChromeButton>
          )}
          {err && (
            <p className="hint warn" role="alert">
              {err}
            </p>
          )}
          {done.length > 0 && (
            <div className="donelist" data-testid="done">
              <span className="plate">SAVED</span>
              {done.map((d) => (
                <a key={d.name} href={d.url} download={d.name} className="dl">
                  {d.name} · {mb(d.bytes)}
                </a>
              ))}
              {googleConnected() && (
                <ChromeButton
                  onClick={() => {
                    const folder = song.finish.master ? 'Masters' : 'Mixes';
                    setCloudMsg('Uploading to Google Drive…');
                    void Promise.all(
                      done.map(async (d) =>
                        exportToGoogle(
                          folder,
                          d.name,
                          new Uint8Array(await (await fetch(d.url)).arrayBuffer()),
                          mimeOf(d.name),
                        ),
                      ),
                    ).then(
                      (fs) =>
                        setCloudMsg(
                          `Saved ${fs.map((f) => f.name).join(' and ')} to PADLAB/${folder} in Google Drive.`,
                        ),
                      () => setCloudMsg('Could not reach Google Drive. The files are still on this device.'),
                    );
                  }}
                  data-hint="Put these files in PADLAB/Mixes (or Masters, when FINISH mastering is on) in Google Drive."
                >
                  SAVE TO GOOGLE DRIVE
                </ChromeButton>
              )}
              {cloudMsg && <p className="hint">{cloudMsg}</p>}
            </div>
          )}
        </GlossPanel>
      </div>
    </div>
  );
}
