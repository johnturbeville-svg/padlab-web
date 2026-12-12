// MASTER METER at the left of the MIXER (PADLAB for Windows MasterMeter): nine styles, picked from its title, kept per device.
import { useEffect, useRef, useState } from 'react';
import { getEngine } from '../transport';
import { openMenu } from '../menu';
import { segsFor } from './meters';

export const METER_STYLES = [
  ['led', 'LARGE LED'],
  ['bars', 'LED BARS'],
  ['vu', 'ANALOG VU'],
  ['specV', 'LED SPECTRUM ↕'],
  ['specH', 'LED SPECTRUM ↔'],
  ['curve', 'SPECTRUM CURVE'],
  ['scope', 'STEREO SCOPE'],
  ['loud', 'LOUDNESS HISTORY'],
  ['gram', 'SPECTROGRAM'],
] as const;
export type MeterStyle = (typeof METER_STYLES)[number][0];
const KEY = 'padlab.console.meterStyle';

const readStyle = (): MeterStyle => {
  try {
    const v = localStorage.getItem(KEY);
    return METER_STYLES.some(([k]) => k === v) ? (v as MeterStyle) : 'led';
  } catch {
    return 'led';
  }
};

const GREEN = '#3bd989',
  AMBER = '#ffb020',
  RED = '#ff4d4d',
  DARK = '#16171a',
  TEXT = '#c4c8ce';
const segColour = (k: number, segs: number) =>
  k >= segs * (30 / 32) ? RED : k >= segs * 0.75 ? AMBER : GREEN;
const lin2db = (v: number) => (v > 1e-6 ? 20 * Math.log10(v) : -120);

/** Log-spaced bands 31 Hz – 16 kHz; each band's level is its loudest bin (dB), tilted +3 dB / octave around 1 kHz. */
function bands(spec: Float32Array, sr: number, n: number): number[] {
  const out: number[] = [],
    binHz = sr / 2 / spec.length;
  for (let b = 0; b < n; b++) {
    const f0 = 31 * Math.pow(16000 / 31, b / n),
      f1 = 31 * Math.pow(16000 / 31, (b + 1) / n);
    let m = -140;
    for (let i = Math.max(1, Math.floor(f0 / binHz)); i <= Math.ceil(f1 / binHz) && i < spec.length; i++)
      m = Math.max(m, spec[i]!);
    out.push(m + 3 * Math.log2(Math.sqrt(f0 * f1) / 1000));
  }
  return out;
}

