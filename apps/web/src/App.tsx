import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActionBar,
  type ActionBarHandlers,
  ChromeBar,
  ChromeButton,
  GlossPanel,
  HintBar,
  HintProvider,
  LcdReadout,
  Nameplate,
  VrfxBadge,
  useHint,
  withKey,
} from '@padlab/ui-kit';
import {
  NOTE_NAMES,
  barBeats,
  findRecovery,
  newSong,
  patternHasNotes,
  requestPersistentStorage,
} from '@padlab/model';
import { SCREENS, type ScreenId } from './screens';
import { NotebookScreen } from './notebook/NotebookScreen';
import { LibraryScreen } from './library/LibraryScreen';
import { CommandPalette } from './library/CommandPalette';
import { PowerUp, StartScreen, splashOn, startAtLaunch } from './start/StartScreen';
import { applyUpdate, onLaunchFile, usePwa } from './start/pwa';
import { autosaveStorage, autosaver, store, useRevision, useSong } from './state';
import { useTouchMode, useZoom, type TouchSetting } from './prefs';
import { BuildScreen } from './build/BuildScreen';
import { PianoGrid } from './piano/PianoGrid';
import { ArrangeScreen } from './arrange/ArrangeScreen';
import { ConsoleScreen } from './console/ConsoleScreen';
import { MixerWindowHost } from './console/popout';
import { LivePadsScreen } from './live/LivePadsScreen';
import { armPatternRec, resumeMidi, setLiveScreen, setLiveTransport, useLiveRec, getLive } from './live/live';
import { askRecordMode, recordMenu } from './live/recMenu';
import { FinishScreen } from './finish/FinishScreen';
import { BounceScreen } from './bounce/BounceScreen';
import { ScreenActionsContext, getSelectedTrack, setSelectedTrack, shiftLatch } from './actions';
import { MenuHost } from './menu';
import { SoundPickerHost } from './build/SoundPicker';
import { EditSoundHost } from './build/EditSound';
import { VaultScreen } from './vault/VaultScreen';
import {
  describeOpenError,
  loadSong,
  newSongLoaded,
  quickSave,
  restoreCurrentFile,
  saveToDevice,
} from './vault/session';
import { recordPlace, setPlaceHandlers } from './vault/places';
import { restoreKitSamples } from './kitSamples';
import {
  FileDialogs,
  ImportReport,
  importMidiFile,
  openAny,
  openFileMenu,
  openNamed,
  useFileDrop,
} from './vault/files';
import { ensureEngine, getEngine, readCountIn, songCursor, useEngineStatus, writeCountIn } from './transport';
import { recNote, setRecording, useRecState } from './arrange/recorder';

export function App() {
  return (
    <HintProvider initial="Welcome to PADLAB. Point at anything, or long-press it, for a one-line tip here.">
      <Shell />
    </HintProvider>
  );
}

type Recovery = Awaited<ReturnType<typeof findRecovery>>;

