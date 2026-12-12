// MIXER pieces (PADLAB for Windows ConsoleScreen.cpp): the mini knob, the long-throw fader, the LED meter and the E badge.
import { useRef, useState } from 'react';
import { faderDb, faderPos } from '@padlab/model';
import { store } from '../state';

export const dbText = (db: number) =>
  db <= -59.9 ? '−∞' : `${db > 0.05 ? '+' : db < -0.05 ? '−' : ''}${Math.abs(db).toFixed(1)} dB`;
export const panText = (p: number) =>
  Math.abs(p) < 0.005 ? 'C' : `${p < 0 ? 'L' : 'R'}${Math.round(Math.abs(p) * 100)}`;
export const hzText = (hz: number) =>
  hz >= 1000 ? `${(hz / 1000).toFixed(hz >= 10000 ? 0 : 1).replace(/\.0$/, '')}k` : `${Math.round(hz)}`;

/**
 * A small chrome knob with a green ring (Mixer.dc.html). Drag up / down (Shift = fine), wheel, arrows;
 * double-click resets. One undo step per gesture. The label shows the value while it moves.
 */
export function MiniKnob({
  label,
  value,
  min,
  max,
  def,
  onChange,
  undo,
  show,
  hint,
  step = (max - min) / 50,
  ariaLabel,
}: {
  label: string;
  /** For screen readers when the label is short ("A" → "SEND A"). */
  ariaLabel?: string;
  value: number;
  min: number;
  max: number;
  def: number;
  onChange: (v: number) => void;
  undo: string;
  show: (v: number) => string;
  hint?: string;
  step?: number;
}) {
  const drag = useRef<{ y: number; v: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const t = (Math.max(min, Math.min(max, value)) - min) / (max - min),
    deg = t * 270;
  const set = (v: number) => onChange(Math.max(min, Math.min(max, v)));
  const once = (v: number) => {
    store.begin(undo);
    set(v);
    store.commit();
  };
  return (
    <div
      className="mx-knob"
      role="slider"
      tabIndex={0}
      aria-label={ariaLabel ?? label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(value * 100) / 100}
      aria-valuetext={show(value)}
      data-hint={`${ariaLabel ?? label} ${show(value)}${hint ? `: ${hint}` : ''} — drag up / down (Shift = fine), double-click resets.`}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { y: e.clientY, v: value };
        setBusy(true);
        store.begin(undo);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d) set(d.v + ((d.y - e.clientY) / 150) * (max - min) * (e.shiftKey ? 0.2 : 1));
      }}
      onPointerUp={() => {
        if (!drag.current) return;
        drag.current = null;
        setBusy(false);
        store.commit();
      }}
      onDoubleClick={() => once(def)}
      onWheel={(e) => once(value + (e.deltaY < 0 ? step : -step))}
      onKeyDown={(e) => {
        const d =
          e.key === 'ArrowUp' || e.key === 'ArrowRight'
            ? 1
            : e.key === 'ArrowDown' || e.key === 'ArrowLeft'
              ? -1
              : 0;
        if (!d) return;
        e.preventDefault();
        once(value + d * step);
      }}
    >
      <div
        className="mx-ring"
        style={{
          background: `conic-gradient(from 225deg, #7CFFB2 0deg ${deg}deg, #24262B ${deg}deg 270deg, transparent 270deg 360deg)`,
        }}
      >
        <div className="mx-cap" style={{ transform: `rotate(${-135 + deg}deg)` }}>
          <span />
        </div>
      </div>
      <span className={`mx-kl${busy ? ' val' : ''}`}>{busy ? show(value) : label}</span>
    </div>
  );
}