export function MasterMeter() {
  const [style, setStyle] = useState<MeterStyle>(readStyle);
  const cv = useRef<HTMLCanvasElement>(null);
  const peakRo = useRef<HTMLSpanElement>(null),
    lufsRo = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const c = cv.current,
      win = c?.ownerDocument.defaultView;
    if (!c || !win) return;
    const g = c.getContext('2d')!;
    let raf = 0,
      w = 0,
      h = 0,
      dpr = 1;
    const size = () => {
      const r = c.getBoundingClientRect();
      dpr = win.devicePixelRatio || 1;
      w = Math.max(1, Math.round(r.width));
      h = Math.max(1, Math.round(r.height));
      c.width = w * dpr;
      c.height = h * dpr;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.fillStyle = '#030304';
      g.fillRect(0, 0, w, h);
    };
    size();
    const ro = new (win as typeof globalThis).ResizeObserver(size);
    ro.observe(c);
    const specL = new Float32Array(2048),
      specR = new Float32Array(2048),
      spec = new Float32Array(2048),
      tdL = new Float32Array(4096),
      tdR = new Float32Array(4096);
    const hold = { l: 0, r: 0, lAt: 0, rAt: 0, shownL: 0, shownR: 0, vuL: -40, vuR: -40, peakDb: -120 };
    const specHold: number[] = [];
    const lufsHist: number[] = []; // short-term LUFS, 10 per second, last 2 minutes
    let lastHist = 0;

    const tick = (now: number) => {
      const e = getEngine(),
        st = e?.status(),
        an = e?.analysers;
      const pl = st?.masterPeakL ?? 0,
        pr = st?.masterPeakR ?? 0;
      hold.shownL = Math.max(pl, hold.shownL * 0.86);
      hold.shownR = Math.max(pr, hold.shownR * 0.86);
      for (const [k, v] of [
        ['l', pl],
        ['r', pr],
      ] as const) {
        const at = k === 'l' ? 'lAt' : 'rAt';
        if (v >= hold[k]) {
          hold[k] = v;
          hold[at] = now + 1500;
        } else if (now > hold[at]) hold[k] *= 0.92;
      }
      if (now - lastHist > 100) {
        lastHist = now;
        lufsHist.push(st && st.playing ? st.lufsS : -70);
        if (lufsHist.length > 1200) lufsHist.shift();
        const pk = lin2db(Math.max(hold.l, hold.r));
        if (peakRo.current)
          peakRo.current.textContent = pk <= -59.9 ? '−∞' : `${pk > 0 ? '+' : ''}${pk.toFixed(1)}`;
        if (lufsRo.current)
          lufsRo.current.textContent = st && st.playing && st.lufsS > -70 ? st.lufsS.toFixed(1) : '—';
      }
      // analysis feeds
      let haveSpec = false;
      if (an && ['specV', 'specH', 'curve', 'gram'].includes(style)) {
        an.left.getFloatFrequencyData(specL);
        an.right.getFloatFrequencyData(specR);
        for (let i = 0; i < spec.length; i++) {
          const p = (10 ** (specL[i]! / 10) + 10 ** (specR[i]! / 10)) / 2;
          spec[i] = p > 1e-14 ? 10 * Math.log10(p) : -140;
        }
        haveSpec = true;
      }
      if (an && (style === 'scope' || style === 'vu')) {
        an.left.getFloatTimeDomainData(tdL);
        an.right.getFloatTimeDomainData(tdR);
      }
      const sr = e?.context.sampleRate ?? 48000;

      if (style !== 'gram') {
        g.fillStyle = '#030304';
        g.fillRect(0, 0, w, h);
      }
      g.font = '700 14px var(--font-ui, system-ui)';
      g.textBaseline = 'middle';

      if (style === 'led' || style === 'bars') {
        const segs = 32,
          sides: [number, number][] = [
            [segsFor(hold.shownL), Math.max(0, segsFor(hold.l) - 1)],
            [segsFor(hold.shownR), Math.max(0, segsFor(hold.r) - 1)],
          ];
        if (style === 'led') {
          const scaleW = 34,
            colW = (w - scaleW - 12) / 2,
            segH = (h - 8) / segs;
          g.fillStyle = TEXT;
          g.textAlign = 'right';
          for (const db of [0, -6, -12, -24, -36, -48])
            g.fillText(`${db}`, scaleW - 4, h - 4 - ((db + 60) / 2) * segH);
          sides.forEach(([lit, pk], s) => {
            const x = scaleW + 4 + s * (colW + 4);
            for (let k = 0; k < segs; k++) {
              g.fillStyle = k < lit || (k === pk && hold[s ? 'r' : 'l'] > 0.001) ? segColour(k, segs) : DARK;
              g.fillRect(x, h - 4 - (k + 1) * segH + 1, colW, segH - 2);
            }
          });
        } else {
          const rows = 3,
            rowH = Math.min(46, (h - 30) / rows - 8),
            segW = (w - 30) / segs;
          const rms = segsFor(st?.masterRms ?? 0);
          [...sides, [rms, -1] as [number, number]].forEach(([lit, pk], r) => {
            const y = 8 + r * (rowH + 10);
            g.fillStyle = TEXT;
            g.textAlign = 'left';
            g.fillText(['L', 'R', 'RMS'][r]!, 2, y - 1 + rowH / 2 + 12 > h ? y : y + rowH / 2);
            for (let k = 0; k < segs; k++) {
              g.fillStyle = k < lit || k === pk ? segColour(k, segs) : DARK;
              g.fillRect(28 + k * segW, y, segW - 2, rowH);
            }
          });
        }
      } else if (style === 'vu') {
        // 0 VU = −18 dBFS, 300 ms ballistics, from the RMS of the last ~85 ms
        const rmsDb = (td: Float32Array) => {
          let s = 0;
          for (let i = 0; i < td.length; i++) s += td[i]! * td[i]!;
          return lin2db(Math.sqrt(s / td.length)) + 18;
        };
        const a = 1 - Math.exp(-16.7 / 300);
        hold.vuL += ((an ? rmsDb(tdL) : -40) - hold.vuL) * a;
        hold.vuR += ((an ? rmsDb(tdR) : -40) - hold.vuR) * a;
        const each = (h - 8) / 2;
        [hold.vuL, hold.vuR].forEach((vu, s) => {
          const y0 = 4 + s * each,
            cx = w / 2,
            cy = y0 + each * 0.92,
            rad = Math.min(w * 0.46, each * 0.8);
          g.fillStyle = '#f1e6c2';
          g.fillRect(4, y0, w - 8, each - 4);
          const ang = (v: number) => Math.PI * (1.25 + ((Math.max(-20, Math.min(3, v)) + 20) / 23) * 0.5);
          g.lineWidth = 3;
          for (const [from, to, col] of [
            [-20, 0, '#1b1b1b'],
            [0, 3, '#d0021b'],
          ] as const) {
            g.strokeStyle = col;
            g.beginPath();
            g.arc(cx, cy, rad, ang(from), ang(to));
            g.stroke();
          }
          g.fillStyle = '#1b1b1b';
          g.textAlign = 'center';
          for (const m of [-20, -10, -5, 0, 3]) {
            const t = ang(m);
            g.fillText(`${m}`, cx + Math.cos(t) * (rad - 16), cy + Math.sin(t) * (rad - 16));
          }
          g.fillText(s ? 'R' : 'L', 16, y0 + 14);
          g.strokeStyle = '#111';
          g.lineWidth = 2;
          g.beginPath();
          g.moveTo(cx, cy);
          const t = ang(vu);
          g.lineTo(cx + Math.cos(t) * rad, cy + Math.sin(t) * rad);
          g.stroke();
        });
      } else if ((style === 'specV' || style === 'specH') && haveSpec) {
        const n = 20,
          segs = 16,
          lv = bands(spec, sr, n);
        lv.forEach((db, b) => {
          const lit = Math.max(0, Math.min(segs, Math.round(((db + 80) / 70) * segs)));
          for (let k = 0; k < segs; k++) {
            g.fillStyle = k < lit ? segColour(k, segs) : DARK;
            if (style === 'specV') {
              const bw = (w - 4) / n,
                sh = (h - 24) / segs;
              g.fillRect(2 + b * bw, h - 22 - (k + 1) * sh + 1, bw - 2, sh - 2);
            } else {
              const bh = (h - 4) / n,
                sw = (w - 34) / segs;
              g.fillRect(32 + k * sw, 2 + (n - 1 - b) * bh, sw - 2, bh - 2);
            }
          }
        });
        g.fillStyle = TEXT;
        g.textAlign = 'center';
        if (style === 'specV')
          [
            ['100', 0.27],
            ['1k', 0.62],
            ['10k', 0.93],
          ].forEach(([t, x]) => g.fillText(t as string, (x as number) * w, h - 10));
        else {
          g.textAlign = 'left';
          [
            ['10k', 0.07],
            ['1k', 0.38],
            ['100', 0.73],
          ].forEach(([t, y]) => g.fillText(t as string, 0, (y as number) * h));
        }
      } else if (style === 'curve' && haveSpec) {
        const n = 64,
          lv = bands(spec, sr, n),
          yOf = (db: number) => h - 4 - Math.max(0, Math.min(1, (db + 90) / 80)) * (h - 8);
        lv.forEach((db, i) => (specHold[i] = Math.max(db, (specHold[i] ?? -140) - 0.4)));
        g.beginPath();
        g.moveTo(0, h);
        lv.forEach((db, i) => g.lineTo((i / (n - 1)) * w, yOf(db)));
        g.lineTo(w, h);
        g.closePath();
        const grad = g.createLinearGradient(0, 0, 0, h);
        grad.addColorStop(0, 'rgba(124,255,178,0.55)');
        grad.addColorStop(1, 'rgba(124,255,178,0.05)');
        g.fillStyle = grad;
        g.fill();
        g.strokeStyle = '#7cffb2';
        g.lineWidth = 2;
        g.stroke();
        g.fillStyle = '#e6e8eb';
        specHold.forEach((db, i) => g.fillRect((i / (n - 1)) * w - 1, yOf(db) - 1, 2, 2));
      } else if (style === 'scope') {
        const cx = w / 2,
          cy = (h - 26) / 2,
          r = Math.min(w, h - 26) / 2 - 6;
        g.strokeStyle = '#2e3036';
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(cx - r, cy);
        g.lineTo(cx + r, cy);
        g.moveTo(cx, cy - r);
        g.lineTo(cx, cy + r);
        g.stroke();
        g.fillStyle = 'rgba(124,255,178,0.7)';
        let sLR = 0,
          sLL = 0,
          sRR = 0;
        for (let i = 0; i < tdL.length; i += 2) {
          const l = an ? tdL[i]! : 0,
            rr = an ? tdR[i]! : 0;
          sLR += l * rr;
          sLL += l * l;
          sRR += rr * rr;
          const x = ((l - rr) / Math.SQRT2) * r * 1.4,
            y = ((l + rr) / Math.SQRT2) * r * 1.4;
          g.fillRect(cx + x, cy - y, 1.5, 1.5);
        }
        const corr = sLL > 1e-9 && sRR > 1e-9 ? sLR / Math.sqrt(sLL * sRR) : 1;
        const by = h - 18;
        g.fillStyle = DARK;
        g.fillRect(4, by, w - 8, 12);
        g.fillStyle = corr < 0 ? RED : GREEN;
        const mid = w / 2,
          end = mid + corr * (w / 2 - 6);
        g.fillRect(Math.min(mid, end), by, Math.abs(end - mid) || 2, 12);
      } else if (style === 'loud') {
        const yOf = (l: number) => 4 + Math.max(0, Math.min(1, -l / 36)) * (h - 8);
        const target = -14;
        g.strokeStyle = AMBER;
        g.setLineDash([4, 4]);
        g.beginPath();
        g.moveTo(0, yOf(target));
        g.lineTo(w - 20, yOf(target));
        g.stroke();
        g.setLineDash([]);
        g.strokeStyle = '#7cffb2';
        g.lineWidth = 2;
        g.beginPath();
        const n = lufsHist.length,
          span = w - 22;
        lufsHist.forEach((l, i) => {
          const x = span - ((n - 1 - i) / 1199) * span;
          if (i === 0) g.moveTo(x, yOf(l));
          else g.lineTo(x, yOf(l));
        });
        g.stroke();
        const m = st && st.playing ? st.lufsM : -70;
        g.fillStyle = DARK;
        g.fillRect(w - 16, 4, 12, h - 8);
        g.fillStyle = m > target ? AMBER : GREEN;
        g.fillRect(w - 16, yOf(m), 12, h - 4 - yOf(m));
        g.fillStyle = TEXT;
        g.textAlign = 'left';
        for (const l of [-6, -14, -24]) g.fillText(`${l}`, 2, yOf(l) - 9);
      } else if (style === 'gram' && haveSpec) {
        g.drawImage(c, dpr, 0, c.width - dpr, c.height, 0, 0, w - 1, h); // scroll left one pixel
        const binHz = sr / 2 / spec.length;
        for (let y = 0; y < h; y++) {
          const f = 31 * Math.pow(16000 / 31, 1 - y / h);
          const db =
            spec[Math.min(spec.length - 1, Math.max(1, Math.round(f / binHz)))]! + 3 * Math.log2(f / 1000);
          const t = Math.max(0, Math.min(1, (db + 90) / 70));
          g.fillStyle = t < 0.05 ? '#030304' : `hsl(${140 - t * 140}, 90%, ${Math.round(10 + t * 50)}%)`;
          g.fillRect(w - 1, y, 1, 1);
        }
      } else if (!an) {
        g.fillStyle = TEXT;
        g.textAlign = 'center';
        g.fillText('Press PLAY', w / 2, h / 2);
      }
      raf = win.requestAnimationFrame(tick);
    };
    raf = win.requestAnimationFrame(tick);
    return () => {
      win.cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [style]);

  const name = METER_STYLES.find(([k]) => k === style)![1];
  return (
    <div className="mx-mm" aria-label="Master meter">
      <button
        className="mx-mm-t"
        data-hint="MASTER METER: tap to pick a style (kept on this device)."
        onClick={(e) =>
          openMenu(e.currentTarget, [
            { header: 'MASTER METER' },
            ...METER_STYLES.map(([k, l]) => ({
              label: l,
              checked: k === style,
              action: () => {
                setStyle(k);
                try {
                  localStorage.setItem(KEY, k);
                } catch {
                  /* private mode: the style lasts for this visit */
                }
              },
            })),
          ])
        }
      >
        {name} ▾
      </button>
      <canvas ref={cv} className="mx-mm-c" data-style={style} />
      <div className="mx-mm-ro">
        <span className="pl-lcd-l">PEAK</span>
        <span className="pl-lcd-v" ref={peakRo}>
          −∞
        </span>
      </div>
      <div className="mx-mm-ro">
        <span className="pl-lcd-l">LUFS</span>
        <span className="pl-lcd-v" ref={lufsRo}>
          —
        </span>
      </div>
    </div>
  );
}
