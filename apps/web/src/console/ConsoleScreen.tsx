import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { ChromeButton } from '@padlab/ui-kit';
import {
  defaultDrums,
  defaultMaster,
  defaultReturns,
  ensureConsole,
  faderDb,
  faderPos,
  routeOf,
  type Insert,
  type MixState,
  type Song,
  type Track,
} from '@padlab/model';
import { EFFECTS, presetKnobs, type EffectId } from '@padlab/engine';
import type { Manifest } from '@padlab/soundlib';
import { store, useSong } from '../state';
import { getEngine } from '../transport';
import { library } from '../sounds';
import { instrumentLabel } from '../instruments';
import { EffectPanel, type FxTarget } from './EffectPanel';

const STOCK: EffectId[] = [
  'eq',
  'comp',
  'limiter',
  'reverb',
  'delay',
  'ducker',
  'saturator',
  'filter',
  'atmospheric',
];
const dbText = (db: number) =>
  db <= -100 ? '−∞' : `${db > 0.05 ? '+' : ''}${db.toFixed(1)} dB`.replace('-', '−');
const shortHz = (hz: number) => (hz >= 1000 ? `${Math.round(hz / 1000)}k` : `${hz}`);

/** Small chrome knob from the Mixer mockup: drag up/down, scroll, arrows; double-click resets. One undo step per gesture. */
function MiniKnob({
  label,
  value,
  def,
  onChange,
  undo,
  show,
}: {
  label: string;
  value: number;
  def: number;
  onChange: (v: number) => void;
  undo: string;
  show: (v: number) => string;
}) {
  const drag = useRef<{ y: number; v: number } | null>(null);
  const deg = (Math.max(0, Math.min(100, value)) / 100) * 270;
  const set = (v: number) => onChange(Math.max(0, Math.min(100, Math.round(v))));
  return (
    <div
      className="mk"
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value)}
      aria-valuetext={show(value)}
      data-hint={`${label}: ${show(value)} — drag up/down; double-click resets.`}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { y: e.clientY, v: value };
        store.begin(undo);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d) set(d.v + (d.y - e.clientY) * (e.shiftKey ? 0.15 : 0.6));
      }}
      onPointerUp={() => {
        if (drag.current) {
          drag.current = null;
          store.commit();
        }
      }}
      onDoubleClick={() => {
        store.begin(undo);
        set(def);
        store.commit();
      }}
      onWheel={(e) => {
        store.begin(undo);
        set(value + (e.deltaY < 0 ? 2 : -2));
        store.commit();
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
          e.preventDefault();
          store.begin(undo);
          set(value + 2);
          store.commit();
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
          e.preventDefault();
          store.begin(undo);
          set(value - 2);
          store.commit();
        }
      }}
    >
      <div
        className="mk-ring"
        style={{
          background: `conic-gradient(from 225deg, #7CFFB2 0deg ${deg}deg, #24262B ${deg}deg 270deg, transparent 270deg 360deg)`,
        }}
      >
        <div className="mk-cap" style={{ transform: `rotate(${-135 + deg}deg)` }}>
          <span />
        </div>
      </div>
      <span className="mk-l">{label}</span>
    </div>
  );
}

