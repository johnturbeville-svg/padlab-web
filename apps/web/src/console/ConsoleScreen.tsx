// MIXER (PADLAB for Windows ConsoleScreen + the Dec 2026 MIXER notes): one strip per track, RETURN A / B, DRUMS BUS,
// user buses and MASTER, with the MASTER METER on the left. Every change is one undoable song edit.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ChromeButton, useHint, withKey } from '@padlab/ui-kit';
import {
  addBus,
  copyInsert,
  defaultDrums,
  defaultMaster,
  defaultReturns,
  deleteMix,
  ensureConsole,
  insertsOf,
  MAX_BUSES,
  MAX_INSERTS,
  nextHighCut,
  nextLowCut,
  recallMix,
  removeBus,
  renameMix,
  routeName,
  routeOf,
  saveMix,
  stripName,
  toggleStripEffects,
  updateMix,
  type Insert,
  type Song,
  type Track,
} from '@padlab/model';
import { EFFECTS, presetKnobs, type EffectId } from '@padlab/engine';
import type { Manifest } from '@padlab/soundlib';
import { store, useSong } from '../state';
import { library } from '../sounds';
import { instrumentLabel } from '../instruments';
import { openMenu, type MenuItem } from '../menu';
import { openTrackMenu } from '../build/trackStrip';
import { EffectPanel, type FxTarget } from './EffectPanel';
import { dbText, EBadge, Fader, hzText, LedMeter, MiniKnob, panText } from './parts';
import { MasterMeter } from './MasterMeter';
import { useMeterLoop } from './meters';
import { closeMixerWindow, openMixerWindow, useMixerWindow } from './popout';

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
const WIDTHS = [96, 116, 144],
  ZOOM_NAMES = ['NARROW', 'NORMAL', 'WIDE'];
type Folds = { eq: boolean; knobs: boolean; inserts: boolean };

function readPref<T>(key: string, def: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : def;
  } catch {
    return def;
  }
}
function writePref(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* private mode: kept for this visit only */
  }
}

/** Tracks with something to play (steps, notes or audio clips): their meter rests green, others blue. */
function withSound(song: Song): Set<string> {
  const out = new Set<string>();
  for (const b of song.blocks)
    for (const p of b.parts) if (p.steps.length || p.notes.length) out.add(p.trackId);
  const lanes = new Map(song.arrange.lanes.map((l) => [l.id, l]));
  for (const c of song.arrange.clips) {
    const t = c.audio ? lanes.get(c.laneId)?.trackId : undefined;
    if (t) out.add(t);
  }
  return out;
}

export function ConsoleScreen({ touch = false, popout = false }: { touch?: boolean; popout?: boolean }) {
  const popped = useMixerWindow();
  if (popped && !popout)
    return (
      <div className="mixer-away pl-gloss">
        <h2 className="pl-gloss-title">THE MIXER IS IN ITS OWN WINDOW</h2>
        <p>Move that window to your second monitor; it follows the song while you work here.</p>
        <div className="row">
          <ChromeButton onClick={() => openMixerWindow()}>SHOW IT</ChromeButton>
          <ChromeButton onClick={closeMixerWindow}>BRING IT BACK</ChromeButton>
        </div>
      </div>
    );
  return <Mixer touch={touch} popout={popout} />;
}

