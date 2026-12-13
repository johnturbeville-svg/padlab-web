// LIVE PADS (PADLAB for Windows LivePadsScreen, F2): the performance kit, the key's 8 chords, note pads in the song key
// and KEYS for the PC keyboard; REPEAT, ARP, CAPTURE, REC mode and the USB MIDI keyboard. Everything plays through live.ts.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { ChromeButton, useHint } from '@padlab/ui-kit';
import {
  isKitTrack,
  keyChords,
  LIVE_KIT,
  noteName,
  notePads,
  QWERTY_ROW,
  qwertySemitone,
  REC_MODES,
  RIDE_BELL,
  type KitPiece,
} from '@padlab/model';
import { store, useSong } from '../state';
import { openMenu } from '../menu';
import { recordMenu } from './recMenu';
import {
  ARP_MODES,
  allNotesOff,
  capture,
  chordOff,
  chordOn,
  connectMidi,
  liveTarget,
  noteOff,
  noteOn,
  onLight,
  pieceTrack,
  QUANTIZE,
  RATES,
  setLive,
  useLive,
  useMidi,
} from './live';

const ROMAN_MAJOR = ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°', 'I'];
const ROMAN_MINOR = ['i', 'ii°', 'III', 'iv', 'v', 'VI', 'VII', 'i'];
const VELS = [64, 80, 100, 127];
const W = 12.2,
  H = 4.2; // the kit's design space

/** Pointer handlers for a pad: press = play under this finger, lift / leave = release. */
function padHandlers(
  down: (src: string, e: React.PointerEvent<HTMLElement>) => void,
  up: (src: string) => void,
) {
  return {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.button > 0) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      down(`p${e.pointerId}`, e);
    },
    onPointerUp: (e: React.PointerEvent) => up(`p${e.pointerId}`),
    onPointerCancel: (e: React.PointerEvent) => up(`p${e.pointerId}`),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  };
}

