// POP OUT: the MIXER in its own window for a second monitor (John, from FL Studio). The window is drawn by this app
// (a React portal), so it shares the song, Undo and the engine with the main window and follows playback live.
import { useEffect, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { ChromeButton, HintBar, listenForHints, useHint } from '@padlab/ui-kit';
import { ConsoleScreen } from './ConsoleScreen';

let win: Window | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => subs.delete(f);
};

/** The open MIXER window, or null. */
export const useMixerWindow = () => useSyncExternalStore(subscribe, () => win);

const typing = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return (
    !!el &&
    (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
  );
};

/** Opens (or brings forward) the MIXER window. False when the browser blocked the pop-up. */
export function openMixerWindow(): boolean {
  if (win && !win.closed) {
    win.focus();
    return true;
  }
  const w = window.open('', 'padlab-mixer', 'popup,width=1280,height=780');
  if (!w) return false;
  const d = w.document;
  d.title = 'PADLAB MIXER';
  d.head.replaceChildren(
    ...[
      ...document.querySelectorAll('meta[charset], meta[name="viewport"], link[rel="stylesheet"], style'),
    ].map((n) => n.cloneNode(true)),
  );
  d.documentElement.className = document.documentElement.className;
  d.body.className = `${document.body.className} mx-popout`;
  d.body.style.zoom = document.body.style.zoom;
  const root = d.createElement('div');
  root.id = 'mixer-root';
  d.body.replaceChildren(root);
  // PLAY (Space), REC, Undo… work from the MIXER window too: its keys go to the app, except while typing.
  w.addEventListener('keydown', (e) => {
    if (typing(e.target) || e.defaultPrevented) return;
    const copy = new KeyboardEvent('keydown', e);
    window.dispatchEvent(copy);
    if (copy.defaultPrevented) e.preventDefault();
  });
  w.addEventListener('pagehide', () => {
    if (win !== w) return;
    win = null;
    emit();
  });
  win = w;
  emit();
  return true;
}

export function closeMixerWindow() {
  const w = win;
  win = null;
  emit();
  w?.close();
}

window.addEventListener('pagehide', () => win?.close()); // the MIXER window goes when PADLAB does

/** Mount once (App): draws the MIXER into its window while it is open. */
export function MixerWindowHost({ touch }: { touch: boolean }) {
  const w = useMixerWindow();
  const { say } = useHint();
  useEffect(() => (w ? listenForHints(w, say) : undefined), [w, say]);
  const root = w?.document.getElementById('mixer-root');
  if (!w || !root) return null;
  return createPortal(
    <div className="mx-popout-app">
      <div className="mx-popout-bar">
        <span className="mx-popout-title">PADLAB · MIXER</span>
        <ChromeButton
          onClick={closeMixerWindow}
          data-hint="Close this window: the MIXER goes back into PADLAB."
        >
          BRING BACK
        </ChromeButton>
      </div>
      <ConsoleScreen popout touch={touch} />
      <HintBar />
    </div>,
    root,
  );
}
