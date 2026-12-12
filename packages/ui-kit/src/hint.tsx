import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

/**
 * Hint bar (native M01): plain, friendly one-line help for whatever is under the pointer or long-pressed.
 * Put the help on any element with data-hint="…" (falls back to title).
 */
const HintContext = createContext<{ hint: string; say: (text: string) => void }>({ hint: '', say: () => {} });

/** Listens for hints in a window (the app, or a pop-out window such as the MIXER's). Returns the remover. */
export function listenForHints(win: Window, setHint: (h: string) => void): () => void {
  const read = (el: EventTarget | null) => {
    const node = (el as Element | null)?.closest?.('[data-hint],[title]');
    return node?.getAttribute('data-hint') ?? node?.getAttribute('title') ?? null;
  };
  const over = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') {
      const h = read(e.target);
      if (h) setHint(h);
    }
  };
  let timer = 0;
  const down = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') return;
    const h = read(e.target);
    win.clearTimeout(timer);
    if (h) timer = win.setTimeout(() => setHint(h), 450); // long-press on touch
  };
  const up = () => win.clearTimeout(timer);
  win.addEventListener('pointerover', over);
  win.addEventListener('pointerdown', down);
  win.addEventListener('pointerup', up);
  win.addEventListener('pointercancel', up);
  return () => {
    win.removeEventListener('pointerover', over);
    win.removeEventListener('pointerdown', down);
    win.removeEventListener('pointerup', up);
    win.removeEventListener('pointercancel', up);
  };
}

export function HintProvider({ initial, children }: { initial: string; children: ReactNode }) {
  const [hint, setHint] = useState(initial);
  useEffect(() => listenForHints(window, setHint), []);
  return <HintContext.Provider value={{ hint, say: setHint }}>{children}</HintContext.Provider>;
}

export const useHint = () => useContext(HintContext);

export function HintBar() {
  const { hint } = useHint();
  return (
    <div className="pl-hintbar" role="status" aria-live="polite">
      {hint}
    </div>
  );
}