export function LivePadsScreen({ touch = false }: { touch?: boolean }) {
  const song = useSong((s) => s);
  const live = useLive();
  const midi = useMidi();
  const { say } = useHint();
  const [lit, setLit] = useState<Set<string>>(() => new Set());
  const root = useRef<HTMLDivElement>(null);
  useEffect(
    () =>
      onLight(({ trackId, pitch, on }) =>
        setLit((s) => {
          const n = new Set(s);
          const kit = store.get().tracks.find((t) => t.id === trackId);
          const keys = [`${trackId}:${pitch}`, ...(kit && isKitTrack(kit) ? [`kit:${pitch}`] : [])]; // only drums light the kit
          for (const k of keys) {
            if (on) n.add(k);
            else n.delete(k);
          }
          return n;
        }),
      ),
    [],
  );
  useEffect(() => allNotesOff, []); // leaving LIVE PADS lets go of everything
  // The screen fills the window down to the footer: the pads get every pixel there is.
  const [h, setH] = useState(560);
  useLayoutEffect(() => {
    const el = root.current,
      win = el?.ownerDocument.defaultView;
    if (!el || !win) return;
    const fit = () => {
      const z = Number(el.ownerDocument.body.style.zoom || 1),
        foot = el.ownerDocument.querySelector('.foot')?.getBoundingClientRect().height ?? 80;
      setH(Math.max(360, (win.innerHeight - el.getBoundingClientRect().top - win.scrollY - foot - 14) / z));
    };
    fit();
    const ro = new (win as typeof globalThis).ResizeObserver(fit);
    const f = el.ownerDocument.querySelector('.foot');
    if (f) ro.observe(f);
    win.addEventListener('resize', fit);
    return () => {
      ro.disconnect();
      win.removeEventListener('resize', fit);
    };
  }, []);

  const target = liveTarget();
  const showKeys = live.keys ?? !(touch && h < 480);
  const tt = song.tracks.find((t) => t.id === target);
  const key = song.notebook.key;
  const vel = live.vel;
  const octave = live.octave;

  // PC keyboard (Windows map): A-row white keys, W-row black keys from C of the octave; Z / X = octave down / up.
  useEffect(() => {
    const win = root.current?.ownerDocument.defaultView ?? window;
    const typing = (t: EventTarget | null) =>
      /INPUT|TEXTAREA|SELECT/.test((t as HTMLElement | null)?.tagName ?? '');
    const down = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
      const k = e.key.toLowerCase();
      if (k === 'z' || k === 'x') {
        e.preventDefault();
        if (!e.repeat) setLive({ octave: Math.max(0, Math.min(7, octave + (k === 'z' ? -1 : 1))) });
        return;
      }
      const semi = qwertySemitone(k);
      if (semi < 0) return;
      e.preventDefault();
      if (e.repeat) return; // still held
      const t = liveTarget();
      noteOn(`key:${e.code}`, t, Math.min(127, 12 * (octave + 1) + semi), vel);
    };
    const up = (e: KeyboardEvent) => noteOff(`key:${e.code}`);
    const blur = () => allNotesOff();
    win.addEventListener('keydown', down);
    win.addEventListener('keyup', up);
    win.addEventListener('blur', blur);
    return () => {
      win.removeEventListener('keydown', down);
      win.removeEventListener('keyup', up);
      win.removeEventListener('blur', blur);
    };
  }, [octave, vel]);

  // ---------- controls ----------
  const pick = (el: Element) =>
    openMenu(el, [
      { header: 'NOTES, CHORDS, KEYS and MIDI play' },
      ...song.tracks
        .filter((t) => !isKitTrack(t))
        .map((t) => ({ label: t.name, checked: t.id === target, action: () => setLive({ target: t.id }) })),
    ]);
  const recLabel = `${REC_MODES.find((m) => m.id === live.recMode)!.name} · ${QUANTIZE.find(([, q]) => q === live.recQuantize)?.[0] ?? 'OFF'}`;
  // ---------- the kit ----------
  const piece = (p: KitPiece) => {
    const own = song.tracks.some((t) => isKitTrack(t) && t.kitPiece === p.note);
    const play = (src: string, note: number) => {
      const t = pieceTrack(note);
      if (!t) return say('This song has no drum kit track: add one on BEAT GRID (+ ADD TRACK, a kit piece).');
      noteOn(src, t, note, vel, true);
    };
    // the kit fills its box: places stretch with the box, the pieces stay round (--s = px per layout unit)
    const style: CSSProperties = {
      left: `calc(${(p.x / W) * 100}% - ${p.r} * var(--s))`,
      top: `calc(${(p.y / H) * 100}% - ${p.r} * var(--s))`,
      width: `calc(${2 * p.r} * var(--s))`,
      height: `calc(${2 * p.r} * var(--s))`,
    };
    return (
      <div
        key={p.note}
        role="button"
        tabIndex={-1}
        aria-label={p.name}
        className={`lp-piece ${p.shape}${lit.has(`kit:${p.note}`) || (p.shape === 'ride' && lit.has(`kit:${RIDE_BELL}`)) ? ' lit' : ''}${own ? '' : ' borrowed'}`}
        style={style}
        data-hint={`${p.name}${p.shape === 'ride' ? ' (the dome plays the bell)' : ''}${own ? '' : ': plays through the kit; recording adds a track for it'}.`}
        {...padHandlers(
          (src, e) => {
            let note = p.note;
            if (p.shape === 'ride') {
              const r = e.currentTarget.getBoundingClientRect();
              const d =
                Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2)) /
                (r.width / 2);
              if (d < 0.32) note = RIDE_BELL; // the dome
            }
            play(src, note);
          },
          (src) => noteOff(src),
        )}
      >
        <span className="lp-pname">{p.name}</span>
      </div>
    );
  };

  // ---------- chords and note pads ----------
  const chords = keyChords(key, octave);
  const roman = key.scale === 'major' ? ROMAN_MAJOR : ROMAN_MINOR;
  const pads = notePads(key, octave);
  const keyName = `${noteName(key.root + 60).replace(/\d+$/, '')} ${key.scale === 'major' ? 'MAJOR' : 'MINOR'}`;

  // ---------- KEYS: two octaves and a bit, letters of the PC keys on them ----------
  const base = 12 * (octave + 1);
  const keys = Array.from({ length: 29 }, (_, k) => base + k);
  const whites = keys.filter((n) => ![1, 3, 6, 8, 10].includes(n % 12));
  const letter = (n: number) => QWERTY_ROW[n - base]?.toUpperCase() ?? '';

  return (
    <div
      className={`livepads${touch ? ' touch' : ''} view-${live.view}`}
      ref={root}
      style={{ '--lph': `${h}px` } as CSSProperties}
    >
      <div className="lp-head">
        <button
          className="pl-lcd bg-lcd lp-lcd"
          data-hint="The track the NOTES, CHORDS, KEYS and a MIDI keyboard play."
          onClick={(e) => pick(e.currentTarget)}
        >
          <span className="pl-lcd-l">PLAYS ▾</span>
          <span className="pl-lcd-v">{tt?.name ?? '—'}</span>
        </button>
        <span className="lp-grp">
          <ChromeButton
            className="small"
            aria-label="Octave down"
            data-hint="Octave down (Z)."
            disabled={octave <= 0}
            onClick={() => setLive({ octave: octave - 1 })}
          >
            −
          </ChromeButton>
          <span
            className="pl-lcd bg-lcd lp-oct"
            data-hint="The octave the NOTES, CHORDS and KEYS start from (Z / X)."
          >
            <span className="pl-lcd-l">OCT</span>
            <span className="pl-lcd-v">C{octave}</span>
          </span>
          <ChromeButton
            className="small"
            aria-label="Octave up"
            data-hint="Octave up (X)."
            disabled={octave >= 7}
            onClick={() => setLive({ octave: octave + 1 })}
          >
            +
          </ChromeButton>
        </span>
        <button
          className="pl-lcd bg-lcd lp-lcd sm"
          data-hint="How hard the pads and keys play (pads can't feel how hard you tap)."
          onClick={(e) =>
            openMenu(
              e.currentTarget,
              VELS.map((v) => ({
                label: `VELOCITY ${v}`,
                checked: v === vel,
                action: () => setLive({ vel: v }),
              })),
            )
          }
        >
          <span className="pl-lcd-l">VEL ▾</span>
          <span className="pl-lcd-v">{vel}</span>
        </button>
        <ChromeButton
          on={live.repeat}
          aria-pressed={live.repeat}
          data-hint="REPEAT (Note Repeat): hold a pad and it plays again and again at the RATE; on the beat while the song plays."
          onClick={() => setLive({ repeat: !live.repeat })}
        >
          REPEAT
        </ChromeButton>
        <ChromeButton
          on={live.arp}
          aria-pressed={live.arp}
          data-hint="ARP: hold notes or a chord and they play one after another at the RATE, in the ARP order."
          onClick={() => setLive({ arp: !live.arp })}
        >
          ARP
        </ChromeButton>
        <button
          className="pl-lcd bg-lcd lp-lcd sm"
          data-hint="RATE of REPEAT and ARP."
          onClick={(e) =>
            openMenu(
              e.currentTarget,
              RATES.map(([n], i) => ({
                label: n,
                checked: i === live.rate,
                action: () => setLive({ rate: i }),
              })),
            )
          }
        >
          <span className="pl-lcd-l">RATE ▾</span>
          <span className="pl-lcd-v">{RATES[live.rate]![0]}</span>
        </button>
        <button
          className="pl-lcd bg-lcd lp-lcd"
          data-hint="ARP order and how many octaves it climbs."
          onClick={(e) =>
            openMenu(e.currentTarget, [
              { header: 'ARP ORDER' },
              ...ARP_MODES.map((n, i) => ({
                label: n,
                checked: i === live.arpMode,
                action: () => setLive({ arpMode: i }),
              })),
              { sep: true },
              ...[1, 2, 3, 4].map((o) => ({
                label: `${o} OCTAVE${o > 1 ? 'S' : ''}`,
                checked: o === live.arpOct,
                action: () => setLive({ arpOct: o }),
              })),
            ])
          }
        >
          <span className="pl-lcd-l">ARP ▾</span>
          <span className="pl-lcd-v">
            {ARP_MODES[live.arpMode]} · {live.arpOct}
          </span>
        </button>
        <ChromeButton
          data-hint="CAPTURE: what you just played (REC can stay off) becomes a new Pattern."
          onClick={() => {
            const r = capture();
            say(
              r
                ? `Captured ${r.notes} notes into a new ${r.bars}-bar Pattern. Ctrl+Z undoes it.`
                : 'Nothing to capture yet: play something on the pads, the keys or a MIDI keyboard first.',
            );
          }}
        >
          CAPTURE
        </ChromeButton>
        <button
          className="pl-lcd bg-lcd lp-lcd"
          data-hint="How ● REC records into the Pattern (also: right-click or hold ● REC)."
          onClick={(e) => recordMenu(e.currentTarget)}
        >
          <span className="pl-lcd-l">REC ▾</span>
          <span className="pl-lcd-v">{recLabel}</span>
        </button>
        <ChromeButton
          on={midi.status === 'on' && midi.inputs.length > 0}
          data-hint={
            midi.status === 'on'
              ? midi.inputs.length
                ? `USB MIDI: ${midi.inputs.join(', ')} plays the selected track (sustain pedal too; Start / Stop drive the transport).`
                : 'MIDI is on: plug in a USB keyboard and it plays at once.'
              : 'MIDI: tap to connect a USB MIDI keyboard (the browser asks once).'
          }
          onClick={() => void connectMidi().then(say)}
        >
          {midi.status === 'on' ? (midi.inputs.length ? `MIDI ● ${midi.inputs.length}` : 'MIDI ○') : 'MIDI'}
        </ChromeButton>
        <button
          className="pl-lcd bg-lcd lp-lcd sm"
          data-hint="Show the drums and the notes side by side, or one of them big."
          onClick={(e) =>
            openMenu(e.currentTarget, [
              { label: 'BOTH', checked: live.view === 'both', action: () => setLive({ view: 'both' }) },
              { label: 'DRUMS', checked: live.view === 'drums', action: () => setLive({ view: 'drums' }) },
              { label: 'NOTES', checked: live.view === 'notes', action: () => setLive({ view: 'notes' }) },
              { sep: true },
              {
                label: 'KEYS (piano)',
                checked: showKeys,
                hint: 'The on-screen piano. The PC keyboard plays either way.',
                action: () => setLive({ keys: !showKeys }),
              },
            ])
          }
        >
          <span className="pl-lcd-l">VIEW ▾</span>
          <span className="pl-lcd-v">{live.view.toUpperCase()}</span>
        </button>
      </div>

      <div className="lp-body">
        {live.view !== 'notes' && (
          <section className="lp-kit" aria-label="Drum kit">
            <div
              className="lp-kit-in"
              style={{ '--s': `min(100cqw / ${W}, 100cqh / ${H})` } as CSSProperties}
            >
              {LIVE_KIT.map(piece)}
            </div>
          </section>
        )}
        {live.view !== 'drums' && (
          <section className="lp-notes" aria-label={`Notes in ${keyName}`}>
            <div className="lp-chords">
              {chords.map((c, i) => {
                const on = c.pitches.every((p) => lit.has(`${target}:${p}`));
                return (
                  <div
                    key={i}
                    role="button"
                    tabIndex={-1}
                    aria-label={`Chord ${c.name}`}
                    className={`lp-chord${on ? ' lit' : ''}`}
                    data-hint={`${roman[i]} = ${c.name} (${c.pitches.map((p) => noteName(p)).join(' ')}) on ${tt?.name ?? 'the track'}. With ARP on it plays one note at a time.`}
                    {...padHandlers(
                      (src) => chordOn(src, target, c.pitches, vel),
                      (src) => chordOff(src, c.pitches.length),
                    )}
                  >
                    <b>{c.name}</b>
                    <i>{roman[i]}</i>
                  </div>
                );
              })}
            </div>
            <div className="lp-grid">
              {[...pads].reverse().map((row, r) =>
                row.map((p, c) => (
                  <div
                    key={`${r}-${c}`}
                    role="button"
                    tabIndex={-1}
                    aria-label={`Note ${noteName(p)}`}
                    className={`lp-note${p % 12 === key.root ? ' root' : ''}${lit.has(`${target}:${p}`) ? ' lit' : ''}`}
                    data-hint={`${noteName(p)} in ${keyName}, on ${tt?.name ?? 'the track'}. Each row is a fourth higher.`}
                    {...padHandlers(
                      (src) => noteOn(src, target, p, vel, true),
                      (src) => noteOff(src),
                    )}
                  >
                    {noteName(p)}
                  </div>
                )),
              )}
            </div>
          </section>
        )}
      </div>

      {showKeys && (
        <div
          className="lp-keys"
          aria-label="Keys"
          data-hint="KEYS play the track above. PC keyboard: A S D F G H J K L = white keys, W E T Y U O P = black keys, Z / X = octave."
        >
          {whites.map((n, i) => (
            <div
              key={n}
              role="button"
              tabIndex={-1}
              aria-label={`Key ${noteName(n)}`}
              className={`lp-w${lit.has(`${target}:${n}`) ? ' lit' : ''}`}
              style={{ left: `${(i / whites.length) * 100}%`, width: `${100 / whites.length}%` }}
              {...padHandlers(
                (src) => noteOn(src, target, n, vel),
                (src) => noteOff(src),
              )}
            >
              <span>{letter(n)}</span>
              {n % 12 === 0 && <em>{noteName(n)}</em>}
            </div>
          ))}
          {keys
            .filter((n) => [1, 3, 6, 8, 10].includes(n % 12))
            .map((n) => {
              const i = whites.findIndex((w) => w > n);
              return (
                <div
                  key={n}
                  role="button"
                  tabIndex={-1}
                  aria-label={`Key ${noteName(n)}`}
                  className={`lp-b${lit.has(`${target}:${n}`) ? ' lit' : ''}`}
                  style={{
                    left: `${((i - 0.32) / whites.length) * 100}%`,
                    width: `${(0.64 / whites.length) * 100}%`,
                  }}
                  {...padHandlers(
                    (src) => noteOn(src, target, n, vel),
                    (src) => noteOff(src),
                  )}
                >
                  <span>{letter(n)}</span>
                </div>
              );
            })}
        </div>
      )}
    </div>
  );
}
