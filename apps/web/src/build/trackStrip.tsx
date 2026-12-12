/** Track controls shared by BEAT GRID and PIANO GRID (Windows: volume knob, E, M, S and the ⋯ track menu). */
import { useEffect, useRef, type CSSProperties } from 'react';
import {
  clearRow,
  cutsItself,
  faderDb,
  faderPos,
  fillEach,
  removeTrack,
  TRACK_ICONS,
  type Song,
  type Track,
} from '@padlab/model';
import { store } from '../state';
import { openMenu, type MenuItem } from '../menu';
import { openSoundPicker, type SoundAction } from './SoundPicker';
import { openEditSound } from './EditSound';
import { bounceInPlace, freezeTrack, isBusy, unfreezeTrack } from './trackJobs';

export const dbText = (db: number) => (db <= -59.9 ? '−∞' : `${db > 0 ? '+' : ''}${db.toFixed(1)}`);

function editTrack(t: Track, label: string, fn: (x: Track) => unknown) {
  store.edit(label, (d) => {
    const x = d.tracks.find((y) => y.id === t.id);
    if (x) fn(x);
  });
}

/** FREEZE / BOUNCE IN PLACE ride along in the sound menu (Windows soundMenu). */
export function soundActionsFor(t: Track, say: (m: string) => void): SoundAction[] {
  return [
    t.freeze
      ? { label: 'UNFREEZE (the instrument and its effects play again)', run: () => unfreezeTrack(t.id) }
      : {
          label: 'FREEZE (play it as audio: less CPU)',
          disabled: isBusy(),
          run: () => void freezeTrack(t.id, say),
        },
    {
      label: 'BOUNCE IN PLACE (new audio lane, track muted)',
      disabled: isBusy(),
      run: () => void bounceInPlace(t.id, say),
    },
  ];
}

/** The ⋯ button: everything you can do to a track, in one place. */
/** `pattern`: on BEAT GRID, the Pattern and pad velocity the FILL items use. */
export function openTrackMenu(
  t: Track,
  el: Element,
  say: (m: string) => void,
  pattern?: { bi: number; vel: number },
) {
  const fills: MenuItem[] = pattern
    ? [
        { sep: true },
        ...[2, 4, 8].map((n) => ({
          label: `FILL EACH ${n} STEPS`,
          action: () =>
            store.edit(`Fill each ${n} steps on ${t.name}`, (d) => {
              fillEach(d as Song, pattern.bi, t.id, n, pattern.vel);
            }),
        })),
        {
          label: 'CLEAR ROW',
          action: () =>
            store.edit(`Clear ${t.name}`, (d) => {
              clearRow(d as Song, pattern.bi, t.id);
            }),
        },
      ]
    : [];
  openMenu(el, [
    { header: t.name },
    {
      label: t.solo ? 'UNSOLO' : 'SOLO',
      action: () => editTrack(t, `${t.solo ? 'Unsolo' : 'Solo'} ${t.name}`, (x) => (x.solo = !x.solo)),
    },
    {
      label: t.mute ? 'UNMUTE' : 'MUTE',
      action: () => editTrack(t, `${t.mute ? 'Unmute' : 'Mute'} ${t.name}`, (x) => (x.mute = !x.mute)),
    },
    { label: 'CHANGE SOUND...', action: () => openSoundPicker(t.id) },
    {
      label: 'EDIT SOUND...',
      hint: 'Tune, attack, decay, sustain, release and glide of this sound (double-click the track name).',
      action: () => openEditSound(t.id),
    },
    {
      label: 'ICON...',
      hint: 'The picture beside the name: automatic from the sound, or one you choose.',
      action: () =>
        openMenu(el, [
          { header: `ICON · ${t.name}` },
          {
            label: 'AUTOMATIC (FROM THE SOUND)',
            checked: !t.icon,
            action: () => editTrack(t, `Automatic icon for ${t.name}`, (x) => delete x.icon),
          },
          ...TRACK_ICONS.map(([k, name]) => ({
            label: name,
            checked: t.icon === k,
            action: () => editTrack(t, `Icon ${name.toLowerCase()} for ${t.name}`, (x) => (x.icon = k)),
          })),
        ]),
    },
    {
      label: 'CUT ITSELF',
      checked: cutsItself(t),
      hint: 'A new note stops the one before (on for 808, sub and bass tracks to start with): no muddy overlapping tails.',
      action: () =>
        editTrack(
          t,
          `CUT ITSELF ${cutsItself(t) ? 'off' : 'on'} for ${t.name}`,
          (x) => (x.cutItself = !cutsItself(x)),
        ),
    },
    ...fills,
    { sep: true },
    t.freeze
      ? { label: 'UNFREEZE', action: () => unfreezeTrack(t.id) }
      : {
          label: 'FREEZE (play it as audio: less CPU)',
          disabled: isBusy(),
          action: () => void freezeTrack(t.id, say),
        },
    {
      label: 'BOUNCE IN PLACE (new audio lane, track muted)',
      disabled: isBusy(),
      action: () => void bounceInPlace(t.id, say),
    },
    { sep: true },
    {
      label: 'REMOVE TRACK',
      action: () => {
        let why: string | null = null;
        store.edit(`Remove ${t.name}`, (d) => {
          why = removeTrack(d as Song, t.id);
        });
        say(why ?? 'Track removed. Ctrl+Z brings it back.');
      },
    },
  ]);
}

