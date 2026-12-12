// The MIXER's meter loop: reads the engine once per frame and lights every LedMeter under the screen (no React re-render).
import { useEffect, type RefObject } from 'react';
import type { EngineStatus } from '@padlab/engine';
import { getEngine } from '../transport';

const SEGS = 32;
interface MeterState {
  shown: number;
  peak: number;
  peakUntil: number;
  lit: number;
  pk: number;
}
const state = new WeakMap<HTMLElement, MeterState>();

/** Linear peak for a meter key: "t3" track 3, "b0" drums bus / "b1" return A / "b2" return B / "b3"… user buses, "mL" / "mR" master. */
export function levelOf(st: EngineStatus, key: string): number {
  if (key === 'mL') return st.masterPeakL;
  if (key === 'mR') return st.masterPeakR;
  const n = Number(key.slice(1));
  return key[0] === 't' ? st.trackPeak(n) : st.busPeak(n);
}

/** Segments lit for a linear level (2 dB each from −60 dB). */
export const segsFor = (v: number) =>
  v <= 1e-6 ? 0 : Math.max(0, Math.min(SEGS, Math.floor((20 * Math.log10(v) + 60) / 2)));

export function useMeterLoop(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = root.current;
    const win = el?.ownerDocument.defaultView;
    if (!el || !win) return;
    let raf = 0;
    const tick = () => {
      const st = getEngine()?.status();
      const now = win.performance.now();
      el.querySelectorAll<HTMLElement>('[data-meter]').forEach((m) => {
        let s = state.get(m);
        if (!s) state.set(m, (s = { shown: 0, peak: 0, peakUntil: 0, lit: -1, pk: -1 }));
        const v = st ? levelOf(st, m.dataset.meter!) : 0;
        s.shown = Math.max(v, s.shown * 0.86);
        if (s.shown < 0.001) s.shown = 0; // below −60 dB: rest, so the idle bar comes back
        if (v >= s.peak) {
          s.peak = v;
          s.peakUntil = now + 1500;
        } else if (now > s.peakUntil) s.peak *= 0.9;
        if (s.peak < 0.001) s.peak = 0;
        if (v > 1) m.classList.add('over'); // latched until tapped
        const lit = segsFor(s.shown),
          pk = s.peak > 0 ? Math.max(0, segsFor(s.peak) - 1) : -1;
        if (lit !== s.lit) {
          s.lit = lit;
          (m.querySelector('.mx-fill') as HTMLElement).style.clipPath =
            `inset(${100 - (lit / SEGS) * 100}% 0 0 0)`;
          m.classList.toggle('lit', lit > 0);
        }
        if (pk !== s.pk) {
          s.pk = pk;
          const p = m.querySelector('.mx-pk') as HTMLElement;
          p.style.display = pk < 0 ? 'none' : 'block';
          p.style.bottom = `${(pk / SEGS) * 100}%`;
          p.className = `mx-pk${pk >= 30 ? ' r' : pk >= 24 ? ' a' : ''}`;
        }
      });
      raf = win.requestAnimationFrame(tick);
    };
    raf = win.requestAnimationFrame(tick);
    return () => win.cancelAnimationFrame(raf);
  }, [root]);
}
