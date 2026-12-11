import { withKey } from './keys';
import { useRef, useState, type CSSProperties, type PointerEvent as RPE } from 'react';

const RING = 2 * Math.PI * 26;

export interface ChromeKnobProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  format?: (v: number) => string;
  hint?: string;
  /** Called once when a drag or −/+ press starts (open an undo transaction here). */
  onBegin?: () => void;
  onChange: (v: number) => void;
  /** Called when the gesture ends (commit the transaction). */
  onCommit?: () => void;
}

/**
 * ChromeKnob (native Design System): chrome face, black pointer, 270° sweep, green ring,
 * LCD value below, −/+ buttons for touch, drag up/down, double-tap to type a value.
 */
export function ChromeKnob({
  label,
  value,
  min,
  max,
  step = 1,
  format = String,
  hint,
  onBegin,
  onChange,
  onCommit,
}: ChromeKnobProps) {
  const drag = useRef<{ y: number; v0: number } | null>(null);
  const [typing, setTyping] = useState(false);
  const lastTap = useRef(0);
  const clampSnap = (v: number) => Math.min(max, Math.max(min, Math.round(v / step) * step));
  const frac = (value - min) / (max - min || 1);
  const angle = -135 + 270 * frac;

  const down = (e: RPE<SVGSVGElement>) => {
    const now = performance.now();
    if (now - lastTap.current < 320) {
      setTyping(true);
      return;
    }
    lastTap.current = now;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { y: e.clientY, v0: value };
    onBegin?.();
  };
  const move = (e: RPE<SVGSVGElement>) => {
    if (!drag.current) return;
    // 160 px of travel covers the whole range; zoom-independent because clientY is screen pixels.
    const v = clampSnap(drag.current.v0 + ((drag.current.y - e.clientY) / 160) * (max - min));
    if (v !== value) onChange(v);
  };
  const up = () => {
    if (drag.current) {
      drag.current = null;
      onCommit?.();
    }
  };
  const nudge = (dir: number) => {
    onBegin?.();
    onChange(clampSnap(value + dir * step));
    onCommit?.();
  };

  return (
    <div
      className="pl-knob"
      data-hint={
        hint ?? `Drag up or down, or use − and +, to set ${label.toLowerCase()}. Double-tap to type.`
      }
    >
      <span className="pl-knob-label">{label}</span>
      <svg
        className="pl-knob-face"
        viewBox="0 0 64 64"
        role="slider"
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={format(value)}
        tabIndex={0}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
            e.preventDefault();
            nudge(1);
          }
          if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
            e.preventDefault();
            nudge(-1);
          }
        }}
      >
        <defs>
          <radialGradient id="pl-knob-face" cx="38%" cy="32%" r="75%">
            <stop offset="0" stopColor="#FFFFFF" />
            <stop offset=".45" stopColor="#D9DCE0" />
            <stop offset=".8" stopColor="#9DA2AA" />
            <stop offset="1" stopColor="#6E737B" />
          </radialGradient>
        </defs>
        <circle
          cx="32"
          cy="32"
          r="26"
          fill="none"
          stroke="#1A1C20"
          strokeWidth="6"
          strokeDasharray={`${0.75 * RING} ${RING}`}
          transform="rotate(135 32 32)"
        />
        <circle
          cx="32"
          cy="32"
          r="26"
          fill="none"
          stroke="var(--lcd-value)"
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={`${0.75 * RING * frac} ${RING}`}
          transform="rotate(135 32 32)"
        />
        <circle cx="32" cy="32" r="19" fill="url(#pl-knob-face)" stroke="#6E737B" />
        <line
          x1="32"
          y1="32"
          x2="32"
          y2="16"
          stroke="#111214"
          strokeWidth="4"
          strokeLinecap="round"
          transform={`rotate(${angle} 32 32)`}
        />
      </svg>
      {typing ? (
        <input
          className="pl-knob-input"
          type="number"
          autoFocus
          defaultValue={value}
          min={min}
          max={max}
          step={step}
          aria-label={`Type ${label}`}
          onBlur={(e) => {
            onBegin?.();
            onChange(clampSnap(Number(e.currentTarget.value)));
            onCommit?.();
            setTyping(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') setTyping(false);
          }}
        />
      ) : (
        <div className="pl-lcd pl-knob-lcd">
          <span className="pl-lcd-v">{format(value)}</span>
        </div>
      )}
      <div className="pl-knob-pm">
        <button className="pl-btn" onClick={() => nudge(-1)} aria-label={`${label} down`}>
          −
        </button>
        <button className="pl-btn" onClick={() => nudge(1)} aria-label={`${label} up`}>
          +
        </button>
      </div>
    </div>
  );
}

export interface PadButtonProps {
  color: string;
  lit: boolean;
  /** Alternate shading every 4 steps. */
  alt?: boolean;
  playhead?: boolean;
  selected?: boolean;
  /** 1–127; with colorBy="velocity" the colour dims with velocity. */
  velocity?: number;
  colorBy?: 'track' | 'velocity';
  label: string;
  onPress?: (e: RPE<HTMLDivElement>) => void;
}