/** E: all of the track's effects off / on (same as MIXER). */
export function toggleTrackFx(t: Track, say: (m: string) => void) {
  if (!t.inserts.length) return say(`${t.name} has no effects yet: add them on MIXER (+ FX).`);
  const anyOn = t.inserts.some((i) => !i.bypass);
  editTrack(t, `Turn ${t.name} effects ${anyOn ? 'off' : 'on'}`, (x) =>
    x.inserts.forEach((i) => (i.bypass = anyOn)),
  );
}

/** The E, M, S and ⋯ buttons. */
export function TrackButtons({
  t,
  bypass,
  say,
  onMenu,
}: {
  t: Track;
  bypass: boolean;
  say: (m: string) => void;
  onMenu?: (el: Element) => void;
}) {
  const hasFx = t.inserts.length > 0,
    fxOn = hasFx && t.inserts.some((i) => !i.bypass) && !bypass;
  return (
    <>
      <button
        className={`pl-btn bg-sbtn fx${hasFx ? (fxOn ? ' on' : ' off') : ''}`}
        aria-label={`${t.name} effects`}
        aria-pressed={fxOn}
        data-hint="E = this track's effects: green while on, red while bypassed. Tap to turn them all off / on (same as MIXER)."
        onClick={() => toggleTrackFx(t, say)}
      >
        E
      </button>
      <button
        className={`pl-btn bg-sbtn m${t.mute ? ' on' : ''}`}
        aria-label={`Mute ${t.name}`}
        aria-pressed={t.mute}
        data-hint="M = mute this track."
        onClick={() => editTrack(t, `${t.mute ? 'Unmute' : 'Mute'} ${t.name}`, (x) => (x.mute = !x.mute))}
      >
        M
      </button>
      <button
        className={`pl-btn bg-sbtn s${t.solo ? ' on' : ''}`}
        aria-label={`Solo ${t.name}`}
        aria-pressed={t.solo}
        data-hint="S = solo: hear only soloed tracks."
        onClick={() => editTrack(t, `${t.solo ? 'Unsolo' : 'Solo'} ${t.name}`, (x) => (x.solo = !x.solo))}
      >
        S
      </button>
      <button
        className="pl-btn bg-sbtn more"
        aria-label={`${t.name} track menu`}
        data-hint="Track menu: solo, mute, change sound, freeze, bounce in place, remove."
        onClick={(e) => (onMenu ? onMenu(e.currentTarget) : openTrackMenu(t, e.currentTarget, say))}
      >
        ⋮
      </button>
    </>
  );
}

/** The track's fader as a knob (Windows VolumeKnob): drag up/down (Shift = fine), wheel, double-click = 0 dB. */
export function VolKnob({ t, size, say }: { t: Track; size: number; say: (m: string) => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ y: number; p0: number } | null>(null);
  const pos = faderPos(t.fader);
  const setPos = (p: number) => {
    const db = Math.round(faderDb(Math.max(0, Math.min(100, p))) * 10) / 10;
    store.edit(`Volume ${t.name}`, (d) => {
      const x = d.tracks.find((y) => y.id === t.id);
      if (x) x.fader = Math.max(-120, db);
    });
  };
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      setPos(faderPos(store.get().tracks.find((x) => x.id === t.id)?.fader ?? 0) + (e.deltaY < 0 ? 1 : -1));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  });
  const a0 = -135,
    a = a0 + (270 * pos) / 100;
  const r = 40,
    arc = (from: number, to: number) => {
      const p = (deg: number) => [
        50 + r * Math.sin((deg * Math.PI) / 180),
        50 - r * Math.cos((deg * Math.PI) / 180),
      ];
      const [x1, y1] = p(from),
        [x2, y2] = p(to);
      return `M${x1} ${y1} A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x2} ${y2}`;
    };
  return (
    <button
      ref={ref}
      className="bg-sbtn bg-vol"
      style={{ width: size, height: size, '--c': t.color } as CSSProperties}
      aria-label={`${t.name} volume ${dbText(t.fader)} dB`}
      data-hint="VOLUME: drag up or down (SHIFT = fine), mouse wheel for small steps, double-click for 0 dB. Same as the MIXER fader."
      title={`${dbText(t.fader)} dB`}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { y: e.clientY, p0: pos };
        store.begin(`Volume ${t.name}`);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        setPos(d.p0 + ((d.y - e.clientY) / (e.shiftKey ? 600 : 150)) * 100);
      }}
      onPointerUp={() => {
        if (!drag.current) return;
        drag.current = null;
        store.commit();
        say(`${t.name} volume ${dbText(store.get().tracks.find((x) => x.id === t.id)?.fader ?? 0)} dB`);
      }}
      onDoubleClick={() => {
        setPos(75);
        say(`${t.name} volume 0.0 dB`);
      }}
    >
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <path d={arc(a0, 135)} stroke="#2A2C31" strokeWidth="10" fill="none" strokeLinecap="round" />
        {pos > 0.5 && (
          <path d={arc(a0, a)} stroke="var(--c)" strokeWidth="10" fill="none" strokeLinecap="round" />
        )}
        <circle cx="50" cy="50" r="27" fill="url(#bgKnob)" stroke="#000" strokeWidth="2" />
        <line
          x1="50"
          y1="50"
          x2={50 + 22 * Math.sin((a * Math.PI) / 180)}
          y2={50 - 22 * Math.cos((a * Math.PI) / 180)}
          stroke="#fff"
          strokeWidth="6"
          strokeLinecap="round"
        />
        <defs>
          <linearGradient id="bgKnob" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#5A5D66" />
            <stop offset="1" stopColor="#1A1B1F" />
          </linearGradient>
        </defs>
      </svg>
    </button>
  );
}