/** Long-throw fader with the mockup's law (75 = 0 dB) and a 16-LED meter fed by the audio thread. */
function Fader({
  name,
  db,
  onChange,
  meterId,
}: {
  name: string;
  db: number;
  onChange: (db: number) => void;
  meterId: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const pos = faderPos(db);
  const setFrom = (clientY: number) => {
    const r = ref.current!.getBoundingClientRect();
    const p = (((r.bottom - 6 - clientY) / (r.height - 12)) * 100) / 0.92;
    onChange(Math.round(faderDb(Math.max(0, Math.min(100, p))) * 10) / 10);
  };
  return (
    <div className="fd-wrap">
      <div className="leds" data-meter={meterId} aria-hidden="true">
        {Array.from({ length: 16 }, (_, k) => (
          <span key={k} />
        ))}
      </div>
      <div
        className="fd"
        ref={ref}
        role="slider"
        tabIndex={0}
        aria-label={`${name} volume`}
        aria-valuetext={dbText(db)}
        aria-valuemin={-120}
        aria-valuemax={6}
        aria-valuenow={db}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          store.begin(`${name} volume`);
          setFrom(e.clientY);
        }}
        onPointerMove={(e) => {
          if (e.buttons) setFrom(e.clientY);
        }}
        onPointerUp={() => store.commit()}
        onDoubleClick={() => {
          store.begin(`${name} to 0 dB`);
          onChange(0);
          store.commit();
        }}
        onKeyDown={(e) => {
          const d = e.key === 'ArrowUp' ? 0.5 : e.key === 'ArrowDown' ? -0.5 : 0;
          if (d) {
            e.preventDefault();
            store.begin(`${name} volume`);
            onChange(Math.min(6, db + d));
            store.commit();
          }
        }}
        data-hint="Drag the fader; double-click for 0 dB."
      >
        <div className="fd-slot" />
        <div className="fd-zero" />
        <div className="fd-cap" style={{ bottom: `calc(${(pos * 0.92).toFixed(1)}% - 14px)` }} />
      </div>
    </div>
  );
}

function InsertList({
  inserts,
  onOpen,
  onAdd,
  bypassAll,
  scName,
}: {
  inserts: Insert[];
  onOpen: (i: number) => void;
  onAdd: () => void;
  bypassAll: boolean;
  scName?: string;
}) {
  return (
    <div className="ins">
      {inserts.map((f, i) => {
        const def = EFFECTS[f.id as EffectId];
        const off = f.bypass || bypassAll;
        return (
          <button
            key={i}
            className={`ins-i${off ? ' off' : ''}`}
            onClick={() => onOpen(i)}
            data-hint={`${def?.name ?? f.id}${f.preset ? ` · ${f.preset}` : ''} — tap to open.`}
          >
            {f.preset ?? def?.name ?? f.id}
          </button>
        );
      })}
      {scName && <span className="ins-sc">SC ← {scName}</span>}
      <button className="ins-add" onClick={onAdd} aria-label="Add effect">
        + FX
      </button>
    </div>
  );
}

