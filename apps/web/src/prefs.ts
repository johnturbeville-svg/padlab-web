import { useCallback, useEffect, useState } from 'react';

/** Per-device settings (not saved in the song). */
const ZOOM_KEY = 'padlab.zoom';
const TOUCH_KEY = 'padlab.touchMode';

const read = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* private mode */
  }
};

export const clampZoom = (z: number) => Math.min(200, Math.max(50, Math.round(z / 10) * 10));

/** UI zoom 50–200 % in 10 % steps, saved per device (native Design System). */
export function useZoom() {
  const [zoom, setZoomState] = useState(() => clampZoom(Number(read(ZOOM_KEY)) || 100));
  const setZoom = useCallback((z: number) => {
    const c = clampZoom(z);
    setZoomState(c);
    write(ZOOM_KEY, String(c));
  }, []);
  useEffect(() => {
    document.body.style.zoom = String(zoom / 100);
  }, [zoom]);
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      setZoom(zoom + (e.deltaY < 0 ? 10 : -10));
    };
    window.addEventListener('wheel', onWheel, { passive: false });
    return () => window.removeEventListener('wheel', onWheel);
  }, [zoom, setZoom]);
  return { zoom, setZoom };
}

export type TouchSetting = 'auto' | 'on' | 'off';

/** Auto = a touch screen with no mouse or trackpad (tablet posture, Android). */
const detectTouch = () =>
  window.matchMedia('(pointer: coarse)').matches && !window.matchMedia('(any-pointer: fine)').matches;

/** Touch Mode (native M01): bigger targets and the on-screen ActionBar. */
export function useTouchMode() {
  const [setting, setSettingState] = useState<TouchSetting>(
    () => (read(TOUCH_KEY) as TouchSetting) || 'auto',
  );
  const [auto, setAuto] = useState(detectTouch);
  useEffect(() => {
    const mq = [window.matchMedia('(pointer: coarse)'), window.matchMedia('(any-pointer: fine)')];
    const update = () => setAuto(detectTouch());
    mq.forEach((m) => m.addEventListener('change', update));
    return () => mq.forEach((m) => m.removeEventListener('change', update));
  }, []);
  const setSetting = useCallback((s: TouchSetting) => {
    setSettingState(s);
    write(TOUCH_KEY, s);
  }, []);
  const on = setting === 'on' || (setting === 'auto' && auto);
  useEffect(() => {
    document.documentElement.classList.toggle('touch', on);
  }, [on]);
  return { on, setting, setSetting };
}

/** A per-device screen setting kept in localStorage (Windows keeps these in its settings file). */
export function usePref<T>(key: string, def: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => {
    const raw = read(key);
    if (raw === null) return def;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return def;
    }
  });
  const set = useCallback(
    (x: T) => {
      setV(x);
      write(key, JSON.stringify(x));
    },
    [key],
  );
  return [v, set];
}
