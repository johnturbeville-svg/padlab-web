import { useEffect, useState, type CSSProperties } from 'react';
import { ChromeButton, GlossPanel, Nameplate, useHint } from '@padlab/ui-kit';
import {
  MODE_1989,
  MOOD_TEMPLATES,
  STYLE_TEMPLATES,
  demoSong,
  songFromTemplate,
  type Song,
  type Template,
} from '@padlab/model';
import { RecentTiles, useRecent } from '../vault/VaultScreen';
import {
  chooseFile,
  describeOpenError,
  loadSong,
  newSongLoaded,
  openBytes,
  openFromDevice,
  openFromGoogle,
  openRecentDevice,
  restoreCurrentFile,
  type OpenResult,
} from '../vault/session';
import { installApp, usePwa } from './pwa';
import { openReport } from '../vault/files';

const PAD_COLORS = ['#FF6A3D', '#FFB020', '#FFE45C', '#22D3A6', '#3AA0FF', '#8B6CFF', '#FF5FA2', '#7CE0FF'];
const SHOW_KEY = 'padlab.showStart';
const TEMPLATE_KEY = 'padlab.template';

export const startAtLaunch = () => {
  try {
    return localStorage.getItem(SHOW_KEY) !== '0';
  } catch {
    return true;
  }
};
const setStartAtLaunch = (on: boolean) => {
  try {
    localStorage.setItem(SHOW_KEY, on ? '1' : '0');
  } catch {
    /* private mode */
  }
};
const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Power-up (~2 s, skippable, skipped when Windows "reduce animations" is on): the chrome nameplate drops in,
 * a light glint crosses the VR.FX man and the 32 pads chase diagonally in track colours.
 */
export function PowerUp({ onDone }: { onDone: () => void }) {
  useEffect(() => {
    if (reduceMotion()) return onDone();
    const t = setTimeout(onDone, 2100);
    const skip = () => onDone();
    window.addEventListener('keydown', skip);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', skip);
    };
  }, [onDone]);
  return (
    <div className="powerup" onPointerDown={onDone} role="presentation" data-testid="powerup">
      <div className="pu-plate">
        <Nameplate />
      </div>
      <div className="pu-badge">
        <img src="/brand/vrfx-man.png" alt="VR.FX" />
        <span className="pu-glint" />
      </div>
      <div className="pu-pads" aria-hidden="true">
        {Array.from({ length: 32 }, (_, i) => {
          const r = Math.floor(i / 8),
            c = i % 8;
          return (
            <span
              key={i}
              className="pu-pad"
              style={{ '--c': PAD_COLORS[c], '--d': `${(r + c) * 70 + 500}ms` } as CSSProperties}
            />
          );
        })}
      </div>
      <p className="pu-skip">Tap or press any key to skip</p>
    </div>
  );
}

type Tab = 'Styles' | 'Moods' | '1989';