/** PadButton: lit / idle / playhead / selected states from the native Design System. */
export function PadButton({
  color,
  lit,
  alt,
  playhead,
  selected,
  velocity = 100,
  colorBy = 'track',
  label,
  onPress,
}: PadButtonProps) {
  const c =
    lit && colorBy === 'velocity'
      ? `color-mix(in srgb, ${color} ${Math.round(20 + (velocity / 127) * 80)}%, #000)`
      : color;
  return (
    <div
      role="button"
      aria-pressed={lit}
      aria-label={label}
      tabIndex={-1}
      className={`pl-pad${alt ? ' alt' : ''}${lit ? ' lit' : ''}${playhead ? ' ph' : ''}${selected ? ' sel' : ''}`}
      style={{ '--c': c } as CSSProperties}
      onPointerDown={onPress}
    />
  );
}

export type ChipTone = 'chrome' | 'mute' | 'solo' | 'hc' | 'feel';

/** ToggleChip: black when off, chrome (or its colour) when on; always says ON or OFF in words. */
export function ToggleChip({
  label,
  on,
  tone = 'chrome',
  hint,
  onToggle,
  showState = true,
  ariaLabel,
}: {
  label: string;
  on: boolean;
  tone?: ChipTone;
  hint?: string;
  onToggle: () => void;
  showState?: boolean;
  /** Spoken name when the visible label is just a letter (M, S). */
  ariaLabel?: string;
}) {
  return (
    <button
      className={`pl-btn pl-chip tone-${tone}${on ? ' on' : ''}`}
      aria-pressed={on}
      aria-label={ariaLabel}
      data-hint={hint}
      onClick={onToggle}
    >
      {label}
      {showState ? (on ? ' ON' : ' OFF') : ''}
    </button>
  );
}

/** HeartButton: outline when off, filled #FF5FA2 when hearted. */
export function HeartButton({ on, onToggle, what }: { on: boolean; onToggle: () => void; what: string }) {
  return (
    <button
      className={`pl-heart${on ? ' on' : ''}`}
      aria-pressed={on}
      aria-label={on ? `Remove heart from ${what}` : `Heart ${what}`}
      data-hint={
        on
          ? `Hearted. Tap to remove ${what} from your hearted list.`
          : `Heart ${what} to find it fast in LIBRARY.`
      }
      onClick={onToggle}
    >
      {on ? '♥' : '♡'}
    </button>
  );
}

/** VrfxBadge: the VR.FX man in a silver plate (70 px desktop, 52 px in Touch Mode). */
export function VrfxBadge({ src = '/brand/vrfx-man.png', size }: { src?: string; size?: number }) {
  return (
    <span
      className="pl-badge"
      style={size ? ({ '--badge': `${size}px` } as CSSProperties) : undefined}
      data-hint="PADLAB by VR.FX"
    >
      <img src={src} alt="VR.FX" />
    </span>
  );
}

export interface ActionBarHandlers {
  undo?: () => void;
  redo?: () => void;
  copy?: () => void;
  paste?: () => void;
  duplicate?: () => void;
  delete?: () => void;
  quantize?: () => void;
  selectAll?: () => void;
}

/** ActionBar (Touch Mode): the keyboard shortcuts as big buttons. Buttons without a handler are disabled. */
export function ActionBar({
  handlers,
  shift,
  onShift,
}: {
  handlers: ActionBarHandlers;
  shift: boolean;
  onShift: () => void;
}) {
  const items: Array<[keyof ActionBarHandlers, string, string]> = [
    ['undo', '↶ UNDO', 'Undo the last change.'],
    ['redo', '↷ REDO', 'Redo what was undone.'],
    ['copy', 'COPY', 'Copy the selection.'],
    ['paste', 'PASTE', 'Paste at the cursor.'],
    ['duplicate', 'DUPLICATE', 'A copy of the selection right after it.'],
    ['delete', 'DELETE', 'Delete the selection.'],
    ['quantize', 'QUANTIZE', 'Snap the selected notes to the grid.'],
    ['selectAll', 'SELECT ALL', 'Select everything.'],
  ];
  return (
    <div className="pl-actionbar" role="toolbar" aria-label="Touch actions">
      {items.map(([k, label, hint]) => (
        <button
          key={k}
          className="pl-btn"
          disabled={!handlers[k]}
          onClick={handlers[k]}
          data-hint={withKey(hint, k)}
        >
          {label}
        </button>
      ))}
      <button
        className={`pl-btn${shift ? ' on' : ''}`}
        aria-pressed={shift}
        onClick={onShift}
        data-hint="SHIFT stays on for your next tap, like holding the Shift key."
      >
        SHIFT {shift ? 'ON' : 'OFF'}
      </button>
    </div>
  );
}
