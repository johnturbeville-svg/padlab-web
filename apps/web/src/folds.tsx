import { useLayoutEffect } from 'react';
import { ChromeButton } from '@padlab/ui-kit';
import { usePref } from './prefs';

/**
 * HIDE TOP / HIDE BOTTOM for a work screen (John 2026-12-12: BEAT GRID, PIANO GRID, SONG work the same way).
 * Top = the controls above the work area; bottom = everything under it, the app's footer included.
 * `active` false (a panel inside another screen, BEAT GRID's PERFORM) leaves the footer to the screen around it.
 */
export function useFolds(screen: string, bottomKey = `padlab.${screen}.bottomFolded`, active = true) {
  const [top, setTop] = usePref(`padlab.${screen}.topFolded`, false);
  const [bottom, setBottom] = usePref(bottomKey, false);
  // a layout effect, so the footer is gone before the screen measures the room it has (John: no blank space)
  useLayoutEffect(() => {
    if (!active || !bottom) return;
    document.documentElement.classList.add('bottom-folded');
    return () => document.documentElement.classList.remove('bottom-folded');
  }, [bottom, active]);
  return { top: top && active, bottom: bottom && active, setTop, setBottom };
}
export type Folds = ReturnType<typeof useFolds>;

/** The two fold buttons, side by side; they stay on screen when both are folded. */
export function FoldButtons({ f, top, bottom }: { f: Folds; top: string; bottom: string }) {
  return (
    <span className="screen-folds">
      <ChromeButton
        on={f.top}
        onClick={() => f.setTop(!f.top)}
        data-hint={`Fold ${top} away for more room. Tap ▸ SHOW TOP to bring it back.`}
      >
        {f.top ? '▸ SHOW TOP' : '▾ HIDE TOP'}
      </ChromeButton>
      <ChromeButton
        on={f.bottom}
        onClick={() => f.setBottom(!f.bottom)}
        data-hint={`Fold ${bottom} and the bottom bar (UNDO, hints) away for more room. Tap ▸ SHOW BOTTOM to bring it back.`}
      >
        {f.bottom ? '▸ SHOW BOTTOM' : '▾ HIDE BOTTOM'}
      </ChromeButton>
    </span>
  );
}