export function ConsoleScreen() {
  const song = useSong((s) => s);
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [panel, setPanel] = useState<FxTarget | null>(null);
  const [adding, setAdding] = useState<FxTarget['owner'] | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  // Short screens (the Dell at 150 %) can't show knobs, inserts and a full fader at once: FADERS folds the top half away.
  const [short, setShort] = useState(() => window.innerHeight < 900);
  const [view, setView] = useState<'full' | 'faders'>(() => (window.innerHeight < 900 ? 'faders' : 'full'));
  useEffect(() => {
    const r = () => setShort(window.innerHeight < 900);
    window.addEventListener('resize', r);
    return () => window.removeEventListener('resize', r);
  }, []);
  const fadersOnly = short && view === 'faders';
  useEffect(() => {
    void library.loadManifest().then(setManifest);
  }, []);
  // Fit the strips between the header and the footer; faders take whatever height is left (120–250 px).
  const stripsRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<{ h: number; fader: number }>();
  useLayoutEffect(() => {
    const el = stripsRef.current;
    if (!el) return;
    const run = () => {
      const z = Number(document.body.style.zoom || 1),
        foot = document.querySelector('.foot')?.getBoundingClientRect().height ?? 120;
      const h = Math.max(
        320,
        (window.innerHeight - el.getBoundingClientRect().top - scrollY - foot - 12) / z,
      );
      const strip = el.querySelector('.strip:not(.ret):not(.master)') as HTMLElement | null,
        fd = strip?.querySelector('.fd-wrap') as HTMLElement | null;
      let other = 400;
      if (strip && fd) {
        // everything in a track strip except the fader: children + gaps + padding
        const kids = [...strip.children].filter(
          (c) => c !== fd && (c as HTMLElement).offsetParent !== null,
        ) as HTMLElement[];
        other =
          kids.reduce((n, c) => n + c.offsetHeight, 0) +
          parseFloat(getComputedStyle(strip).rowGap || '8') * kids.length +
          20;
      }
      setFit({ h, fader: Math.max(120, Math.min(250, h - other - 14)) });
    };
    run();
    const ro = new ResizeObserver(run);
    const f = document.querySelector('.foot');
    if (f) ro.observe(f);
    window.addEventListener('resize', run);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', run);
    };
  }, [fadersOnly]);
  const con = song.console;
  const rets = con.returns ?? defaultReturns(),
    master = con.master ?? defaultMaster(),
    drums = con.drums ?? defaultDrums();
  const anySolo = song.tracks.some((t) => t.solo),
    mutes = song.tracks.filter((t) => t.mute).length,
    bypass = con.fxBypassAll === true;

  // LED meters: read the engine every frame, light the LEDs directly (no React re-render).
  useEffect(() => {
    let raf = 0;
    const lit = (pk: number) =>
      pk <= 0 ? 0 : Math.max(0, Math.min(16, Math.round(((20 * Math.log10(pk) + 48) / 54) * 16)));
    const tick = () => {
      const st = getEngine()?.status();
      document.querySelectorAll<HTMLElement>('.leds[data-meter]').forEach((el) => {
        const id = el.dataset.meter!;
        const pk = !st
          ? 0
          : id === 'master'
            ? st.masterPeak
            : id.startsWith('bus')
              ? st.busPeak(Number(id.slice(3)))
              : st.trackPeak(Number(id));
        const n = lit(pk);
        el.childNodes.forEach((c, k) => {
          (c as HTMLElement).className = k < n ? (k >= 14 ? 'r' : k >= 11 ? 'y' : 'g') : '';
        });
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const editTrack = (t: Track, label: string, fn: (x: Track) => void) =>
    store.edit(label, (d) => {
      const x = d.tracks.find((y) => y.id === t.id);
      if (x) fn(x as Track);
    });
  const editCon = (label: string, fn: (c: Song['console']) => void) =>
    store.edit(label, (d) => {
      ensureConsole(d as Song);
      fn(d.console);
    });
  const insertsOf = (owner: FxTarget['owner']): Insert[] =>
    owner === 'master'
      ? master.inserts
      : owner === 'drums'
        ? drums.inserts
        : owner === 'A' || owner === 'B'
          ? []
          : (song.tracks.find((t) => t.id === owner)?.inserts ?? []);
  const addFx = (owner: FxTarget['owner'], id: EffectId) => {
    store.edit(`Add ${EFFECTS[id].name}`, (d) => {
      ensureConsole(d as Song);
      const ins: Insert = {
        type: EFFECTS[id].vrfx ? 'vrfx' : 'stock',
        id,
        bypass: false,
        preset: EFFECTS[id].presets[0]![0],
        params: presetKnobs(id, EFFECTS[id].presets[0]![0]),
      };
      if (owner === 'master') d.console.master!.inserts.push(ins);
      else if (owner === 'drums') d.console.drums!.inserts.push(ins);
      else d.tracks.find((t) => t.id === owner)?.inserts.push(ins);
    });
    setAdding(null);
    setPanel({ owner, index: insertsOf(owner).length });
  };

  // A/B mix snapshots: switching stores the current mix in the slot you leave and recalls the other one.
  const snapNow = (): MixState => ({
    tracks: Object.fromEntries(
      song.tracks.map((t) => [
        t.id,
        {
          fader: t.fader,
          pan: t.pan,
          sends: { ...t.sends },
          eq: t.eq ? { ...t.eq } : undefined,
          mute: t.mute,
          solo: t.solo,
        },
      ]),
    ),
    master: { fader: master.fader },
  });
  const current = con.snapshots?.current ?? 'A';
  const pickSnap = (slot: 'A' | 'B') => {
    if (slot === current) return;
    const saved = snapNow(),
      target = con.snapshots?.[slot];
    store.edit(`Mix snapshot ${slot}`, (d) => {
      ensureConsole(d as Song);
      const snaps = (d.console.snapshots ??= {});
      snaps[current] = saved;
      snaps.current = slot;
      if (!target) return; // first visit: the new slot starts as a copy of this mix
      for (const t of d.tracks) {
        const m = target.tracks[t.id];
        if (!m) continue;
        t.fader = m.fader;
        t.pan = m.pan;
        t.sends = { ...m.sends };
        t.mute = m.mute;
        t.solo = m.solo;
        if (m.eq) t.eq = { ...m.eq };
        else delete t.eq;
      }
      d.console.master!.fader = target.master.fader;
    });
  };

  const strip = (t: Track, i: number) => {
    const eq = t.eq ?? { low: 0, mid: 0, high: 0 };
    const sc = t.inserts.find((f) => f.sidechain)?.sidechain;
    const scName = sc ? song.tracks.find((x) => x.id === sc)?.name : undefined;
    const route = routeOf(t);
    const eqKnob = (key: 'high' | 'mid' | 'low', label: string) => (
      <MiniKnob
        key={key}
        label={label}
        value={50 + (eq[key] / 12) * 50}
        def={50}
        undo={`${t.name} ${label}`}
        show={(v) => `${(((v - 50) / 50) * 12).toFixed(1)} dB`}
        onChange={(v) =>
          editTrack(t, `${t.name} ${label}`, (x) => {
            x.eq = {
              ...(x.eq ?? { low: 0, mid: 0, high: 0 }),
              [key]: Math.round(((v - 50) / 50) * 12 * 10) / 10,
            };
          })
        }
      />
    );
    const silent = anySolo ? !t.solo : t.mute;
    return (
      <div key={t.id} className={`strip${silent ? ' silent' : ''}`}>
        <div
          className="scribble"
          style={{ borderTopColor: t.color }}
          data-hint="Double-click (or right-click) the name to rename the track."
          onDoubleClick={() => setRenaming(t.id)}
          onContextMenu={(e) => {
            e.preventDefault();
            setRenaming(t.id);
          }}
        >
          {renaming === t.id ? (
            <input
              className="input nm-edit"
              autoFocus
              defaultValue={t.name}
              maxLength={30}
              aria-label={`Rename ${t.name}`}
              onFocus={(e) => e.currentTarget.select()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
                if (e.key === 'Escape') {
                  e.currentTarget.value = t.name;
                  e.currentTarget.blur();
                }
              }}
              onBlur={(e) => {
                const n = e.currentTarget.value.trim().slice(0, 30);
                setRenaming(null);
                if (n && n !== t.name) editTrack(t, `Rename ${t.name} to ${n}`, (x) => (x.name = n));
              }}
            />
          ) : (
            <div className="nm">{t.name}</div>
          )}
          <div className="sb">{instrumentLabel(t.instrument, manifest)}</div>
        </div>
        <div className="two">
          <button
            className={`qc${t.quickEq.lowCutOn ? ' lc' : ''}`}
            aria-pressed={t.quickEq.lowCutOn}
            onClick={() =>
              editTrack(t, `${t.name} low cut ${t.quickEq.lowCutOn ? 'off' : 'on'}`, (x) => {
                x.quickEq.lowCutOn = !x.quickEq.lowCutOn;
              })
            }
          >
            LC {shortHz(t.quickEq.lowCutHz)}
          </button>
          <button
            className={`qc${t.quickEq.highCutOn ? ' hc' : ''}`}
            aria-pressed={t.quickEq.highCutOn}
            onClick={() =>
              editTrack(t, `${t.name} high cut ${t.quickEq.highCutOn ? 'off' : 'on'}`, (x) => {
                x.quickEq.highCutOn = !x.quickEq.highCutOn;
              })
            }
          >
            HC {shortHz(t.quickEq.highCutHz)}
          </button>
        </div>
        <div className="knobs2">
          {eqKnob('high', 'HIGH')}
          {eqKnob('mid', 'MID')}
          {eqKnob('low', 'LOW')}
          <MiniKnob
            label="PAN"
            value={50 + t.pan * 50}
            def={50}
            undo={`${t.name} pan`}
            show={(v) =>
              Math.abs(v - 50) < 1
                ? 'C'
                : v < 50
                  ? `L${Math.round((50 - v) * 2)}`
                  : `R${Math.round((v - 50) * 2)}`
            }
            onChange={(v) =>
              editTrack(t, `${t.name} pan`, (x) => {
                x.pan = Math.round(((v - 50) / 50) * 100) / 100;
              })
            }
          />
          {(['A', 'B'] as const).map((k) => (
            <MiniKnob
              key={k}
              label={`SEND ${k}`}
              value={Math.sqrt(t.sends[k]) * 100}
              def={0}
              undo={`${t.name} send ${k}`}
              show={(v) => (v < 1 ? 'OFF' : dbText(20 * Math.log10((v / 100) ** 2)))}
              onChange={(v) =>
                editTrack(t, `${t.name} send ${k}`, (x) => {
                  x.sends = { ...x.sends, [k]: Math.round((v / 100) ** 2 * 1000) / 1000 };
                })
              }
            />
          ))}
        </div>
        <InsertList
          inserts={t.inserts}
          bypassAll={bypass}
          scName={scName}
          onOpen={(k) => setPanel({ owner: t.id, index: k })}
          onAdd={() => setAdding(t.id)}
        />
        <div className="three">
          <button
            className={`msb m${t.mute ? ' on' : ''}`}
            aria-label={`Mute ${t.name}`}
            aria-pressed={t.mute}
            onClick={() =>
              editTrack(t, `${t.mute ? 'Unmute' : 'Mute'} ${t.name}`, (x) => {
                x.mute = !x.mute;
              })
            }
          >
            M
          </button>
          <button
            className={`msb s${t.solo ? ' on' : ''}`}
            aria-label={`Solo ${t.name}`}
            aria-pressed={t.solo}
            onClick={() =>
              editTrack(t, `${t.solo ? 'Unsolo' : 'Solo'} ${t.name}`, (x) => {
                x.solo = !x.solo;
              })
            }
          >
            S
          </button>
          <button
            className={`msb a${t.arm ? ' on' : ''}`}
            aria-label={`Record arm ${t.name}`}
            aria-pressed={t.arm}
            onClick={() =>
              editTrack(t, `${t.arm ? 'Disarm' : 'Arm'} ${t.name}`, (x) => {
                x.arm = !x.arm;
              })
            }
            data-hint="Arm for recording (recording arrives in W16)."
          >
            ●
          </button>
        </div>
        <Fader
          name={t.name}
          db={t.fader}
          meterId={String(i)}
          onChange={(db) =>
            editTrack(t, `${t.name} volume`, (x) => {
              x.fader = db;
            })
          }
        />
        <div className="dbro">{dbText(t.fader)}</div>
        <button
          className="route"
          onClick={() =>
            editTrack(t, `Route ${t.name} to ${route === 'drums' ? 'master' : 'drums bus'}`, (x) => {
              x.route = route === 'drums' ? 'master' : 'drums';
            })
          }
          data-hint="Tap to send this strip to the drums bus or straight to the master."
        >
          {route === 'drums' ? '→ DRUMS BUS' : '→ MASTER'}
        </button>
      </div>
    );
  };

  const busStrip = (kind: 'drums' | 'A' | 'B') => {
    const isRet = kind !== 'drums';
    const r = isRet ? rets[kind] : undefined;
    const name = kind === 'drums' ? 'DRUMS BUS' : `RETURN ${kind}`;
    const db = kind === 'drums' ? drums.fader : r!.level;
    const setDb = (v: number) =>
      editCon(`${name} volume`, (c) => {
        if (kind === 'drums') c.drums!.fader = v;
        else c.returns![kind].level = v;
      });
    return (
      <div key={kind} className="strip ret">
        <div className="scribble" style={{ borderTopColor: '#C4C8CE' }}>
          <div className="nm">{name}</div>
          <div className="sb">
            {isRet
              ? `${EFFECTS[r!.effect as EffectId]?.name ?? r!.effect} · ${r!.preset ?? ''}`
              : `${song.tracks.filter((t) => routeOf(t) === 'drums').length} tracks`}
          </div>
        </div>
        {isRet && (
          <div className="knobs2">
            {(['eqHigh', 'eqLow'] as const).map((k) => (
              <MiniKnob
                key={k}
                label={k === 'eqHigh' ? 'HIGH' : 'LOW'}
                value={50 + ((r![k] ?? 0) / 12) * 50}
                def={50}
                undo={`${name} ${k === 'eqHigh' ? 'high' : 'low'}`}
                show={(v) => `${(((v - 50) / 50) * 12).toFixed(1)} dB`}
                onChange={(v) =>
                  editCon(`${name} EQ`, (c) => {
                    c.returns![kind][k] = Math.round(((v - 50) / 50) * 120) / 10;
                  })
                }
              />
            ))}
            <MiniKnob
              label="PAN"
              value={50 + r!.pan * 50}
              def={50}
              undo={`${name} pan`}
              show={(v) =>
                Math.abs(v - 50) < 1
                  ? 'C'
                  : v < 50
                    ? `L${Math.round((50 - v) * 2)}`
                    : `R${Math.round((v - 50) * 2)}`
              }
              onChange={(v) =>
                editCon(`${name} pan`, (c) => {
                  c.returns![kind].pan = Math.round(((v - 50) / 50) * 100) / 100;
                })
              }
            />
          </div>
        )}
        {isRet ? (
          <div className="ins">
            <button
              className={`ins-i${bypass ? ' off' : ''}`}
              onClick={() => setPanel({ owner: kind, index: 0 })}
            >
              {r!.preset ?? EFFECTS[r!.effect as EffectId]?.name}
            </button>
          </div>
        ) : (
          <InsertList
            inserts={drums.inserts}
            bypassAll={bypass}
            onOpen={(k) => setPanel({ owner: 'drums', index: k })}
            onAdd={() => setAdding('drums')}
          />
        )}
        <Fader
          name={name}
          db={db}
          meterId={`bus${kind === 'drums' ? 0 : kind === 'A' ? 1 : 2}`}
          onChange={setDb}
        />
        <div className="dbro">{dbText(db)}</div>
        <div className="route fixed">→ MASTER</div>
      </div>
    );
  };

  return (
    <div className={`console${fadersOnly ? ' faders-only' : ''}`}>
      <div className="toolbar con-head">
        {short && (
          <span className="grp" style={{ marginRight: 'auto' }}>
            <span className="lab">SHOW</span>
            <ChromeButton on={view === 'faders'} onClick={() => setView('faders')}>
              FADERS
            </ChromeButton>
            <ChromeButton
              on={view === 'full'}
              onClick={() => setView('full')}
              data-hint="Knobs, effects and faders (scroll down for the faders)."
            >
              FULL STRIP
            </ChromeButton>
          </span>
        )}
        <ChromeButton
          className={mutes ? 'warn' : ''}
          disabled={!mutes}
          onClick={() =>
            store.edit('Clear all mutes', (d) =>
              d.tracks.forEach((t) => {
                t.mute = false;
              }),
            )
          }
        >
          {mutes ? `CLEAR ALL MUTES (${mutes})` : 'NO MUTES'}
        </ChromeButton>
        <ChromeButton
          disabled={!anySolo}
          onClick={() =>
            store.edit('Clear solos', (d) =>
              d.tracks.forEach((t) => {
                t.solo = false;
              }),
            )
          }
        >
          {anySolo ? 'CLEAR SOLOS' : 'NO SOLOS'}
        </ChromeButton>
        <ChromeButton
          className={bypass ? 'hc-on' : ''}
          aria-pressed={bypass}
          onClick={() =>
            store.edit(bypass ? 'Turn effects back on' : 'Disable all FX', (d) => {
              d.console.fxBypassAll = !bypass;
            })
          }
          data-hint="Bypasses every insert and Quick EQ to compare (Ctrl+Alt+B). Sends stay."
        >
          {bypass ? 'FX BYPASSED · RESTORE' : 'DISABLE ALL FX'}
        </ChromeButton>
        <ChromeButton
          onClick={() =>
            store.edit('Faders to 0 dB', (d) => {
              d.tracks.forEach((t) => {
                t.fader = 0;
              });
            })
          }
        >
          FADERS TO 0 dB
        </ChromeButton>
        {(['A', 'B'] as const).map((sl) => (
          <ChromeButton
            key={sl}
            on={current === sl}
            onClick={() => pickSnap(sl)}
            data-hint="Two mixes to compare: switching keeps the one you leave."
          >
            SNAPSHOT {sl}
          </ChromeButton>
        ))}
      </div>

      <div
        className="strips"
        ref={stripsRef}
        style={{ height: fit?.h, maxHeight: 'none', '--fdh': `${fit?.fader ?? 250}px` } as CSSProperties}
      >
        {song.tracks.map(strip)}
        {busStrip('drums')}
        {busStrip('A')}
        {busStrip('B')}
        <div className="strip master">
          <div className="scribble" style={{ borderTopColor: '#7CFFB2' }}>
            <div className="nm">MASTER</div>
            <div className="sb">to FINISH · OUT 1–2</div>
          </div>
          <div className="knobs2">
            <MiniKnob
              label="HIGH"
              value={50 + (master.eqHigh / 12) * 50}
              def={50}
              undo="Master high"
              show={(v) => `${(((v - 50) / 50) * 12).toFixed(1)} dB`}
              onChange={(v) =>
                editCon('Master high', (c) => {
                  c.master!.eqHigh = Math.round(((v - 50) / 50) * 120) / 10;
                })
              }
            />
            <MiniKnob
              label="LOW"
              value={50 + (master.eqLow / 12) * 50}
              def={50}
              undo="Master low"
              show={(v) => `${(((v - 50) / 50) * 12).toFixed(1)} dB`}
              onChange={(v) =>
                editCon('Master low', (c) => {
                  c.master!.eqLow = Math.round(((v - 50) / 50) * 120) / 10;
                })
              }
            />
            <MiniKnob
              label="WIDTH"
              value={master.width * 50}
              def={50}
              undo="Master width"
              show={(v) => `${Math.round(v * 2)}%`}
              onChange={(v) =>
                editCon('Master width', (c) => {
                  c.master!.width = Math.round(v * 2) / 100;
                })
              }
            />
            <MiniKnob
              label="BAL"
              value={50 + master.balance * 50}
              def={50}
              undo="Master balance"
              show={(v) =>
                Math.abs(v - 50) < 1
                  ? 'C'
                  : v < 50
                    ? `L${Math.round((50 - v) * 2)}`
                    : `R${Math.round((v - 50) * 2)}`
              }
              onChange={(v) =>
                editCon('Master balance', (c) => {
                  c.master!.balance = Math.round(((v - 50) / 50) * 100) / 100;
                })
              }
            />
          </div>
          <InsertList
            inserts={master.inserts}
            bypassAll={bypass}
            onOpen={(k) => setPanel({ owner: 'master', index: k })}
            onAdd={() => setAdding('master')}
          />
          <Fader
            name="Master"
            db={master.fader}
            meterId="master"
            onChange={(db) =>
              editCon('Master volume', (c) => {
                c.master!.fader = db;
              })
            }
          />
          <div className="dbro">{dbText(master.fader)}</div>
          <div className="route fixed">OUT 1–2</div>
        </div>
      </div>

      {adding !== null && (
        <div className="modal" role="dialog" aria-modal="true" aria-label="Add an effect">
          <div className="pl-gloss fx-pick">
            <h2 className="pl-gloss-title">ADD AN EFFECT</h2>
            <div className="fx-grid">
              {STOCK.map((id) => (
                <ChromeButton key={id} onClick={() => addFx(adding, id)}>
                  {EFFECTS[id].name}
                  {EFFECTS[id].vrfx ? ' · VR.FX' : ''}
                </ChromeButton>
              ))}
            </div>
            <p className="hint">
              GLITCHBOX and your other VR.FX plugins join this list once their sound code (vrfx_core) is
              added.
            </p>
            <ChromeButton onClick={() => setAdding(null)}>CANCEL</ChromeButton>
          </div>
        </div>
      )}
      {panel && <EffectPanel target={panel} song={song} onClose={() => setPanel(null)} />}
    </div>
  );
}
