import { useCallback, useEffect, useState } from 'react';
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
} from '@padlab/ui-kit';
import { NOTE_NAMES, findRecovery, newSong, requestPersistentStorage } from '@padlab/model';
import { SCREENS, type ScreenId } from './screens';
import { autosaveStorage, autosaver, projectFiles, store, useRevision, useSong } from './state';
import { useTouchMode, useZoom, type TouchSetting } from './prefs';
import { AudioStatus } from './AudioStatus';
import { BuildScreen } from './build/BuildScreen';
import { PianoGrid } from './piano/PianoGrid';
import { ArrangeScreen } from './arrange/ArrangeScreen';
import { ConsoleScreen } from './console/ConsoleScreen';
import { FinishScreen } from './finish/FinishScreen';
import { BounceScreen } from './bounce/BounceScreen';
import { ScreenActionsContext } from './actions';
import { SoundCheck } from './SoundCheck';
import { Credits } from './Credits';
import { ensureEngine, getEngine, readCountIn, useEngineStatus, writeCountIn } from './transport';

export function App() {
  return (
    <HintProvider initial="Welcome to PADLAB. Point at anything, or long-press it, for a one-line tip here.">
      <Shell />
    </HintProvider>
  );
}

type Recovery = Awaited<ReturnType<typeof findRecovery>>;