/** The long-throw fader (0 dB at 3/4, +6 dB at the top). Tap away from the cap jumps there; double-click = 0 dB. */
export function Fader({ name, db, onChange }: { name: string; db: number; onChange: (db: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; p: number } | null>(null);
  const pos = faderPos(db);
  const posAt = (clientY: number) => {
    const r = ref.current!.getBoundingClientRect();
    return ((r.bottom - 18 - clientY) / Math.max(1, r.height - 36)) * 100;
  };
  const set = (p: number) => onChange(Math.round(faderDb(Math.max(0, Math.min(100, p))) * 10) / 10);
  return (
    <div
      className="mx-fader"
      ref={ref}
      role="slider"
      tabIndex={0}
      aria-label={`${name} volume`}
      aria-valuetext={dbText(db)}
      aria-valuemin={-60}
      aria-valuemax={6}
      aria-valuenow={Math.max(-60, db)}
      data-hint="Volume. Drag (Shift = fine), tap the track to jump, double-click = 0 dB."
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        store.begin(`${name} volume`);
        let p = pos;
        const r = ref.current!.getBoundingClientRect(),
          capY = r.bottom - 18 - (pos / 100) * (r.height - 36);
        if (Math.abs(e.clientY - capY) > 20) {
          p = posAt(e.clientY);
          set(p);
        }
        drag.current = { y: e.clientY, p };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const travel = Math.max(1, ref.current!.getBoundingClientRect().height - 36);
        set(d.p + ((d.y - e.clientY) / travel) * 100 * (e.shiftKey ? 0.2 : 1));
      }}
      onPointerUp={() => {
        if (!drag.current) return;
        drag.current = null;
        store.commit();
      }}
      onDoubleClick={() => {
        store.begin(`${name} volume 0 dB`);
        onChange(0);
        store.commit();
      }}
      onKeyDown={(e) => {
        const d = e.key === 'ArrowUp' ? 0.5 : e.key === 'ArrowDown' ? -0.5 : 0;
        if (!d) return;
        e.preventDefault();
        store.begin(`${name} volume`);
        onChange(Math.max(-60, Math.min(6, Math.round((Math.max(-60, db) + d) * 10) / 10)));
        store.commit();
      }}
    >
      <div className="mx-slot" />
      <div className="mx-zero" />
      <div className="mx-capf" style={{ bottom: `calc(${(pos / 100).toFixed(4)} * (100% - 36px) + 1px)` }} />
    </div>
  );
}

/**
 * LED meter: 32 segments of 2 dB (−60 … +4 dB), green / amber from −12 dB / red over 0 dB, peak hold 1.5 s and an OVER light
 * that stays lit until tapped. At rest one bar stays lit: red = muted, blue = nothing to play yet, green = has sound.
 * The MIXER's meter loop (meters.ts) drives it through data-meter.
 */
export function LedMeter({ meter, rest }: { meter: string; rest: 'r' | 'b' | 'g' }) {
  return (
    <div
      className="mx-led"
      data-meter={meter}
      data-rest={rest}
      aria-hidden="true"
      onPointerDown={(e) => e.currentTarget.classList.remove('over')}
    >
      <i className="mx-over" />
      <div className="mx-col">
        <b className="mx-fill" />
        <s className="mx-pk" />
        <u className="mx-idle" />
        <em className="mx-0db" />
      </div>
    </div>
  );
}

/** The strip's E: glows green while any of its effects is on; dim / red outline when they are all off. */
export function EBadge({
  on,
  dimmed,
  name,
  onClick,
}: {
  on: boolean;
  dimmed: boolean;
  name: string;
  onClick: () => void;
}) {
  return (
    <button
      className={`mx-e${on && !dimmed ? ' on' : on ? ' dim' : ' off'}`}
      aria-label={`${name} effects`}
      aria-pressed={on && !dimmed}
      data-hint={`E = ${name}'s effects: ${on ? 'on (green). Tap to turn them all off.' : 'all off (red). Tap to turn them all on.'}${dimmed ? ' (DISABLE ALL FX is on.)' : ''}`}
      onClick={onClick}
    >
      E
    </button>
  );
}