function Shell() {
  const [screen, setScreen] = useState<ScreenId | 'start'>(() => (startAtLaunch() ? 'start' : 'build'));
  const [powerUp, setPowerUp] = useState(() => splashOn());
  // WHAT DO YOU WANT TO DO? on BEAT GRID at launch (Windows WelcomeBox); gone after a choice, an edit or another screen
  const [welcome, setWelcome] = useState(() => !startAtLaunch());
  const [startPage, setStartPage] = useState<'projects' | 'new' | undefined>(undefined);
  useEffect(() => {
    if (!welcome) return;
    return store.subscribe(() => setWelcome(false));
  }, [welcome]);
  const [palette, setPalette] = useState(false);
  const pwa = usePwa();
  const template = useSong((s) => s.meta.template);
  const { zoom, setZoom } = useZoom();
  const touch = useTouchMode();
  const { say } = useHint();
  const [shift, setShift] = useState(false);
  const [screenActions, setScreenActions] = useState<ActionBarHandlers>({});
  const [recovery, setRecovery] = useState<Recovery>(null);
  useRevision();
  const bpm = useSong((s) => s.transport.bpm);
  const key = useSong((s) => s.notebook.key);
  const blocks = useSong((s) => s.blocks);
  const metronome = useSong((s) => s.transport.metronome);
  const [blockIndex, setBlockIndex] = useState(0);
  const [playMode, setPlayMode] = useState<'block' | 'song'>('block');
  const [countIn, setCountIn] = useState(readCountIn);
  const bi = Math.min(blockIndex, blocks.length - 1);

  const play = useCallback(async () => {
    try {
      const e = await ensureEngine();
      const s = store.get();
      if (playMode === 'song' && !s.arrange.clips.length) {
        say('SONG has no Patterns yet, so the current Pattern plays instead.');
        setPlayMode('block');
        e.play({ mode: 'block', block: bi, countIn });
        return;
      }
      e.play({ mode: playMode, block: bi, countIn, startTick: playMode === 'song' ? songCursor.tick : 0 });
    } catch {
      say('Audio could not start. Check that this browser tab is allowed to play sound.');
    }
  }, [playMode, bi, countIn, say]);
  const stop = useCallback(() => getEngine()?.stop(), []);
  useEffect(() => setLiveTransport({ play: () => void play(), stop }), [play, stop]); // MIDI Start / Stop
  useEffect(() => void resumeMidi(), []);
  useEffect(() => void restoreKitSamples(), []);
  const togglePlay = useCallback(() => (getEngine()?.status().playing ? stop() : void play()), [play, stop]);
  useEffect(() => {
    getEngine()?.setBlock(bi);
  }, [bi]);

  // Crash recovery: offer the last autosave on launch, then start autosaving every 2 minutes.
  useEffect(() => {
    void findRecovery(autosaveStorage)
      .then(setRecovery)
      .catch(() => setRecovery(null));
    autosaver.start();
    const firstEdit = store.subscribe(() => {
      void requestPersistentStorage();
      firstEdit();
    });
    const onHide = () => {
      if (document.visibilityState !== 'hidden') return;
      void autosaver.saveNow('hidden');
      recordPlace();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      autosaver.stop();
      firstEdit();
      document.removeEventListener('visibilitychange', onHide);
    };
  }, []);

  // The installed app opened with a .padlab file ("Open with PADLAB").
  useEffect(() => {
    onLaunchFile((name, bytes) => {
      if (openNamed(name, bytes, say)) setScreen('build');
    });
  }, [say]);
  useEffect(() => {
    document.documentElement.classList.toggle('mode-1989', template === '1989');
  }, [template]);

  const go = useCallback((id: ScreenId | 'start') => {
    if (id === 'start') recordPlace(); // where you left off, before leaving for START (Windows)
    setWelcome(false);
    setScreen(id);
    setLiveScreen(id);
    window.scrollTo(0, 0); // each screen starts at its top, as on Windows
    void autosaver.onScreenChange();
  }, []);
  const toBuild = useCallback(() => go('build'), [go]);
  // Where you left off: the screen, Pattern and track, per song on the recent list.
  const here = useRef({ screen, bi });
  here.current = { screen, bi };
  useEffect(() => {
    setPlaceHandlers(
      () => ({
        screen: here.current.screen === 'start' ? 'build' : here.current.screen,
        block: here.current.bi,
        track: getSelectedTrack() || undefined,
      }),
      (p) => {
        setBlockIndex(p.block);
        if (p.track && store.get().tracks.some((t) => t.id === p.track)) setSelectedTrack(p.track);
        go(p.screen);
      },
    );
  }, [go]);
  const dropping = useFileDrop(say, toBuild);
  // On SONG, PLAY plays the song once it has Patterns placed.
  const hasClips = useSong((s) => s.arrange.clips.length > 0);
  useEffect(() => {
    if (screen === 'arrange' && hasClips) setPlayMode('song');
  }, [screen, hasClips]);
  // ● REC (Windows R): records armed SONG audio rows while the song plays.
  const rec = useRecState();
  const wasRec = useRef(false);
  useEffect(() => {
    if (wasRec.current && !rec && recNote()) say(recNote());
    wasRec.current = rec;
  }, [rec, say]);
  const liveRec = useLiveRec();
  // ● REC: in SONG mode it records armed audio rows (as before); in PATTERN mode what you play goes into the Pattern.
  const toggleRec = useCallback(() => {
    if (liveRec) {
      armPatternRec(false, bi);
      say('Record off.');
      return;
    }
    const audioArmed = store.get().arrange.lanes.some((l) => l.type === 'audio' && l.arm);
    if (rec || playMode === 'song' || audioArmed) {
      void setRecording(!rec).then((m) => m && say(m));
      return;
    }
    const s = store.get();
    const arm = () => {
      armPatternRec(true, bi);
      const l = getLive();
      say(
        `Record on (${l.recMode === 'fill' ? 'FILL GAPS' : l.recMode.toUpperCase()}): press PLAY and play; each pass of ${s.blocks[bi]?.name ?? 'the Pattern'} is one undo step. Right-click ● REC for the mode.`,
      );
    };
    const btn = document.querySelector('[data-testid="rec"]'); // R works too: the question opens under ● REC
    if (patternHasNotes(s, bi) && btn) askRecordMode(btn, s.blocks[bi]!.name, arm);
    else arm();
  }, [rec, liveRec, playMode, bi, say]);
  const undo = useCallback(() => {
    const l = store.undo();
    say(l ? `Undone: ${l}` : 'Nothing to undo.');
  }, [say]);
  const redo = useCallback(() => {
    const l = store.redo();
    say(l ? `Redone: ${l}` : 'Nothing to redo.');
  }, [say]);

  // Shortcuts (native Appendix A): F-keys, undo/redo, zoom.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName);
      const s = SCREENS.find((x) => x.key && x.key === e.key);
      if (s) {
        e.preventDefault();
        go(s.id);
        return;
      }
      const ctrl = e.ctrlKey || e.metaKey,
        k = e.key.toLowerCase();
      if (ctrl && (k === '=' || k === '+')) {
        e.preventDefault();
        setZoom(zoom + 10);
        return;
      }
      if (ctrl && k === '-') {
        e.preventDefault();
        setZoom(zoom - 10);
        return;
      }
      if (ctrl && k === '0') {
        e.preventDefault();
        setZoom(100);
        return;
      }
      if (ctrl && k === 'k') {
        e.preventDefault();
        setPalette(true);
        return;
      }
      if (ctrl && k === 's') {
        e.preventDefault();
        void (
          e.shiftKey ? saveToDevice(true).then((n) => (n ? `Saved “${n}”.` : 'Save cancelled.')) : quickSave()
        )
          .then(say)
          .catch((err: unknown) => say(describeOpenError(err)));
        return;
      }
      if (ctrl && k === 'o') {
        e.preventDefault();
        void openAny(say);
        return;
      }
      if (ctrl && e.shiftKey && k === 'i') {
        e.preventDefault();
        void importMidiFile(say);
        return;
      }
      if (typing) return;
      if (ctrl && e.altKey && k === 'm') {
        e.preventDefault();
        store.edit('Clear all mutes', (d) =>
          d.tracks.forEach((t) => {
            t.mute = false;
          }),
        );
        return;
      }
      if (ctrl && e.altKey && k === 'b') {
        e.preventDefault();
        const off = store.get().console.fxBypassAll === true;
        store.edit(off ? 'Turn effects back on' : 'Disable all FX', (d) => {
          d.console.fxBypassAll = !off;
        });
        return;
      }
      if (e.key === ' ') {
        e.preventDefault();
        togglePlay();
        return;
      }
      if (!ctrl && !e.altKey && k === 'r') {
        e.preventDefault();
        toggleRec();
        return;
      }
      if (ctrl && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (ctrl && k === 'y') {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, undo, redo, zoom, setZoom, togglePlay, toggleRec, say]);

  const nextTouch: Record<TouchSetting, TouchSetting> = { auto: 'on', on: 'off', off: 'auto' };

  return (
    <div className="app">
      <ChromeBar>
        {/* the readouts ride the top line beside the logo (John 2026-12-12); the transport wraps below when short of room */}
        <div className="topline">
          <button
            className="home"
            onClick={() => {
              setStartPage(undefined);
              go('start');
            }}
            data-hint="START: new song, templates, open, recent songs."
            aria-label="START screen"
          >
            <Nameplate />
          </button>
          <VrfxBadge />
          <div className="lcds">
            <LcdReadout label="TEMPO" value={bpm} />
            <PositionLcd />
            <LcdReadout
              label="KEY"
              value={`${NOTE_NAMES[key.root]} ${key.scale === 'major' ? 'MAJ' : 'MIN'}`}
            />
            <div className="pl-lcd" data-hint="The Pattern that PATTERN mode loops.">
              <span className="pl-lcd-l">{template === '1989' ? 'PART' : 'PATTERN'}</span>
              <select
                className="lcd-select"
                value={bi}
                onChange={(e) => setBlockIndex(Number(e.target.value))}
                aria-label="Current Pattern"
              >
                {blocks.map((b, i) => (
                  <option key={b.id} value={i}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
        <div className="transport">
          <PlayButton onPlay={() => void play()} />
          <ChromeButton onClick={stop} data-testid="stop" data-hint={withKey('STOP.', 'play')}>
            ■ STOP
          </ChromeButton>
          <ChromeButton
            on={rec || liveRec}
            className={rec || liveRec ? 'rec on' : 'rec'}
            onClick={toggleRec}
            onContextMenu={(e) => {
              e.preventDefault();
              recordMenu(e.currentTarget);
            }}
            data-testid="rec"
            data-hint={withKey(
              '● REC: in PATTERN mode what you play (LIVE PADS, keys, MIDI) goes into the Pattern; in SONG mode armed audio rows record. Right-click for REPLACE / OVERDUB / FILL GAPS and quantize.',
              'record',
            )}
          >
            ● REC
          </ChromeButton>
          <ChromeButton
            on={playMode === 'song'}
            onClick={() => setPlayMode(playMode === 'song' ? 'block' : 'song')}
            data-hint="PATTERN loops the current Pattern. SONG plays the song from the start."
          >
            <Stable text={playMode === 'song' ? 'SONG' : 'PATTERN'} alt={['SONG', 'PATTERN']} />
          </ChromeButton>
          <ChromeButton
            on={metronome}
            onClick={() =>
              store.edit(`Turn metronome ${metronome ? 'off' : 'on'}`, (d) => {
                d.transport.metronome = !d.transport.metronome;
              })
            }
            data-hint="Metronome click on every beat, louder on beat 1."
          >
            <Stable text={`CLICK ${metronome ? 'ON' : 'OFF'}`} alt={['CLICK ON', 'CLICK OFF']} />
          </ChromeButton>
          <ChromeButton
            on={countIn}
            onClick={() => {
              writeCountIn(!countIn);
              setCountIn(!countIn);
            }}
            data-hint="Count-in: one bar of clicks, 4-3-2-1, before playback starts."
          >
            <Stable text={`COUNT-IN ${countIn ? 'ON' : 'OFF'}`} alt={['COUNT-IN ON', 'COUNT-IN OFF']} />
          </ChromeButton>
          <ChromeButton
            onClick={(e) => openFileMenu(e.currentTarget, say, go)}
            aria-haspopup="menu"
            data-hint={`FILE: new song, open (any format), save, IMPORT MIDI into this song, export. Drop a file on the window to open or import it.`}
          >
            FILE ▾
          </ChromeButton>
        </div>
      </ChromeBar>

      <nav className="tabs" aria-label="Screens">
        {SCREENS.map((s) => (
          <ChromeButton
            key={s.id}
            on={s.id === screen}
            onClick={() => go(s.id)}
            data-hint={`Open ${s.name}${s.key ? ` (${s.key})` : ''}.`}
          >
            {s.name}
            {s.key && <kbd>{s.key}</kbd>}
          </ChromeButton>
        ))}
      </nav>

      <main>
        {pwa.updateReady && (
          <div className="update-bar" role="status">
            <b>A new version of PADLAB is ready.</b>
            <ChromeButton
              className="go"
              onClick={() => void autosaver.saveNow('update').then(applyUpdate)}
              data-hint="Saves your song, then restarts PADLAB with the new version."
            >
              UPDATE NOW
            </ChromeButton>
          </div>
        )}
        {welcome && screen === 'build' && (
          <GlossPanel title="WHAT DO YOU WANT TO DO?">
            <div className="welcome" role="group" aria-label="What do you want to do?">
              {recovery && (
                <ChromeButton
                  className="go big"
                  onClick={() => {
                    loadSong(recovery, { fileName: '', where: 'new' });
                    void restoreCurrentFile();
                    setRecovery(null);
                    setWelcome(false);
                    say(`Opened “${recovery.title}”.`);
                  }}
                  data-hint={`“${recovery.title}” was autosaved${recovery.savedAt ? ` at ${new Date(recovery.savedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}` : ''}.`}
                >
                  CONTINUE THIS SONG
                  <span className="psub">{recovery.title}</span>
                </ChromeButton>
              )}
              <ChromeButton
                className="big"
                onClick={() => {
                  if (recovery) {
                    newSongLoaded(newSong());
                    setRecovery(null);
                    say('A blank song. The last one stays in version history.');
                  }
                  setWelcome(false);
                }}
              >
                A BLANK SONG
                <span className="psub">The 16 starter tracks</span>
              </ChromeButton>
              <ChromeButton
                className="big"
                onClick={() => {
                  setStartPage('new');
                  go('start');
                }}
              >
                FROM A TEMPLATE…
                <span className="psub">Styles, moods, my templates</span>
              </ChromeButton>
              <ChromeButton
                className="big"
                onClick={() => {
                  setStartPage('projects');
                  go('start');
                }}
              >
                OPEN A SONG…
                <span className="psub">Your projects</span>
              </ChromeButton>
              <ChromeButton
                className="big"
                onClick={() => {
                  setWelcome(false);
                  void importMidiFile(say);
                }}
              >
                IMPORT MIDI…
                <span className="psub">Into this song</span>
              </ChromeButton>
              <ChromeButton onClick={() => setWelcome(false)} aria-label="Close WHAT DO YOU WANT TO DO?">
                ✕
              </ChromeButton>
            </div>
          </GlossPanel>
        )}

        <ScreenActionsContext.Provider value={setScreenActions}>
          {screen === 'start' && (
            <StartScreen
              recovery={recovery}
              initialPage={startPage}
              onDone={(to) => {
                setRecovery(null);
                setStartPage(undefined);
                setBlockIndex(0);
                go(to);
              }}
            />
          )}
          {screen === 'build' && (
            <BuildScreen blockIndex={bi} touch={touch.on} setBlockIndex={setBlockIndex} onGo={go} />
          )}
          {screen === 'piano' && <PianoGrid blockIndex={bi} touch={touch.on} />}
          {screen === 'arrange' && (
            <ArrangeScreen blockIndex={bi} setBlockIndex={setBlockIndex} touch={touch.on} onGo={go} />
          )}
          {screen === 'console' && <ConsoleScreen touch={touch.on} />}
          {screen === 'live' && <LivePadsScreen touch={touch.on} />}
          {screen === 'finish' && <FinishScreen blockIndex={bi} />}
          {screen === 'bounce' && <BounceScreen blockIndex={bi} />}
          {screen === 'library' && <LibraryScreen />}
          {screen === 'notebook' && <NotebookScreen blockIndex={bi} onGo={go} />}
          {screen === 'vault' && <VaultScreen onOpened={() => setBlockIndex(0)} />}
        </ScreenActionsContext.Provider>
      </main>

      {palette && (
        <CommandPalette
          onClose={() => setPalette(false)}
          onGo={go}
          commands={[
            {
              label: 'Save',
              sub: 'Ctrl+S',
              run: () =>
                void quickSave()
                  .then(say)
                  .catch((e: unknown) => say(describeOpenError(e))),
            },
            { label: 'Open a song or project…', sub: 'Ctrl+O', run: () => void openAny(say) },
            {
              label: 'Import MIDI into this song…',
              sub: 'Ctrl+Shift+I',
              run: () => void importMidiFile(say),
            },
            { label: 'New song (START)', sub: 'Templates, demo, recent songs', run: () => go('start') },
            { label: 'Undo', sub: 'Ctrl+Z', run: undo },
            { label: 'Redo', sub: 'Ctrl+Y', run: redo },
          ]}
        />
      )}
      {powerUp && <PowerUp onDone={() => setPowerUp(false)} />}
      <MenuHost />
      <ImportReport />
      <FileDialogs say={say} />
      {dropping && (
        <div className="file-drop" aria-hidden="true">
          <span>Drop to open a song or project · a MIDI file is added to this song</span>
        </div>
      )}
      <MixerWindowHost touch={touch.on} />
      <SoundPickerHost />
      <EditSoundHost />

      <footer className="foot">
        {touch.on &&
        screen !== 'live' /* LIVE PADS has nothing to copy or quantize: its pads get the room */ ? (
          <ActionBar
            shift={shift}
            onShift={() => {
              shiftLatch.on = !shift;
              setShift(!shift);
            }}
            handlers={{
              ...screenActions,
              undo: store.canUndo() ? undo : undefined,
              redo: store.canRedo() ? redo : undefined,
            }}
          />
        ) : (
          <>
            <ChromeButton
              onClick={undo}
              disabled={!store.canUndo()}
              data-hint={withKey(
                store.nextUndoLabel() ? `Undo: ${store.nextUndoLabel()}` : 'Nothing to undo.',
                'undo',
              )}
            >
              ↶ UNDO
            </ChromeButton>
            <ChromeButton
              onClick={redo}
              disabled={!store.canRedo()}
              data-hint={withKey(
                store.nextRedoLabel() ? `Redo: ${store.nextRedoLabel()}` : 'Nothing to redo.',
                'redo',
              )}
            >
              ↷ REDO
            </ChromeButton>
          </>
        )}
        <div id="screen-foot" className="screen-foot" />
        <div className="footrow">
          <ChromeButton
            on={touch.on}
            onClick={() => touch.setSetting(nextTouch[touch.setting])}
            data-hint="Touch Mode: the on-screen action bar (UNDO, COPY, PASTE, SHIFT…). AUTO turns it on when there is no mouse or trackpad."
          >
            TOUCH: {touch.setting.toUpperCase()}
            {touch.setting === 'auto' ? (touch.on ? ' (ON)' : ' (OFF)') : ''}
          </ChromeButton>
          <span
            className="zoom"
            data-hint={withKey('UI zoom, saved on this device. Ctrl + mouse wheel works too.', 'uiZoom')}
          >
            ZOOM
            <ChromeButton onClick={() => setZoom(zoom - 10)} aria-label="Zoom out">
              −
            </ChromeButton>
            <span className="num" data-testid="zoom">
              {zoom}%
            </span>
            <ChromeButton onClick={() => setZoom(zoom + 10)} aria-label="Zoom in">
              +
            </ChromeButton>
          </span>
          <HintBar />
        </div>
      </footer>
    </div>
  );
}

/** A label as wide as its widest wording, so ON / OFF never reflows the header (a row jumping under the finger). */
function Stable({ text, alt }: { text: string; alt: string[] }) {
  return (
    <span className="stable">
      <span>{text}</span>
      {alt.map((a) => (
        <span key={a} aria-hidden="true">
          {a}
        </span>
      ))}
    </span>
  );
}

/** These two read the engine every frame, so they are separate components (the rest of the shell does not re-render). */
function PlayButton({ onPlay }: { onPlay: () => void }) {
  const playing = !!useEngineStatus()?.playing;
  return (
    <ChromeButton
      className={playing ? 'go' : ''}
      on={playing}
      onClick={onPlay}
      data-testid="play"
      data-hint={withKey('PLAY from the start; press again to stop.', 'play')}
    >
      ▶ PLAY
    </ChromeButton>
  );
}

/** POSITION: BAR.BEAT.STEP, with the time (MIN:SEC) under it (John, from FL Studio). */
function PositionLcd() {
  const st = useEngineStatus();
  const bpm = useSong((s) => s.transport.bpm),
    beats = useSong((s) => barBeats(s));
  const secs = st?.playing ? (((st.bar - 1) * beats + (st.beat - 1) + (st.step - 1) / 4) * 60) / bpm : 0;
  return (
    <div className="pl-lcd">
      <span className="pl-lcd-l">POSITION</span>
      <span className="pl-lcd-v" data-testid="position">
        {st?.countIn ? `COUNT ${st.countIn}` : st?.playing ? `${st.bar}.${st.beat}.${st.step}` : '1.1.1'}
      </span>
      <span className="pl-lcd-sub" data-testid="position-time">
        {Math.floor(secs / 60)}:{String(Math.floor(secs % 60)).padStart(2, '0')}
      </span>
    </div>
  );
}
