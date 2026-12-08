import { useRef, useState } from 'react';
import { ChromeButton, GlossPanel } from '@padlab/ui-kit';
import { NOTE_NAMES, TARGETS, barBeats, songLength, type FinishState, type Song } from '@padlab/model';
import { encodeMp3, encodeWav, type Tags } from '@padlab/engine';
import { projectFiles, store, useSong } from '../state';
import { matchLoudness, renderOffline } from '../render';
import { googleConnected } from '../vault/google';
import { exportToGoogle } from '../vault/session';

/** v1 formats (native M10). The rest of the mockup's list arrives in W16. */
interface Fmt {
  mp3: { on: boolean; br: number; sr: number };
  wav: { on: boolean; bits: 16 | 24 | 32; sr: number };
}
type Target = NonNullable<FinishState['target']> | 'off';
interface Settings {
  F: Fmt;
  range: 'song' | 'loop';
  target: Target;
}

const DEFAULTS: Settings = {
  F: { mp3: { on: true, br: 320, sr: 44100 }, wav: { on: true, bits: 24, sr: 48000 } },
  range: 'song',
  target: 'stream',
};
const LATER = ['FLAC', 'AIFF', 'OGG', 'M4A', 'MKV video', 'MIDI', 'FL Studio', 'DAWproject'];
const khz = (sr: number) => `${(sr / 1000).toString().replace(/\.0$/, '')} kHz`;
const mb = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${(b / 1e6).toFixed(1)} MB`);
const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '').trim() || 'PADLAB Song';

interface Done {
  name: string;
  url: string;
  bytes: number;
}

/** BOUNCE (W10) — from Bounce.dc.html: get the song out as WAV and MP3, mastered to a target, with tags. */
export function BounceScreen({ blockIndex }: { blockIndex: number }) {
  const song = useSong((s) => s);
  const saved = song.bounce.lastSettings as Partial<Settings>;
  const [S, setS] = useState<Settings>({
    ...DEFAULTS,
    ...saved,
    F: { ...DEFAULTS.F, ...(saved.F ?? {}) },
    target: saved.target ?? song.finish.target ?? DEFAULTS.target,
  });
  const [edit, setEdit] = useState<'mp3' | 'wav'>('mp3');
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
  const outputs = [
    S.F.mp3.on && {
      k: 'mp3',
      label: `MP3 · ${S.F.mp3.br} kbps · ${khz(S.F.mp3.sr)}`,
      bytes: S.F.mp3.br * 125 * secs,
    },
    S.F.wav.on && {
      k: 'wav',
      label: `WAV · ${S.F.wav.bits === 32 ? '32-bit float' : `${S.F.wav.bits}-bit`} · ${khz(S.F.wav.sr)}`,
      bytes: S.F.wav.sr * (S.F.wav.bits / 8) * 2 * secs,
    },
  ].filter(Boolean) as { k: string; label: string; bytes: number }[];
  const ditherNote =
    (S.target === 'off'
      ? 'Mastering is off: files use the CONSOLE mix as-is.'
      : 'The FINISH chain is applied to the mix.') +
    (S.F.mp3.on || (S.F.wav.on && S.F.wav.bits === 16)
      ? ' Dither is added automatically when going to 16-bit or MP3.'
      : '');

  const bounce = async () => {
    setErr('');
    setDone([]);
    cancel.current = false;
    setProgress(0);
    store.edit('Bounce settings', (d) => {
      d.bounce.lastSettings = S as unknown as Record<string, unknown>;
    });
    let s: Song = store.get();
    try {
      // Mastering: reuse FINISH's match if it was for this target, otherwise match first.
      if (S.target === 'off') s = { ...s, finish: { ...s.finish, master: false } };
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
      const rates = [...new Set(outputs.map((o) => (o.k === 'mp3' ? S.F.mp3.sr : S.F.wav.sr)))];
      const renders = new Map<number, AudioBuffer>();
      for (const [i, sr] of rates.entries()) {
        setBusy(`Rendering ${khz(sr)}${rates.length > 1 ? ` (${i + 1} of ${rates.length})` : ''}…`);
        renders.set(
          sr,
          await renderOffline(s, {
            pattern: blockIndex,
            sampleRate: sr,
            range: S.range,
            cancelled: () => cancel.current,
            onProgress: (f) => setProgress((i + f) / (rates.length + (S.F.mp3.on ? 0.5 : 0))),
          }),
        );
      }
      const files: Done[] = [];
      const chans = (b: AudioBuffer) => [
        b.getChannelData(0),
        b.getChannelData(b.numberOfChannels > 1 ? 1 : 0),
      ];
      const suffix = S.range === 'loop' ? ` (bars ${loop.startBar + 1}-${loop.endBar})` : '';
      if (S.F.wav.on) {
        setBusy('Writing WAV…');
        const b = renders.get(S.F.wav.sr)!;
        const w = encodeWav(chans(b), b.sampleRate, S.F.wav.bits, tags);
        files.push({
          name: `${title}${suffix}.wav`,
          url: URL.createObjectURL(new Blob([w as Uint8Array<ArrayBuffer>], { type: 'audio/wav' })),
          bytes: w.length,
        });
      }
      if (S.F.mp3.on) {
        setBusy('Encoding MP3…');
        const b = renders.get(S.F.mp3.sr)!;
        const m = await encodeMp3(chans(b), b.sampleRate, S.F.mp3.br, tags, (f) =>
          setProgress((rates.length + f * 0.5) / (rates.length + 0.5)),
        );
        if (cancel.current) throw new Error('Cancelled');
        files.push({
          name: `${title}${suffix}.mp3`,
          url: URL.createObjectURL(new Blob([m as Uint8Array<ArrayBuffer>], { type: 'audio/mpeg' })),
          bytes: m.length,
        });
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
          {(['mp3', 'wav'] as const).map((k) => {
            const f = S.F[k],
              ed = edit === k;
            const summary =
              k === 'mp3'
                ? `${S.F.mp3.br} kbps · ${khz(S.F.mp3.sr)}${S.F.mp3.br === 320 ? ' · highest quality' : ''}`
                : `${S.F.wav.bits === 32 ? '32-bit float' : `${S.F.wav.bits}-bit`} · ${khz(S.F.wav.sr)}${S.F.wav.bits === 16 && S.F.wav.sr === 44100 ? ' · CD quality' : ''}`;
            return (
              <div key={k} className={`fmt${ed ? ' ed' : ''}`}>
                <button
                  className={`tick${f.on ? ' on' : ''}`}
                  role="checkbox"
                  aria-checked={f.on}
                  aria-label={k.toUpperCase()}
                  onClick={() => setF(k, { on: !f.on })}
                >
                  {f.on ? '✓' : ''}
                </button>
                <div className="fi">
                  <b>{k.toUpperCase()}</b>
                  <span>{summary}</span>
                </div>
                <ChromeButton on={ed} onClick={() => setEdit(k)}>
                  {ed ? 'EDITING' : 'Settings'}
                </ChromeButton>
              </div>
            );
          })}
          <p className="hint">Coming later: {LATER.join(', ')}.</p>
        </GlossPanel>
        <GlossPanel title={`${edit.toUpperCase()} SETTINGS`}>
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
                  [32, '32-bit float'],
                ],
                S.F.wav.bits,
                (v) => setF('wav', { bits: v }),
              )}
              {opt(
                'SAMPLE RATE (kHz)',
                [
                  [44100, '44.1'],
                  [48000, '48'],
                  [96000, '96'],
                ],
                S.F.wav.sr,
                (v) => setF('wav', { sr: v }),
              )}
              <p className="hint">16-bit / 44.1 kHz is classic CD quality. 24-bit keeps the most detail.</p>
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
          <p className="hint">Full Mix: one stereo file per format. Stems and Each Pattern come later.</p>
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
              <span className="psub">Raw mix from CONSOLE</span>
            </ChromeButton>
          </div>
          <p className="hint">{ditherNote}</p>
        </GlossPanel>
        <GlossPanel title="QUICK PRESETS">
          <div className="choice2">
            {preset(
              'Share',
              'MP3 320 + WAV 24/48',
              { ...S, F: { mp3: { on: true, br: 320, sr: 44100 }, wav: { on: true, bits: 24, sr: 48000 } } },
              'mp3',
            )}
            {preset(
              'CD Quality',
              'WAV 16-bit / 44.1 kHz',
              { ...S, F: { mp3: { ...S.F.mp3, on: false }, wav: { on: true, bits: 16, sr: 44100 } } },
              'wav',
            )}
            {preset(
              'SoundCloud',
              'WAV 24/48 at −14 LUFS',
              {
                ...S,
                target: 'soundcloud',
                F: { mp3: { ...S.F.mp3, on: false }, wav: { on: true, bits: 24, sr: 48000 } },
              },
              'wav',
            )}
            {preset(
              'Hi-Res',
              'WAV 24-bit / 96 kHz',
              { ...S, F: { mp3: { ...S.F.mp3, on: false }, wav: { on: true, bits: 24, sr: 96000 } } },
              'wav',
            )}
          </div>
        </GlossPanel>
      </div>

      <div className="bcol">
        <GlossPanel title="BOUNCE">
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
            Saves to this device (your Downloads folder). Saving to VAULT arrives with W11.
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
              BOUNCE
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
                          d.name.endsWith('.mp3') ? 'audio/mpeg' : 'audio/wav',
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