function Mixer({ touch, popout }: { touch: boolean; popout: boolean }) {
  const song = useSong((s) => s);
  const { say } = useHint();
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [panel, setPanel] = useState<FxTarget | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null); // a strip key
  const [naming, setNaming] = useState<{ title: string; value: string; ok: (v: string) => void } | null>(
    null,
  );
  const [why, setWhy] = useState(false);
  const [zoom, setZoom] = useState<number>(() => readPref('padlab.console.zoom', 1));
  const [folds, setFolds] = useState<Folds>(() =>
    // first visit: what fits this screen (Dell 1280 × 720: inserts and faders; taller screens add KNOBS, then EQ)
    readPref('padlab.console.folds', {
      eq: window.innerHeight < 1200,
      knobs: window.innerHeight < 900,
      inserts: false,
    }),
  );
  const root = useRef<HTMLDivElement>(null),
    strips = useRef<HTMLDivElement>(null);
  useMeterLoop(root);
  useEffect(() => {
    void library.loadManifest().then(setManifest);
  }, []);
  // The strips fill the window down to the footer (or the pop-out's hint line); faders take what is left.
  const [boxH, setBoxH] = useState(420);
  useLayoutEffect(() => {
    const el = strips.current,
      win = el?.ownerDocument.defaultView;
    if (!el || !win) return;
    const fit = () => {
      const d = el.ownerDocument,
        z = Number(d.body.style.zoom || 1),
        foot =
          (
            d.querySelector('.foot, .mx-popout-app > .pl-hintbar') as HTMLElement | null
          )?.getBoundingClientRect().height ?? 80;
      setBoxH(
        Math.max(300, (win.innerHeight - el.getBoundingClientRect().top - win.scrollY - foot - 14) / z),
      );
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

  const con = song.console;
  const rets = con.returns ?? defaultReturns(),
    master = con.master ?? defaultMaster(),
    drums = con.drums ?? defaultDrums(),
    buses = con.buses ?? [];
  const anySolo = song.tracks.some((t) => t.solo),
    mutes = song.tracks.filter((t) => t.mute).length,
    bypass = con.fxBypassAll === true;
  const sound = withSound(song);
  const sw = WIDTHS[zoom]!;
  // the most inserts on any strip (+1 for + FX, +1 for a SC badge), at least 2: the faders line up across the MIXER
  const insertRows = Math.max(
    2,
    (song.tracks.some((t) => t.inserts.some((f) => f.sidechain)) ? 2 : 1) +
      Math.max(
        0,
        ...song.tracks.map((t) => t.inserts.length),
        master.inserts.length,
        drums.inserts.length,
        ...buses.map((b) => b.inserts.length),
      ),
  );

  const edit = (label: string, fn: (d: Song) => void) =>
    store.edit(label, (d) => {
      ensureConsole(d as Song);
      fn(d as Song);
    });
  const editTrack = (t: Track, label: string, fn: (x: Track) => void) =>
    edit(label, (d) => {
      const x = d.tracks.find((y) => y.id === t.id);
      if (x) fn(x);
    });
  const setFold = (k: keyof Folds) => {
    const f = { ...folds, [k]: !folds[k] };
    setFolds(f);
    writePref('padlab.console.folds', f);
  };
  const setZ = (z: number) => {
    const v = Math.max(0, Math.min(2, z));
    setZoom(v);
    writePref('padlab.console.zoom', v);
  };

  const addFx = (key: string, id: EffectId) => {
    let at = -1;
    edit(`Add ${EFFECTS[id].name} to ${stripName(song, key)}`, (d) => {
      const list = insertsOf(d, key);
      if (!list || list.length >= MAX_INSERTS) return;
      list.push({
        type: EFFECTS[id].vrfx ? 'vrfx' : 'stock',
        id,
        bypass: false,
        preset: EFFECTS[id].presets[0]![0],
        params: presetKnobs(id, EFFECTS[id].presets[0]![0]),
      });
      at = list.length - 1;
    });
    setAdding(null);
    if (at >= 0) setPanel({ owner: key, index: at });
    else say(`${stripName(song, key)} already has ${MAX_INSERTS} effects (the most a strip can run).`);
  };

  const insertMenu = (key: string, i: number, at: Element | { x: number; y: number }) => {
    const list = insertsOf(song, key) ?? [];
    const f = list[i];
    if (!f) return;
    const name = EFFECTS[f.id as EffectId]?.name ?? f.id;
    const mixPct = Math.round((f.mix ?? 1) * 100);
    const items: MenuItem[] = [
      { header: `${name} · ${stripName(song, key)}` },
      { label: 'OPEN', action: () => setPanel({ owner: key, index: i }) },
      {
        label: f.bypass ? 'TURN ON' : 'BYPASS',
        action: () =>
          edit(`${f.bypass ? 'Turn on' : 'Bypass'} ${name}`, (d) => {
            const x = insertsOf(d, key)?.[i];
            if (x) x.bypass = !x.bypass;
          }),
      },
      ...[100, 75, 50, 25].map((p) => ({
        label: `MIX ${p} %`,
        checked: mixPct === p,
        hint: 'How much of the effect you hear (wet / dry).',
        action: () =>
          edit(`${name} mix ${p} %`, (d) => {
            const x = insertsOf(d, key)?.[i];
            if (!x) return;
            if (p === 100) delete x.mix;
            else x.mix = p / 100;
          }),
      })),
      { sep: true },
      {
        label: 'MOVE UP',
        disabled: i === 0,
        action: () =>
          edit(`Move ${name} up`, (d) => {
            const l = insertsOf(d, key)!;
            l.splice(i - 1, 0, l.splice(i, 1)[0]!);
          }),
      },
      {
        label: 'MOVE DOWN',
        disabled: i + 1 >= list.length,
        action: () =>
          edit(`Move ${name} down`, (d) => {
            const l = insertsOf(d, key)!;
            l.splice(i + 1, 0, l.splice(i, 1)[0]!);
          }),
      },
      { sep: true },
      {
        label: 'REMOVE',
        action: () => {
          edit(`Remove ${name}`, (d) => {
            insertsOf(d, key)?.splice(i, 1);
          });
          setPanel(null);
        },
      },
    ];
    openMenu(at, items);
  };

  const copyTo = (fromKey: string, i: number, toKey: string) => {
    const f = insertsOf(song, fromKey)?.[i];
    if (!f || fromKey === toKey) return;
    const name = EFFECTS[f.id as EffectId]?.name ?? f.id;
    if (!insertsOf(song, toKey))
      return say(`${stripName(song, toKey)} runs one effect: open it to change it.`);
    let at = -1;
    edit(`Copy ${name} to ${stripName(song, toKey)}`, (d) => {
      at = copyInsert(d, fromKey, i, toKey);
    });
    say(
      at >= 0
        ? `${name} copied to ${stripName(song, toKey)} with its settings (Ctrl+Z undoes).`
        : `${stripName(song, toKey)} already has ${MAX_INSERTS} effects.`,
    );
  };

  // ---------- pieces ----------
  const scribble = (
    key: string,
    name: string,
    sub: string,
    colour: string,
    extra?: ReactNode,
    hint?: string,
  ) => {
    const canRename = key.startsWith('track:') || key.startsWith('bus:');
    return (
      <div
        className="mx-scr"
        style={{ borderTopColor: colour }}
        data-hint={hint ?? (canRename ? 'Double-click (or right-click) the name to rename it.' : name)}
        onDoubleClick={() => canRename && setRenaming(key)}
        onContextMenu={(e) => {
          if (!canRename) return;
          e.preventDefault();
          setRenaming(key);
        }}
      >
        <div className="mx-scr-t">
          {renaming === key ? (
            <input
              className="input mx-rename"
              autoFocus
              defaultValue={name}
              maxLength={30}
              aria-label={`Rename ${name}`}
              onFocus={(e) => e.currentTarget.select()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
                if (e.key === 'Escape') {
                  e.currentTarget.value = name;
                  e.currentTarget.blur();
                }
              }}
              onBlur={(e) => {
                const n = e.currentTarget.value.trim().slice(0, 30);
                setRenaming(null);
                if (!n || n === name) return;
                edit(`Rename ${name} to ${n}`, (d) => {
                  if (key.startsWith('track:')) {
                    const t = d.tracks.find((x) => x.id === key.slice(6));
                    if (t) {
                      t.name = n;
                      t.userNamed = true; // a new sound no longer renames it
                    }
                  } else {
                    const b = d.console.buses?.find((x) => x.id === key.slice(4));
                    if (b) b.name = n;
                  }
                });
              }}
            />
          ) : (
            <>
              <div className="mx-nm">{name}</div>
              <div className="mx-sb">{sub}</div>
            </>
          )}
        </div>
        {extra}
      </div>
    );
  };

  const eBadge = (key: string, list: Insert[] | undefined, name: string) =>
    list?.length ? (
      <EBadge
        on={list.some((i) => !i.bypass)}
        dimmed={bypass}
        name={name}
        onClick={() =>
          edit(`Turn ${name} effects ${list.some((i) => !i.bypass) ? 'off' : 'on'}`, (d) => {
            toggleStripEffects(d, key);
          })
        }
      />
    ) : null;

  const inserts = (key: string, list: Insert[], name: string, scName?: string) =>
    folds.inserts ? null : (
      <InsertRows
        stripKey={key}
        list={list}
        rows={insertRows}
        bypassAll={bypass}
        touch={touch}
        scName={scName}
        ownerName={name}
        onOpen={(i) => setPanel({ owner: key, index: i })}
        onToggle={(i) =>
          edit(
            `${list[i]!.bypass ? 'Turn on' : 'Bypass'} ${EFFECTS[list[i]!.id as EffectId]?.name ?? list[i]!.id}`,
            (d) => {
              const x = insertsOf(d, key)?.[i];
              if (x) x.bypass = !x.bypass;
            },
          )
        }
        onMenu={(i, at) => insertMenu(key, i, at)}
        onAdd={() =>
          list.length >= MAX_INSERTS ? say(`${name} already has ${MAX_INSERTS} effects.`) : setAdding(key)
        }
        onCopy={(i, to) => copyTo(key, i, to)}
        scroller={strips}
      />
    );

  const panKnob = (name: string, value: number, set: (v: number) => void) => (
    <MiniKnob
      label="PAN"
      value={value}
      min={-1}
      max={1}
      def={0}
      step={0.05}
      undo={`${name} pan`}
      show={panText}
      onChange={(v) => set(Math.round(v * 100) / 100)}
    />
  );
  const eqKnob = (name: string, label: string, value: number, set: (v: number) => void, hint: string) => (
    <MiniKnob
      label={label}
      value={value}
      min={-15}
      max={15}
      def={0}
      step={0.5}
      undo={`${name} ${label.toLowerCase()}`}
      show={(v) => `${v > 0.05 ? '+' : v < -0.05 ? '−' : ''}${Math.abs(v).toFixed(1)} dB`}
      hint={hint}
      onChange={(v) => set(Math.round(v * 10) / 10)}
    />
  );
  const sendKnob = (name: string, k: 'A' | 'B', value: number, set: (v: number) => void) => (
    <MiniKnob
      label={k}
      ariaLabel={`SEND ${k}`}
      value={Math.sqrt(value) * 100}
      min={0}
      max={100}
      def={0}
      step={2}
      undo={`${name} send ${k}`}
      show={(v) => (v < 1 ? 'OFF' : dbText(20 * Math.log10((v / 100) ** 2)))}
      hint={
        k === 'A'
          ? `to RETURN A (${EFFECTS[rets.A.effect as EffectId]?.name ?? 'reverb'}), after the fader`
          : `to RETURN B (${EFFECTS[rets.B.effect as EffectId]?.name ?? 'delay'}), after the fader`
      }
      onChange={(v) => set(Math.round((v / 100) ** 2 * 1000) / 1000)}
    />
  );

  const faderZone = (
    name: string,
    db: number,
    setDb: (v: number) => void,
    meter: ReactNode,
    buttons: ReactNode,
  ) => (
    <div className="mx-fz">
      <div className="mx-msb">{buttons}</div>
      {meter}
      <Fader name={name} db={db} onChange={setDb} />
    </div>
  );
  const muteBtn = (name: string, on: boolean, toggle: () => void) => (
    <button
      className={`mx-b m${on ? ' on' : ''}`}
      aria-label={`Mute ${name}`}
      aria-pressed={on}
      data-hint="M = mute."
      onClick={toggle}
    >
      M
    </button>
  );

  // ---------- track strip ----------
  const trackStrip = (t: Track, i: number) => {
    const key = `track:${t.id}`,
      route = routeOf(t);
    const sc = t.inserts.find((f) => f.sidechain)?.sidechain;
    const silent = anySolo ? !t.solo : t.mute;
    const eq = t.eq ?? { low: 0, mid: 0, high: 0 };
    const setEq = (label: string, patch: Partial<NonNullable<Track['eq']>>) =>
      editTrack(t, `${t.name} ${label}`, (x) => {
        x.eq = { ...(x.eq ?? { low: 0, mid: 0, high: 0 }), ...patch };
      });
    const cut = (low: boolean) => {
      const on = low ? t.quickEq.lowCutOn : t.quickEq.highCutOn,
        hz = low ? t.quickEq.lowCutHz : t.quickEq.highCutHz;
      const step = (dir: number) =>
        editTrack(t, `${t.name} ${low ? 'low' : 'high'} cut`, (x) => {
          if (low) x.quickEq.lowCutHz = nextLowCut(x.quickEq.lowCutHz, dir);
          else x.quickEq.highCutHz = nextHighCut(x.quickEq.highCutHz, -dir); // the high-cut list runs high to low
        });
      return (
        <div className={`mx-cut${on ? ' on' : ''}`}>
          <button
            className={`mx-b ${low ? 'lc' : 'hc'}${on ? ' on' : ''}`}
            aria-pressed={on}
            data-hint={
              low
                ? 'LOW CUT (same as BEAT GRID): removes rumble below this.'
                : 'HIGH CUT (same as BEAT GRID): removes harsh highs above this.'
            }
            onClick={() =>
              editTrack(t, `${t.name} ${low ? 'low' : 'high'} cut ${on ? 'off' : 'on'}`, (x) => {
                if (low) x.quickEq.lowCutOn = !on;
                else x.quickEq.highCutOn = !on;
              })
            }
          >
            {low ? 'LC' : 'HC'} {hzText(hz)}
          </button>
          {on && (
            <span className="mx-adj">
              <button
                className="mx-b"
                aria-label={`${low ? 'Low' : 'High'} cut lower`}
                data-hint={low ? 'Low cut lower (50–400 Hz).' : 'High cut lower (darker).'}
                onClick={() => step(-1)}
              >
                −
              </button>
              <button
                className="mx-b"
                aria-label={`${low ? 'Low' : 'High'} cut higher`}
                data-hint={low ? 'Low cut higher.' : 'High cut higher (brighter).'}
                onClick={() => step(1)}
              >
                +
              </button>
            </span>
          )}
        </div>
      );
    };
    return (
      <div key={t.id} className={`mx-strip${silent ? ' silent' : ''}`} data-strip={key}>
        {scribble(
          key,
          t.name,
          instrumentLabel(t.instrument, manifest),
          t.color,
          eBadge(key, t.inserts, t.name),
          t.automixWhy ? `AutoMix: ${t.automixWhy.replace(/\n/g, ' ')}` : undefined,
        )}
        {!folds.eq && (
          <div className="mx-sec mx-eq" aria-label={`${t.name} EQ`}>
            {cut(true)}
            {cut(false)}
            <div className="mx-k2">
              {eqKnob(t.name, 'HIGH', eq.high, (v) => setEq('high', { high: v }), '8 kHz shelf')}
              {eqKnob(t.name, 'LOW', eq.low, (v) => setEq('low', { low: v }), '100 Hz shelf')}
              {eqKnob(
                t.name,
                'MID',
                eq.mid,
                (v) => setEq('mid', { mid: v }),
                `bell at ${hzText(eq.midHz ?? 1000)} Hz (SWEEP)`,
              )}
              <MiniKnob
                label="SWEEP"
                value={Math.log2((eq.midHz ?? 1000) / 200) / Math.log2(40)}
                min={0}
                max={1}
                def={Math.log2(1000 / 200) / Math.log2(40)}
                step={1 / 40}
                undo={`${t.name} mid sweep`}
                show={(v) => `${hzText(200 * 40 ** v)} Hz`}
                hint="where the MID works, 200 Hz – 8 kHz"
                onChange={(v) => setEq('mid sweep', { midHz: Math.round(200 * 40 ** v) })}
              />
            </div>
          </div>
        )}
        {!folds.knobs && (
          <div className="mx-sec mx-k2">
            <span className="mx-pan">
              {panKnob(t.name, t.pan, (v) => editTrack(t, `${t.name} pan`, (x) => (x.pan = v)))}
            </span>
            <span className="mx-sends">SENDS</span>
            {sendKnob(t.name, 'A', t.sends.A, (v) =>
              editTrack(t, `${t.name} send A`, (x) => (x.sends = { ...x.sends, A: v })),
            )}
            {sendKnob(t.name, 'B', t.sends.B, (v) =>
              editTrack(t, `${t.name} send B`, (x) => (x.sends = { ...x.sends, B: v })),
            )}
          </div>
        )}
        {inserts(key, t.inserts, t.name, sc ? song.tracks.find((x) => x.id === sc)?.name : undefined)}
        {faderZone(
          t.name,
          t.fader,
          (db) => editTrack(t, `${t.name} volume`, (x) => (x.fader = db)),
          <LedMeter meter={`t${i}`} rest={t.mute ? 'r' : sound.has(t.id) ? 'g' : 'b'} />,
          <>
            {muteBtn(t.name, t.mute, () =>
              editTrack(t, `${t.mute ? 'Unmute' : 'Mute'} ${t.name}`, (x) => (x.mute = !x.mute)),
            )}
            <button
              className={`mx-b s${t.solo ? ' on' : ''}`}
              aria-label={`Solo ${t.name}`}
              aria-pressed={t.solo}
              data-hint="S = solo: hear only soloed tracks."
              onClick={() =>
                editTrack(t, `${t.solo ? 'Unsolo' : 'Solo'} ${t.name}`, (x) => (x.solo = !x.solo))
              }
            >
              S
            </button>
            <button
              className={`mx-b a${t.arm ? ' on' : ''}`}
              aria-label={`Record arm ${t.name}`}
              aria-pressed={t.arm}
              data-hint="Record arm this track."
              onClick={() => editTrack(t, `${t.arm ? 'Disarm' : 'Arm'} ${t.name}`, (x) => (x.arm = !x.arm))}
            >
              ●
            </button>
          </>,
        )}
        <div className="mx-db">
          <span>{dbText(t.fader)}</span>
          <button
            className="mx-b more"
            aria-label={`${t.name} track menu`}
            data-hint="Track menu: solo, mute, change sound, freeze, bounce in place, remove."
            onClick={(e) => openTrackMenu(t, e.currentTarget, say)}
          >
            ⋮
          </button>
        </div>
        <button
          className="mx-route"
          data-hint="Where this strip goes: MASTER, the DRUMS BUS or one of your buses."
          onClick={(e) =>
            openMenu(e.currentTarget, [
              { header: `${t.name} goes to` },
              {
                label: '→ MASTER',
                checked: route === 'master',
                action: () => editTrack(t, `${t.name} to MASTER`, (x) => (x.route = 'master')),
              },
              {
                label: '→ DRUMS BUS',
                checked: route === 'drums',
                action: () => editTrack(t, `${t.name} to DRUMS BUS`, (x) => (x.route = 'drums')),
              },
              ...buses.map((b) => ({
                label: `→ ${b.name}`,
                checked: route === `bus:${b.id}`,
                action: () => editTrack(t, `${t.name} to ${b.name}`, (x) => (x.route = `bus:${b.id}`)),
              })),
              { sep: true },
              {
                label: '+ NEW BUS',
                disabled: buses.length >= MAX_BUSES,
                hint: `Up to ${MAX_BUSES} buses: group tracks under one fader and one set of effects.`,
                action: () =>
                  edit(`New bus for ${t.name}`, (d) => {
                    const id = addBus(d);
                    const x = d.tracks.find((y) => y.id === t.id);
                    if (id && x) x.route = `bus:${id}`;
                  }),
              },
            ])
          }
        >
          → {routeName(song, route)}
        </button>
      </div>
    );
  };

  // ---------- returns, drums bus, user buses, master ----------
  const returnStrip = (k: 'A' | 'B') => {
    const r = rets[k],
      name = `RETURN ${k}`,
      fx = EFFECTS[r.effect as EffectId];
    const setR = (label: string, fn: (x: typeof r) => void) =>
      edit(`${name} ${label}`, (d) => fn(d.console.returns![k]));
    const feeds = song.tracks.some((t) => !t.mute && sound.has(t.id) && t.sends[k] > 0);
    return (
      <div key={k} className="mx-strip ret" data-strip={`return:${k}`}>
        {scribble(`return:${k}`, name, `${fx?.name ?? r.effect} · ${r.preset ?? ''}`, '#C4C8CE')}
        {!folds.eq && (
          <div className="mx-sec mx-k2">
            {eqKnob(
              name,
              'HIGH',
              r.eqHigh ?? 0,
              (v) => setR('high', (x) => (x.eqHigh = v)),
              '8 kHz shelf on the effect',
            )}
            {eqKnob(
              name,
              'LOW',
              r.eqLow ?? 0,
              (v) => setR('low', (x) => (x.eqLow = v)),
              '100 Hz shelf on the effect',
            )}
          </div>
        )}
        {!folds.knobs && (
          <div className="mx-sec mx-k2">{panKnob(name, r.pan, (v) => setR('pan', (x) => (x.pan = v)))}</div>
        )}
        {!folds.inserts && (
          <div className="mx-ins" style={{ '--rows': insertRows } as CSSProperties}>
            <div className="mx-ir">
              <span className={`mx-light${bypass ? ' dim' : ''}`} aria-hidden="true" />
              <button
                className="mx-iname"
                onClick={() => setPanel({ owner: k, index: 0 })}
                data-hint={`${name}'s effect: tap to open it, change its preset or swap the effect.`}
              >
                {r.preset ?? fx?.name}
              </button>
            </div>
          </div>
        )}
        {faderZone(
          name,
          r.level,
          (db) => setR('volume', (x) => (x.level = db)),
          <LedMeter meter={`b${k === 'A' ? 1 : 2}`} rest={r.mute ? 'r' : feeds ? 'g' : 'b'} />,
          muteBtn(name, !!r.mute, () => setR(r.mute ? 'unmute' : 'mute', (x) => (x.mute = !x.mute))),
        )}
        <div className="mx-db">
          <span>{dbText(r.level)}</span>
        </div>
        <div className="mx-route fixed">→ MASTER</div>
      </div>
    );
  };

  const busStrip = (
    key: string,
    name: string,
    sub: string,
    fader: number,
    mute: boolean,
    list: Insert[],
    meter: string,
    setF: (label: string, fn: (d: Song) => void) => void,
    extra?: ReactNode,
  ) => {
    const routed = song.tracks.filter((t) => (key === 'drums' ? routeOf(t) === 'drums' : t.route === key));
    const feeds = routed.some((t) => !t.mute && sound.has(t.id));
    return (
      <div key={key} className="mx-strip bus" data-strip={key}>
        {scribble(key, name, sub, key === 'drums' ? '#ff5a4f' : '#b78cff', eBadge(key, list, name))}
        {inserts(key, list, name)}
        {faderZone(
          name,
          fader,
          (db) => setF('volume', (d) => setBusValue(d, key, 'fader', db)),
          <LedMeter meter={meter} rest={mute ? 'r' : feeds ? 'g' : 'b'} />,
          muteBtn(name, mute, () =>
            setF(mute ? 'unmute' : 'mute', (d) => setBusValue(d, key, 'mute', !mute)),
          ),
        )}
        <div className="mx-db">
          <span>{dbText(fader)}</span>
          {extra}
        </div>
        <div className="mx-route fixed">→ MASTER</div>
      </div>
    );
  };

  const masterStrip = () => (
    <div className="mx-strip master" data-strip="master">
      {scribble(
        'master',
        'MASTER',
        song.finish.master ? 'to FINISH · OUT 1–2' : 'OUT 1–2',
        '#7CFFB2',
        eBadge('master', master.inserts, 'MASTER'),
        master.automixWhy,
      )}
      {!folds.eq && (
        <div className="mx-sec mx-k2">
          {eqKnob(
            'Master',
            'HIGH',
            master.eqHigh,
            (v) => edit('Master high', (d) => (d.console.master!.eqHigh = v)),
            '8 kHz shelf on the whole mix',
          )}
          {eqKnob(
            'Master',
            'LOW',
            master.eqLow,
            (v) => edit('Master low', (d) => (d.console.master!.eqLow = v)),
            '100 Hz shelf on the whole mix',
          )}
        </div>
      )}
      {!folds.knobs && (
        <div className="mx-sec mx-k2">
          <MiniKnob
            label="WIDTH"
            value={master.width}
            min={0}
            max={2}
            def={1}
            step={0.05}
            undo="Master width"
            show={(v) => `${Math.round(v * 100)} %`}
            hint="0 = mono, 100 % = as mixed, 200 % = wider"
            onChange={(v) =>
              edit('Master width', (d) => (d.console.master!.width = Math.round(v * 100) / 100))
            }
          />
          <MiniKnob
            label="BAL"
            value={master.balance}
            min={-1}
            max={1}
            def={0}
            step={0.05}
            undo="Master balance"
            show={panText}
            onChange={(v) =>
              edit('Master balance', (d) => (d.console.master!.balance = Math.round(v * 100) / 100))
            }
          />
        </div>
      )}
      {inserts('master', master.inserts, 'MASTER')}
      <div className="mx-fz">
        <div className="mx-msb mx-mbtns">
          <button
            className={`mx-b mono${master.monoBass ? ' on' : ''}`}
            aria-label="MONO BASS"
            aria-pressed={!!master.monoBass}
            data-hint="MONO BASS: everything under 120 Hz plays in the middle, so the low end stays solid on any speaker (works with FINISH off)."
            onClick={() =>
              edit(
                `MONO BASS ${master.monoBass ? 'off' : 'on'}`,
                (d) => (d.console.master!.monoBass = !master.monoBass),
              )
            }
          >
            MONO
            <br />
            BASS
          </button>
          {song.finish.applied && (
            <button
              className="mx-b why"
              aria-label="AUTOMIX: WHY?"
              data-hint="What AutoMix did to each strip, and why."
              onClick={() => setWhy(true)}
            >
              AUTOMIX
              <br />
              WHY?
            </button>
          )}
        </div>
        <LedMeter meter="mL" rest={sound.size ? 'g' : 'b'} />
        <LedMeter meter="mR" rest={sound.size ? 'g' : 'b'} />
        <Fader
          name="Master"
          db={master.fader}
          onChange={(db) => edit('Master volume', (d) => (d.console.master!.fader = db))}
        />
      </div>
      <div className="mx-db">
        <span>{dbText(master.fader)}</span>
      </div>
      <div className="mx-route fixed">OUT 1–2</div>
    </div>
  );

  // ---------- snapshots ----------
  const mixes = con.mixes ?? [];
  const cur = mixes.find((m) => m.id === con.mixCurrent);
  const snapMenu = (el: Element) =>
    openMenu(el, [
      { header: 'MIX SNAPSHOTS' },
      ...mixes.map((m) => ({
        label: m.name,
        checked: m.id === con.mixCurrent,
        hint: 'Tap to recall this mix (Ctrl+Z goes back).',
        action: () => {
          edit(`Recall ${m.name}`, (d) => {
            recallMix(d, m.id);
          });
          say(`${m.name} recalled. Ctrl+Z goes back.`);
        },
      })),
      ...(mixes.length ? [{ sep: true as const }] : []),
      {
        label: 'SAVE THIS MIX AS A NEW SNAPSHOT',
        action: () => {
          let n = '';
          edit('Save mix snapshot', (d) => {
            const id = saveMix(d);
            n = d.console.mixes!.find((m) => m.id === id)!.name;
          });
          say(`Saved as “${n}”. Recall it any time from SNAPSHOTS.`);
        },
      },
      ...(cur
        ? [
            {
              label: `UPDATE “${cur.name}” WITH THIS MIX`,
              action: () => edit(`Update ${cur.name}`, (d) => void updateMix(d, cur.id)),
            },
            {
              label: `RENAME “${cur.name}”…`,
              action: () =>
                setNaming({
                  title: 'RENAME SNAPSHOT',
                  value: cur.name,
                  ok: (v) => edit(`Rename snapshot to ${v}`, (d) => renameMix(d, cur.id, v)),
                }),
            },
            {
              label: `DELETE “${cur.name}”`,
              action: () => edit(`Delete ${cur.name}`, (d) => deleteMix(d, cur.id)),
            },
          ]
        : []),
    ]);

  const whyList = [
    ...song.tracks.filter((t) => t.automixWhy).map((t) => [t.name, t.automixWhy!] as const),
    ...(master.automixWhy ? [['MASTER', master.automixWhy] as const] : []),
  ];

  return (
    <div
      className={`mixer${touch ? ' touch' : ''}${popout ? ' popout' : ''}`}
      ref={root}
      style={{ '--sw': `${sw}px` } as CSSProperties}
    >
      <div className="mx-head">
        <ChromeButton
          className={mutes ? 'warn' : ''}
          disabled={!mutes}
          data-hint={withKey('Turn every mute off.', 'clearMutes')}
          onClick={() => store.edit('Clear all mutes', (d) => d.tracks.forEach((t) => (t.mute = false)))}
        >
          {mutes ? `CLEAR ALL MUTES (${mutes})` : 'NO MUTES'}
        </ChromeButton>
        <ChromeButton
          disabled={!anySolo}
          data-hint="Turn every solo off."
          onClick={() => store.edit('Clear solos', (d) => d.tracks.forEach((t) => (t.solo = false)))}
        >
          {anySolo ? 'CLEAR SOLOS' : 'NO SOLOS'}
        </ChromeButton>
        <ChromeButton
          className={bypass ? 'hc-on' : ''}
          aria-pressed={bypass}
          data-hint={withKey('Bypass every effect at once to compare (undoable). Sends stay.', 'fxOff')}
          onClick={() => {
            store.edit(bypass ? 'Turn effects back on' : 'Disable all FX', (d) => {
              d.console.fxBypassAll = !bypass;
            });
            say(bypass ? 'Effects back on.' : 'All effects bypassed (Ctrl+Z undoes).');
          }}
        >
          {bypass ? 'FX OFF · RESTORE' : 'DISABLE ALL FX'}
        </ChromeButton>
        <ChromeButton
          data-hint="Every track fader back to 0 dB."
          onClick={() => store.edit('Faders to 0 dB', (d) => d.tracks.forEach((t) => (t.fader = 0)))}
        >
          FADERS TO 0 dB
        </ChromeButton>
        <button
          className="pl-lcd bg-lcd mx-snap"
          data-hint="Mix snapshots: save the mix under a name, recall it any time."
          onClick={(e) => snapMenu(e.currentTarget)}
        >
          <span className="pl-lcd-l">SNAPSHOTS ▾</span>
          <span className="pl-lcd-v">
            {cur?.name ?? (mixes.length ? `${mixes.length} saved` : 'none yet')}
          </span>
        </button>
        <span className="mx-head-gap" />
        {/* the fold buttons stay together, side by side (John 2026-12-12) */}
        <span className="mx-folds">
          {(['eq', 'knobs', 'inserts'] as const).map((k) => (
            <ChromeButton
              key={k}
              className="small"
              on={!folds[k]}
              aria-pressed={!folds[k]}
              data-hint={
                k === 'eq'
                  ? 'Show or fold the strip EQ (LC, HC, HIGH, LOW, MID + SWEEP).'
                  : k === 'knobs'
                    ? 'Show or fold PAN and the SEND knobs.'
                    : 'Show or fold the effect slots.'
              }
              onClick={() => setFold(k)}
            >
              {folds[k] ? '▸' : '▾'} {k.toUpperCase()}
            </ChromeButton>
          ))}
        </span>
        <span className="mx-zoom">
          <ChromeButton
            className="small"
            disabled={zoom === 0}
            aria-label="Narrower strips"
            data-hint="Narrower strips: more of them on screen."
            onClick={() => setZ(zoom - 1)}
          >
            −
          </ChromeButton>
          <span className="pl-lcd bg-lcd">
            <span className="pl-lcd-l">STRIPS</span>
            <span className="pl-lcd-v">{ZOOM_NAMES[zoom]}</span>
          </span>
          <ChromeButton
            className="small"
            disabled={zoom === 2}
            aria-label="Wider strips"
            data-hint="Wider strips."
            onClick={() => setZ(zoom + 1)}
          >
            +
          </ChromeButton>
        </span>
        {!popout && (
          <ChromeButton
            className="small"
            data-hint="POP OUT: the MIXER in its own window for a second monitor. It follows the song live."
            onClick={() => {
              if (!openMixerWindow())
                say('The browser blocked the window: allow pop-ups for PADLAB, then tap POP OUT again.');
            }}
          >
            POP OUT ⧉
          </ChromeButton>
        )}
      </div>

      <div className="mx-body" style={{ height: boxH }}>
        <MasterMeter />
        <div className="mx-strips" ref={strips}>
          {song.tracks.map(trackStrip)}
          <span className="mx-gap" />
          {returnStrip('A')}
          {returnStrip('B')}
          {busStrip(
            'drums',
            'DRUMS BUS',
            `${song.tracks.filter((t) => routeOf(t) === 'drums').length} tracks`,
            drums.fader,
            !!drums.mute,
            drums.inserts,
            'b0',
            (label, fn) => edit(`DRUMS BUS ${label}`, fn),
          )}
          {buses.map((b, k) =>
            busStrip(
              `bus:${b.id}`,
              b.name,
              `${song.tracks.filter((t) => t.route === `bus:${b.id}`).length} tracks`,
              b.fader,
              b.mute,
              b.inserts,
              `b${3 + k}`,
              (label, fn) => edit(`${b.name} ${label}`, fn),
              <button
                className="mx-b more"
                aria-label={`${b.name} menu`}
                data-hint="Bus menu: rename or remove (its tracks go back to MASTER)."
                onClick={(e) =>
                  openMenu(e.currentTarget, [
                    { header: b.name },
                    { label: 'RENAME…', action: () => setRenaming(`bus:${b.id}`) },
                    {
                      label: 'REMOVE BUS',
                      action: () => edit(`Remove ${b.name}`, (d) => removeBus(d, b.id)),
                    },
                  ])
                }
              >
                ⋮
              </button>,
            ),
          )}
          {buses.length < MAX_BUSES && (
            <button
              className="mx-addbus"
              data-hint={`+ BUS: group tracks under one fader and one set of effects (up to ${MAX_BUSES}). Send a track there with its → button.`}
              onClick={() => edit('Add bus', (d) => void addBus(d))}
            >
              + BUS
            </button>
          )}
          {masterStrip()}
        </div>
      </div>

      {adding !== null && (
        <div className="modal" role="dialog" aria-modal="true" aria-label="Add an effect">
          <div className="pl-gloss fx-pick">
            <h2 className="pl-gloss-title">ADD AN EFFECT TO {stripName(song, adding).toUpperCase()}</h2>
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
      {naming && <NameDialog {...naming} onClose={() => setNaming(null)} />}
      {why && (
        <div
          className="modal"
          role="dialog"
          aria-modal="true"
          aria-label="What AutoMix did"
          onClick={(e) => e.target === e.currentTarget && setWhy(false)}
        >
          <div className="pl-gloss mx-why">
            <h2 className="pl-gloss-title">WHAT AUTOMIX DID ({song.finish.applied})</h2>
            <div className="mx-why-list">
              {whyList.length ? (
                whyList.map(([n, w]) => (
                  <section key={n}>
                    <h3>{n}</h3>
                    {w.split('\n').map((l, i) => (
                      <p key={i}>{l}</p>
                    ))}
                  </section>
                ))
              ) : (
                <p>AutoMix left every strip as it was (all LOCKED).</p>
              )}
            </div>
            <ChromeButton onClick={() => setWhy(false)}>CLOSE</ChromeButton>
          </div>
        </div>
      )}
      {panel && <EffectPanel target={panel} song={song} onClose={() => setPanel(null)} />}
    </div>
  );
}

function setBusValue(d: Song, key: string, what: 'fader' | 'mute', v: number | boolean) {
  const b = key === 'drums' ? d.console.drums! : d.console.buses?.find((x) => x.id === key.slice(4));
  if (!b) return;
  if (what === 'fader') b.fader = v as number;
  else b.mute = v as boolean;
}

function NameDialog({
  title,
  value,
  ok,
  onClose,
}: {
  title: string;
  value: string;
  ok: (v: string) => void;
  onClose: () => void;
}) {
  const [v, setV] = useState(value);
  const done = () => {
    if (v.trim()) ok(v.trim().slice(0, 30));
    onClose();
  };
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
      <div className="pl-gloss mx-name">
        <h2 className="pl-gloss-title">{title}</h2>
        <input
          className="input"
          autoFocus
          value={v}
          maxLength={30}
          aria-label="Name"
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setV(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') done();
            if (e.key === 'Escape') onClose();
          }}
        />
        <div className="row">
          <ChromeButton onClick={done}>OK</ChromeButton>
          <ChromeButton onClick={onClose}>CANCEL</ChromeButton>
        </div>
      </div>
    </div>
  );
}

/**
 * The effect slots: a light (green on / red off, tap = on / off) and the name (tap = open, right-click or hold = menu).
 * Drag a slot onto another strip to copy it with its settings (touch: hold, then drag) — FL Studio's habit, John 2026-12-11.
 */
function InsertRows({
  stripKey,
  list,
  rows,
  bypassAll,
  touch,
  scName,
  ownerName,
  onOpen,
  onToggle,
  onMenu,
  onAdd,
  onCopy,
  scroller,
}: {
  stripKey: string;
  list: Insert[];
  rows: number;
  bypassAll: boolean;
  touch: boolean;
  scName?: string;
  ownerName: string;
  onOpen: (i: number) => void;
  onToggle: (i: number) => void;
  onMenu: (i: number, at: Element | { x: number; y: number }) => void;
  onAdd: () => void;
  onCopy: (i: number, toKey: string) => void;
  scroller: React.RefObject<HTMLDivElement | null>;
}) {
  const g = useRef<{
    i: number;
    x: number;
    y: number;
    lastX: number;
    armed: boolean;
    dragging: boolean;
    timer: number;
    ghost?: HTMLElement;
    el: HTMLElement;
    mouse: boolean;
  } | null>(null);
  const noClick = useRef(false);
  const end = () => {
    const s = g.current;
    if (!s) return;
    s.el.ownerDocument.defaultView?.clearTimeout(s.timer);
    s.ghost?.remove();
    s.el.classList.remove('armed');
    s.el.ownerDocument.querySelectorAll('.mx-strip.drop').forEach((x) => x.classList.remove('drop'));
    g.current = null;
  };
  const targetAt = (doc: Document, x: number, y: number) =>
    (doc.elementFromPoint(x, y)?.closest('[data-strip]') as HTMLElement | null)?.dataset.strip;
  return (
    <div className="mx-ins" style={{ '--rows': rows } as CSSProperties}>
      {list.map((f, i) => {
        const def = EFFECTS[f.id as EffectId];
        const name = f.preset ?? def?.name ?? f.id,
          mix = Math.round((f.mix ?? 1) * 100);
        return (
          <div className="mx-ir" key={i}>
            <button
              className={`mx-light${f.bypass ? ' off' : ''}${bypassAll ? ' dim' : ''}`}
              aria-label={`${def?.name ?? f.id} ${f.bypass ? 'off' : 'on'}`}
              aria-pressed={!f.bypass}
              data-hint={`${def?.name ?? f.id} is ${f.bypass ? 'OFF (red): tap to turn it on.' : 'ON (green): tap to turn it off.'}${bypassAll ? ' (DISABLE ALL FX is on.)' : ''}`}
              onClick={() => onToggle(i)}
            />
            <button
              className={`mx-iname${f.bypass || bypassAll ? ' off' : ''}`}
              data-hint={`${def?.name ?? f.id}${f.preset ? ` · ${f.preset}` : ''}${mix < 100 ? ` · MIX ${mix} %` : ''}: tap to open; right-click or hold for bypass, mix, move, remove. Drag it onto another strip to copy it.`}
              onClick={() => {
                if (noClick.current) return void (noClick.current = false);
                onOpen(i);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                if (!touch) onMenu(i, { x: e.clientX, y: e.clientY });
              }}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                const el = e.currentTarget,
                  win = el.ownerDocument.defaultView!;
                el.setPointerCapture(e.pointerId);
                const mouse = e.pointerType === 'mouse';
                const s = {
                  i,
                  x: e.clientX,
                  y: e.clientY,
                  lastX: e.clientX,
                  armed: mouse,
                  dragging: false,
                  timer: 0,
                  el,
                  mouse,
                };
                if (!mouse)
                  s.timer = win.setTimeout(() => {
                    s.armed = true;
                    el.classList.add('armed'); // held: lift = menu, move = copy to another strip
                  }, 450);
                g.current = s;
              }}
              onPointerMove={(e) => {
                const s = g.current;
                if (!s) return;
                const far = Math.hypot(e.clientX - s.x, e.clientY - s.y) > 8;
                if (!s.armed) {
                  // a finger moving before the hold: scroll the strips instead
                  if (far) s.el.ownerDocument.defaultView?.clearTimeout(s.timer);
                  if (scroller.current) scroller.current.scrollLeft -= e.clientX - s.lastX;
                  s.lastX = e.clientX;
                  if (far) s.timer = 0;
                  return;
                }
                if (!s.dragging && !far) return;
                const doc = s.el.ownerDocument;
                if (!s.dragging) {
                  s.dragging = true;
                  const gh = doc.createElement('div');
                  gh.className = 'mx-ghost';
                  gh.textContent = `${def?.name ?? f.id} → ?`;
                  doc.body.appendChild(gh);
                  s.ghost = gh;
                }
                const to = targetAt(doc, e.clientX, e.clientY);
                doc.querySelectorAll('.mx-strip.drop').forEach((x) => x.classList.remove('drop'));
                if (to && to !== stripKey)
                  doc.querySelector(`[data-strip="${CSS.escape(to)}"]`)?.classList.add('drop');
                s.ghost!.style.left = `${e.clientX + 12}px`;
                s.ghost!.style.top = `${e.clientY + 12}px`;
                s.ghost!.textContent =
                  to && to !== stripKey
                    ? `COPY ${def?.name ?? f.id} TO ${to === 'master' ? 'MASTER' : '…'}`
                    : `${def?.name ?? f.id}: drop on a strip`;
              }}
              onPointerUp={(e) => {
                const s = g.current;
                if (!s) return;
                const doc = s.el.ownerDocument;
                if (s.dragging) {
                  const to = targetAt(doc, e.clientX, e.clientY);
                  noClick.current = true;
                  end();
                  if (to && to !== stripKey) onCopy(i, to);
                  return;
                }
                const held = !s.mouse && s.armed;
                end();
                if (held) {
                  noClick.current = true;
                  onMenu(i, e.currentTarget);
                }
              }}
              onPointerCancel={end}
            >
              {name}
              {mix < 100 && <span className="mx-mix"> {mix}%</span>}
            </button>
          </div>
        );
      })}
      {scName && <div className="mx-sc">SC ← {scName}</div>}
      <button
        className="mx-add"
        onClick={onAdd}
        aria-label={`Add an effect to ${ownerName}`}
        data-hint="Add an insert effect."
      >
        + FX
      </button>
    </div>
  );
}
