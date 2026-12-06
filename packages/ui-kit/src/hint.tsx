import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

/**
 * Hint bar (native M01): plain, friendly one-line help for whatever is under the pointer or long-pressed.
 * Put the help on any element with data-hint="…" (falls back to title).
 */
const HintContext = createContext<{ hint: string; say: (text: string) => void }>({ hint: '', say: () => {} });

export function HintProvider({ initial, children }: { initial: string; children: ReactNode }) {
  const [hint, setHint] = useState(initial);
  useEffect(() => {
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
      window.clearTimeout(timer);
      if (h) timer = window.setTimeout(() => setHint(h), 450); // long-press on touch
    };
    const up = () => window.clearTimeout(timer);
    window.addEventListener('pointerover', over);
    window.addEventListener('pointerdown', down);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointerover', over);
      window.removeEventListener('pointerdown', down);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, []);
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