function Shell() {
  const [screen, setScreen] = useState<ScreenId>('build');
  const { zoom, setZoom } = useZoom();
  const touch = useTouchMode();
  const { say } = useHint();
  const [shift, setShift] = useState(false);
  const [screenActions, setScreenActions] = useState<ActionBarHandlers>({});
  const [recovery, setRecovery] = useState<Recovery>(null);
  useRevision();
  const bpm = useSong((s) => s.transport.bpm);
  const key = useSong((s) => s.notebook.key);
  const title = useSong((s) => s.meta.title);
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
      e.play({ mode: playMode, block: bi, countIn });
    } catch {
      say('Audio could not start. Check that this browser tab is allowed to play sound.');
    }
  }, [playMode, bi, countIn, say]);
  const stop = useCallback(() => getEngine()?.stop(), []);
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
      if (document.visibilityState === 'hidden') void autosaver.saveNow('hidden');
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      autosaver.stop();
      firstEdit();
      document.removeEventListener('visibilitychange', onHide);
    };
  }, []);

  const go = useCallback((id: ScreenId) => {
    setScreen(id);
    void autosaver.onScreenChange();
  }, []);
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
  }, [go, undo, redo, zoom, setZoom, togglePlay]);

  const current = SCREENS.find((s) => s.id === screen)!;
  const nextTouch: Record<TouchSetting, TouchSetting> = { auto: 'on', on: 'off', off: 'auto' };

  return (
    <div className="app">
      <ChromeBar>
        <Nameplate />
        <VrfxBadge size={touch.on ? 52 : 70} />
        <div className="transport">
          <PlayButton onPlay={() => void play()} />
          <ChromeButton onClick={stop} data-testid="stop" data-hint="Stop.">
            ■ STOP
          </ChromeButton>
          <ChromeButton
            on={playMode === 'song'}
            onClick={() => setPlayMode(playMode === 'song' ? 'block' : 'song')}
            data-hint="PATTERN loops the current Pattern. SONG plays the song from the start."
          >
            {playMode === 'song' ? 'SONG' : 'PATTERN'}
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
            CLICK {metronome ? 'ON' : 'OFF'}
          </ChromeButton>
          <ChromeButton
            on={countIn}
            onClick={() => {
              writeCountIn(!countIn);
              setCountIn(!countIn);
            }}
            data-hint="Count-in: one bar of clicks, 4-3-2-1, before playback starts."
          >
            COUNT-IN {countIn ? 'ON' : 'OFF'}
          </ChromeButton>
        </div>
        <div className="lcds">
          <LcdReadout label="TEMPO" value={bpm} />
          <PositionLcd />
          <LcdReadout
            label="KEY"
            value={`${NOTE_NAMES[key.root]} ${key.scale === 'major' ? 'MAJ' : 'MIN'}`}
          />
          <div className="pl-lcd" data-hint="The Pattern that PATTERN mode loops.">
            <span className="pl-lcd-l">PATTERN</span>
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
        {recovery && (
          <GlossPanel title="PICK UP WHERE YOU LEFT OFF?">
            <p className="hint" style={{ marginTop: 0 }}>
              “{recovery.title}” was autosaved
              {recovery.savedAt
                ? ` at ${new Date(recovery.savedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`
                : ''}
              .
            </p>
            <div className="row">
              <ChromeButton
                className="go big"
                onClick={() => {
                  projectFiles.clear();
                  for (const [k, v] of Object.entries(recovery.files)) projectFiles.set(k, v);
                  store.load(recovery.song);
                  autosaver.markClean();
                  setRecovery(null);
                  say(`Opened “${recovery.title}”.`);
                }}
              >
                CONTINUE THIS SONG
              </ChromeButton>
              <ChromeButton
                className="big"
                onClick={() => {
                  projectFiles.clear();
                  store.load(newSong());
                  setRecovery(null);
                  say('Started a new song. The old autosave stays in version history.');
                }}
              >
                START A NEW SONG
              </ChromeButton>
            </div>
          </GlossPanel>
        )}

        {screen === 'build' ||
        screen === 'piano' ||
        screen === 'arrange' ||
        screen === 'console' ||
        screen === 'finish' ||
        screen === 'bounce' ? (
          <ScreenActionsContext.Provider value={setScreenActions}>
            {screen === 'build' && <BuildScreen blockIndex={bi} touch={touch.on} />}
            {screen === 'piano' && <PianoGrid blockIndex={bi} touch={touch.on} />}
            {screen === 'arrange' && (
              <ArrangeScreen blockIndex={bi} setBlockIndex={setBlockIndex} touch={touch.on} />
            )}
            {screen === 'console' && <ConsoleScreen />}
            {screen === 'finish' && <FinishScreen blockIndex={bi} />}
            {screen === 'bounce' && <BounceScreen blockIndex={bi} />}
          </ScreenActionsContext.Provider>
        ) : (
          <GlossPanel title={current.name}>
            <p className="hint" style={{ marginTop: 0 }}>
              “{title}” · this screen is built in module {current.module}.
            </p>
          </GlossPanel>
        )}
        {screen === 'library' && <SoundCheck />}
        {screen === 'vault' && <AudioStatus />}
        {screen === 'vault' && <Credits />}
      </main>

      <footer className="foot">
        {touch.on ? (
          <ActionBar
            shift={shift}
            onShift={() => setShift(!shift)}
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
              data-hint={
                store.nextUndoLabel() ? `Undo: ${store.nextUndoLabel()} (Ctrl+Z)` : 'Nothing to undo.'
              }
            >
              ↶ UNDO
            </ChromeButton>
            <ChromeButton
              onClick={redo}
              disabled={!store.canRedo()}
              data-hint={
                store.nextRedoLabel() ? `Redo: ${store.nextRedoLabel()} (Ctrl+Y)` : 'Nothing to redo.'
              }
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
            data-hint="Touch Mode: bigger controls and the on-screen action bar. AUTO turns it on when there is no mouse or trackpad."
          >
            TOUCH: {touch.setting.toUpperCase()}
            {touch.setting === 'auto' ? (touch.on ? ' (ON)' : ' (OFF)') : ''}
          </ChromeButton>
          <span
            className="zoom"
            data-hint="UI zoom, saved on this device. Ctrl + mouse wheel, Ctrl+= and Ctrl+− work too."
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

/** These two read the engine every frame, so they are separate components (the rest of the shell does not re-render). */
function PlayButton({ onPlay }: { onPlay: () => void }) {
  const playing = !!useEngineStatus()?.playing;
  return (
    <ChromeButton
      className={playing ? 'go' : ''}
      on={playing}
      onClick={onPlay}
      data-testid="play"
      data-hint="Play from the start (Space plays and stops)."
    >
      ▶ PLAY
    </ChromeButton>
  );
}

function PositionLcd() {
  const st = useEngineStatus();
  return (
    <LcdReadout
      label="POSITION"
      testId="position"
      value={st?.countIn ? `COUNT ${st.countIn}` : st?.playing ? `${st.bar}.${st.beat}.${st.step}` : '1.1.1'}
    />
  );
}
