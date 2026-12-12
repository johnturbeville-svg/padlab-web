import { useEffect, useState, type CSSProperties } from 'react';
import { ChromeButton, GlossPanel, Nameplate, useHint } from '@padlab/ui-kit';
import {
  MODE_1989,
  MOOD_TEMPLATES,
  STYLE_TEMPLATES,
  demoSong,
  songFromTemplate,
  songFromMyTemplate,
  readPadlab,
  TEMPLATE_KINDS,
  type Song,
  type Template,
} from '@padlab/model';
import { useRecent } from '../vault/VaultScreen';
import {
  deleteTemplate,
  forgetRecent,
  listTemplates,
  setPinned,
  type MyTemplate,
  type RecentSong,
} from '../vault/db';
import { openMenu } from '../menu';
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
import { prewarmSounds } from '../sounds';
import { openReport } from '../vault/files';

const PAD_COLORS = ['#FF6A3D', '#FFB020', '#FFE45C', '#22D3A6', '#3AA0FF', '#8B6CFF', '#FF5FA2', '#7CE0FF'];
const SHOW_KEY = 'padlab.showStart';
const TEMPLATE_KEY = 'padlab.template';

/** START at launch is an option now; PADLAB opens on BEAT GRID with WHAT DO YOU WANT TO DO? (Windows 2026-11-25). */
export const startAtLaunch = () => {
  try {
    return localStorage.getItem(SHOW_KEY) === '1';
  } catch {
    return false;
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
const SPLASH_KEY = 'padlab.splash';
/** The power-up splash at launch (Windows: animations on). Off = straight in. */
export const splashOn = () => {
  try {
    return localStorage.getItem(SPLASH_KEY) !== '0';
  } catch {
    return true;
  }
};

/**
 * Power-up (~2 s, skippable, skipped when Windows "reduce animations" is on): the chrome nameplate drops in,
 * a light glint crosses the VR.FX man and the 32 pads chase diagonally in track colours.
 */
export function PowerUp({ onDone }: { onDone: () => void }) {
  const [load, setLoad] = useState({ done: 0, total: 0, name: '' });
  useEffect(() => {
    if (reduceMotion()) return onDone();
    // Stays at least 2.1 s and until the song's sounds are ready (at most 8 s on a first, slow download).
    let shown = false,
      loaded = false;
    const finish = () => shown && loaded && onDone();
    const t = setTimeout(() => {
      shown = true;
      finish();
    }, 2100);
    const cap = setTimeout(onDone, 8000);
    void prewarmSounds((done, total, name) => setLoad({ done, total, name })).finally(() => {
      loaded = true;
      finish();
    });
    const skip = () => onDone();
    window.addEventListener('keydown', skip);
    return () => {
      clearTimeout(t);
      clearTimeout(cap);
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
      <div className="pu-load" role="status">
        <span style={{ width: `${load.total ? (100 * load.done) / load.total : 0}%` }} />
        <b>
          {load.total && load.done < load.total
            ? `LOADING SOUNDS · ${load.name} · ${load.done + 1} of ${load.total}`
            : 'SOUNDS READY'}
        </b>
      </div>
      <p className="pu-skip">Tap or press any key to skip</p>
    </div>
  );
}

type Tab = 'Styles' | 'Moods' | '1989' | 'Mine';

/** START (W13) — from Start.dc.html: new song from a template, open, import, demo, recent songs. */
export function StartScreen({
  onDone,
  recovery,
  initialPage,
}: {
  /** Open on this page (WHAT DO YOU WANT TO DO?: a template = + NEW PROJECT, a song = PROJECTS). */
  initialPage?: 'projects' | 'new';
  /** Leave START for a screen. */
  onDone: (screen: 'build' | 'arrange' | 'vault') => void;
  recovery: { song: Song; files: Record<string, Uint8Array>; title: string; savedAt: string } | null;
}) {
  const { say } = useHint();
  const pwa = usePwa();
  const recent = useRecent();
  const [page, setPage] = useState<'projects' | 'new' | null>(initialPage ?? null);
  const [splash, setSplash] = useState(splashOn());
  // Windows: START opens on PROJECTS when there is anything to show
  const shown = page ?? (recovery || recent.length ? 'projects' : 'new');
  const [mine, setMine] = useState<MyTemplate[]>([]);
  useEffect(() => void listTemplates().then(setMine), []);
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
    tab === 'Styles' ? STYLE_TEMPLATES : tab === 'Moods' ? MOOD_TEMPLATES : tab === '1989' ? [MODE_1989] : [];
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

  const openRecent = (r: RecentSong) =>
    void guard(async () => {
      if (r.where === 'google' && r.link) return after(await openFromGoogle(r.link.fileId, r.fileName));
      if (!r.handle) return void say('That song was downloaded. Use OPEN A SONG… to pick it.');
      after(await openRecentDevice(r));
    });
  const fromMine = (t: MyTemplate) =>
    void guard(async () => {
      const c = readPadlab(t.bytes);
      // a WHOLE PROJECT template brings its audio; its milestones stay with the template
      const files = Object.fromEntries(Object.entries(c.files).filter(([k]) => !k.startsWith('milestones/')));
      loadSong({ song: songFromMyTemplate(c.song), files }, { fileName: '', where: 'new' });
      say(`New song from your template “${t.name}”.`);
      onDone('build');
    });

  const pages = (
    <div className="start-pages row" role="tablist" aria-label="START">
      <ChromeButton
        role="tab"
        aria-selected={shown === 'projects'}
        on={shown === 'projects'}
        onClick={() => setPage('projects')}
      >
        PROJECTS
      </ChromeButton>
      <ChromeButton
        role="tab"
        aria-selected={shown === 'new'}
        on={shown === 'new'}
        onClick={() => setPage('new')}
      >
        + NEW PROJECT
      </ChromeButton>
    </div>
  );

  return (
    <div className="start">
      {pages}
      {shown === 'projects' ? (
        <GlossPanel title="PROJECTS">
          {recent.length ? (
            <div className="proj-grid">
              {recent.map((r) => (
                <div
                  key={r.id}
                  className={`proj${r.pinned ? ' pinned' : ''}`}
                  style={{ '--c': r.color } as CSSProperties}
                >
                  <button
                    className="proj-open"
                    onClick={() => openRecent(r)}
                    data-hint={`Open ${r.title} where you left off (${r.where === 'google' ? 'Google Drive' : 'this device'}).`}
                  >
                    <span className="tile-badge">{r.where === 'google' ? 'DRIVE' : 'DEVICE'}</span>
                    <b>{r.title}</b>
                    {r.summary && <span className="proj-sum">{r.summary}</span>}
                    <span className="proj-meta">
                      {r.device} ·{' '}
                      {new Date(r.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                    </span>
                  </button>
                  <div className="proj-acts">
                    <ChromeButton
                      on={!!r.pinned}
                      onClick={() => void setPinned(r, !r.pinned)}
                      aria-label={`${r.pinned ? 'Unpin' : 'Pin'} ${r.title}`}
                      data-hint="Pinned songs stay at the top of PROJECTS."
                    >
                      {r.pinned ? '📌 PINNED' : 'PIN'}
                    </ChromeButton>
                    <ChromeButton
                      onClick={() => void forgetRecent(r.id)}
                      aria-label={`Remove ${r.title} from PROJECTS`}
                    >
                      REMOVE
                    </ChromeButton>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="hint" style={{ marginTop: 0 }}>
              Songs you open or save show up here, with where you left off. + NEW PROJECT starts one.
            </p>
          )}
        </GlossPanel>
      ) : (
        <GlossPanel title="NEW SONG">
          <div className="row">
            {(['Styles', 'Moods', '1989', 'Mine'] as Tab[]).map((t) => (
              <ChromeButton
                key={t}
                on={tab === t}
                onClick={() => {
                  setTab(t);
                  if (t === '1989') choose(MODE_1989);
                }}
              >
                {t === '1989' ? '1989 MODE' : t === 'Mine' ? 'MY TEMPLATES' : t.toUpperCase()}
              </ChromeButton>
            ))}
          </div>
          {tab === 'Mine' && (
            <div className="tpl-grid">
              {mine.length ? (
                mine.map((t) => (
                  <button
                    key={t.id}
                    className="tpl"
                    onClick={() => fromMine(t)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      openMenu(e.currentTarget, [
                        {
                          label: `DELETE “${t.name.toUpperCase()}”`,
                          action: () =>
                            void deleteTemplate(t.id).then(() => {
                              setMine((m) => m.filter((x) => x.id !== t.id));
                              say(`Deleted the template “${t.name}”.`);
                            }),
                        },
                      ]);
                    }}
                    data-hint={`${TEMPLATE_KINDS[t.kind].name}: ${TEMPLATE_KINDS[t.kind].what} Right-click (or hold) to delete it.`}
                  >
                    <b>{t.name}</b>
                    <span>{TEMPLATE_KINDS[t.kind].name}</span>
                  </button>
                ))
              ) : (
                <p className="hint">
                  FILE › SAVE AS TEMPLATE… keeps a song’s sounds (and its Patterns, or all of it) here.
                </p>
              )}
            </div>
          )}
          {tab !== 'Mine' && (
            <>
              <div
                className={`tpl-grid${tab === '1989' ? ' one' : ''}`}
                role="radiogroup"
                aria-label="Templates"
              >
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
            </>
          )}
        </GlossPanel>
      )}

      <div className="start-side">
        {recovery && shown === 'projects' && (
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
          {err && <p className="hint warn">{err}</p>}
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
          <ChromeButton
            on={splash}
            onClick={() => {
              try {
                localStorage.setItem(SPLASH_KEY, splash ? '0' : '1');
              } catch {
                /* private mode */
              }
              setSplash(!splash);
            }}
            data-hint="The power-up at launch, while the sounds load (Windows: animations). Off goes straight in."
          >
            SPLASH: {splash ? 'ON' : 'OFF'}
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
