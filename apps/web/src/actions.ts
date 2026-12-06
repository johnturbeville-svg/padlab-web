import { createContext, useContext, useEffect } from 'react';
import type { ActionBarHandlers } from '@padlab/ui-kit';

/** Screens hand their COPY / PASTE / DUPLICATE / DELETE … to the Touch Mode action bar through this. */
export const ScreenActionsContext = createContext<(h: ActionBarHandlers) => void>(() => {});

export function useScreenActions(handlers: ActionBarHandlers, deps: unknown[]) {
  const set = useContext(ScreenActionsContext);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    set(handlers);
    return () => set({});
  }, deps);
}