/** START (W13) — from Start.dc.html: new song from a template, open, import, demo, recent songs. */
export function StartScreen({
  onDone,
  recovery,
}: {
  /** Leave START for a screen. */
  onDone: (screen: 'build' | 'arrange' | 'vault') => void;
  recovery: { song: Song; files: Record<string, Uint8Array>; title: string; savedAt: string } | null;
}) {
  const { say } = useHint();
  const pwa = usePwa();
  const recent = useRecent();
  const [tab, setTab] = useState<Tab>('Styles');
  const [pick, setPick] = useState<string>(() => {
    try {
      return localStorage.getItem(TEMPLATE_KEY) ?? 'style:Pop';
    } catch {
      return 'style:Pop';
    }
  });
  const [showAtLaunch, setShow] = useState(startAtLaunch());
  const [err, setErr] = useState('');
  const list: Template[] =
    tab === 'Styles' ? STYLE_TEMPLATES : tab === 'Moods' ? MOOD_TEMPLATES : [MODE_1989];
  const chosen =
    [...STYLE_TEMPLATES, ...MOOD_TEMPLATES, MODE_1989].find((t) => t.id === pick) ?? STYLE_TEMPLATES[0]!;

  const choose = (t: Template) => {
    setPick(t.id);
    try {
      localStorage.setItem(TEMPLATE_KEY, t.id);
    } catch {
      /* fine */
    }
  };
  const after = (r: OpenResult | null, screen: 'build' | 'arrange' = 'build') => {
    if (!r) return;
    if (r.imported) openReport(r.title, r.notes);
    say(`Opened “${r.title}”.${!r.imported && r.notes.length ? ' ' + r.notes.join(' ') : ''}`);
    onDone(screen);
  };
  const guard = async (fn: () => Promise<void>) => {
    setErr('');
    try {
      await fn();
    } catch (e) {
      const m = describeOpenError(e);
      setErr(m);
      say(m);
    }
  };

  return (
    <div className="start">
      <GlossPanel title="NEW SONG">
        <div className="row">
          {(['Styles', 'Moods', '1989'] as Tab[]).map((t) => (
            <ChromeButton
              key={t}
              on={tab === t}
              onClick={() => {
                setTab(t);
                if (t === '1989') choose(MODE_1989);
              }}
            >
              {t === '1989' ? '1989 MODE' : t.toUpperCase()}
            </ChromeButton>
          ))}
        </div>
        <div className={`tpl-grid${tab === '1989' ? ' one' : ''}`} role="radiogroup" aria-label="Templates">
          {list.map((t) => (
            <button
              key={t.id}
              role="radio"
              aria-checked={pick === t.id}
              className={`tpl${pick === t.id ? ' on' : ''}${t.id === '1989' ? ' t1989' : ''}`}
              onClick={() => choose(t)}
              onDoubleClick={() => {
                choose(t);
                newSongLoaded(songFromTemplate(t));
                onDone('build');
              }}
              data-hint={t.desc}
            >
              <b>{t.name}</b>
              <span>{t.desc}</span>
            </button>
          ))}
        </div>
        <div className="row start-go">
          <ChromeButton
            className="go big"
            data-testid="new-song"
            onClick={() => {
              newSongLoaded(songFromTemplate(chosen));
              say(
                `New ${chosen.name} song: ${chosen.bpm} BPM, ${['Acoustic', '808', 'Latin', 'Brush'][chosen.kit - 1]} kit, ${chosen.mixStyle} AutoMix style.`,
              );
              onDone('build');
            }}
          >
            NEW SONG · {chosen.name.toUpperCase()}
          </ChromeButton>
          <span className="hint" style={{ margin: 0 }}>
            {chosen.desc}
          </span>
        </div>
      </GlossPanel>

      <div className="start-side">
        {recovery && (
          <GlossPanel title="PICK UP WHERE YOU LEFT OFF?">
            <p className="hint" style={{ marginTop: 0 }}>
              “{recovery.title}” was autosaved
              {recovery.savedAt
                ? ` at ${new Date(recovery.savedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`
                : ''}
              .
            </p>
            <ChromeButton
              className="go big"
              onClick={() => {
                loadSong(recovery, { fileName: '', where: 'new' });
                void restoreCurrentFile();
                say(`Opened “${recovery.title}”.`);
                onDone('build');
              }}
            >
              CONTINUE THIS SONG
            </ChromeButton>
          </GlossPanel>
        )}
        <GlossPanel title="OPEN">
          <div className="start-open">
            <ChromeButton
              className="big"
              onClick={() => void guard(async () => after(await openFromDevice()))}
            >
              OPEN A SONG…
            </ChromeButton>
            <ChromeButton
              className="big"
              onClick={() => onDone('vault')}
              data-hint="Open songs from Google Drive in CLOUD."
            >
              OPEN FROM CLOUD
            </ChromeButton>
            <ChromeButton
              className="big"
              onClick={() =>
                void guard(async () => {
                  const f = await chooseFile('.mid,.midi,.wrk,.flp,.dawproject,.als,.rpp');
                  if (f) after(openBytes(f.name, new Uint8Array(await f.arrayBuffer())), 'arrange');
                })
              }
              data-hint="A new song from a MIDI, Cakewalk (.wrk), FL Studio, Ableton, REAPER or DAWproject file: drums go to kit tracks, the rest to stand-in instruments, Patterns laid out in SONG."
            >
              IMPORT A PROJECT…
            </ChromeButton>
            <ChromeButton
              className="big"
              onClick={() => {
                newSongLoaded(demoSong());
                say('Opened the demo song. Press PLAY with SONG mode on to hear it all.');
                onDone('arrange');
              }}
            >
              DEMO SONG
            </ChromeButton>
          </div>
          <p className="hint">FL Studio (.flp) and Cakewalk (.WRK) import come in a later update.</p>
          {err && <p className="hint warn">{err}</p>}
        </GlossPanel>
        <GlossPanel title="RECENT SONGS">
          {recent.length ? (
            <RecentTiles
              list={recent.slice(0, 8)}
              onOpen={(r) =>
                void guard(async () => {
                  if (r.where === 'google' && r.link)
                    return after(await openFromGoogle(r.link.fileId, r.fileName));
                  if (!r.handle) return void say('That song was downloaded. Use OPEN A SONG… to pick it.');
                  after(await openRecentDevice(r));
                })
              }
            />
          ) : (
            <p className="hint" style={{ marginTop: 0 }}>
              Songs you open or save show up here, with the device they were saved on.
            </p>
          )}
        </GlossPanel>
        <div className="row">
          <ChromeButton
            on={showAtLaunch}
            onClick={() => {
              setStartAtLaunch(!showAtLaunch);
              setShow(!showAtLaunch);
            }}
            data-hint="Show this START screen every time PADLAB opens."
          >
            START AT LAUNCH: {showAtLaunch ? 'ON' : 'OFF'}
          </ChromeButton>
          {pwa.installable && (
            <ChromeButton
              className="go"
              onClick={() =>
                void installApp().then(
                  (ok) => ok && say('PADLAB is installed. Open it from the Start menu or home screen.'),
                )
              }
              data-hint="Install PADLAB as an app: its own window, works offline."
            >
              INSTALL PADLAB
            </ChromeButton>
          )}
          {pwa.installed && (
            <span className="hint" style={{ margin: 0 }}>
              Running as an installed app.
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
