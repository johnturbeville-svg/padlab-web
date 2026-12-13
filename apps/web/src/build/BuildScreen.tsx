/**
 * BEAT GRID (Windows BuildScreen): views 1–8, PAGE / PAD ZOOM / LENGTH / RES, Pattern name + NEW + COPY,
 * the position bar and step ruler (cursor, selection, Ctrl+A/C/X/V), track strips (volume, E, M, S, ⋯),
 * the tools row and the panels below. Sizes follow the Windows maths: pads are a 1/16 square tall and
 * as wide as the time they last.
 */
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as RPE,
} from 'react';
import { ChromeButton, useHint, withKey } from '@padlab/ui-kit';
import {
  MAX_PATTERN_BARS,
  RESOLUTIONS,
  arpOf,
  clearStepRange,
  copyPattern,
  copyRange,
  frozenBlockFiles,
  keyName,
  makeTrack,
  regroup,
  newPattern,
  padWidthInSquares,
  pasteAt,
  resolutionName,
  setPatternBars,
  setPatternSteps,
  setResolution,
  setStep,
  toggleStep,
  uniqueId,
  type Block,
  type Song,
  type StepClip,
  type Track,
} from '@padlab/model';
import type { Manifest } from '@padlab/soundlib';
import { stepNoteFor } from '@padlab/engine';
import { store, useSong } from '../state';
import { ensureEngine, getEngine } from '../transport';
import { library } from '../sounds';
import { instrumentLabel } from '../instruments';
import { setPianoTrack, setSelectedTrack, shiftLatch, useScreenActions, useSelectedTrack } from '../actions';
import { openMenu, type MenuItem } from '../menu';
import type { ScreenId } from '../screens';
import { usePref } from '../prefs';
import { FoldButtons, useFolds } from '../folds';
import { BuildPanels, Lcd, PANEL_KEYS, panelsFor } from './BuildPanels';
import { BeatTools } from './BeatTools';
import { TrackGlyph } from './TrackGlyph';
import { openEditSound } from './EditSound';
import { openSoundPicker } from './SoundPicker';
import { TrackButtons, VolKnob, openTrackMenu, soundActionsFor } from './trackStrip';

export type PadColors = 'track' | 'random' | 'velocity';
export const VIEWS = [
  'FULL',
  'PADS ONLY',
  'PADS + STEP',
  'GROOVE',
  'MIX',
  'BIG PADS',
  'OVERVIEW',
  'PERFORM',
] as const;
const PAD_GAP = 3,
  ROW_GAP = 4,
  RULER = 30;
const NEW_COLORS = [
  '#3AA0FF',
  '#22D3A6',
  '#FFB020',
  '#FF5FA2',
  '#8B6CFF',
  '#7CE0FF',
  '#FF6A3D',
  '#B07CFF',
  '#5B8CFF',
  '#FFE45C',
];

/** One clipboard for the session (Ctrl+C on BEAT GRID). */
let clipboard: StepClip | null = null;

function randomColor(trackId: string, i: number) {
  let h = 2166136261;
  for (const c of trackId + ':' + i) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return `hsl(${(h >>> 0) % 360} 85% 58%)`;
}
const zoomOf = () => Number(document.body.style.zoom || 1);

type Row =
  { kind: 'kit'; kitId: string; name: string; folded: boolean } | { kind: 'track'; t: Track; inKit: boolean };

export function BuildScreen({
  blockIndex,
  touch,
  setBlockIndex,
  onGo,
}: {
  blockIndex: number;
  touch: boolean;
  setBlockIndex?: (bi: number) => void;
  onGo?: (s: ScreenId) => void;
}) {
  const song = useSong((s) => s);
  const block = song.blocks[blockIndex] ?? song.blocks[0]!;
  const bi = song.blocks.indexOf(block);
  const { say } = useHint();
  const [view, setViewPref] = usePref('padlab.build.view', 0);
  const [padZoom, setPadZoomPref] = usePref('padlab.build.padZoom', 1);
  const folds = useFolds('build', 'padlab.build.panelsFolded', view !== 7); // PERFORM has nothing to fold
  const folded = folds.bottom,
    topFolded = folds.top;
  const [panelFolds, setPanelFolds] = usePref('padlab.build.panelFolds', 0);
  const [padColors, setPadColors] = usePref<PadColors>('padlab.build.padColors', 'track');
  const [velPreset, setVelPresetPref] = usePref('padlab.velPreset', 100);
  const [velScopeAll, setVelScopeAll] = usePref('padlab.build.velScopeAll', false);
  const [page, setPage] = useState(0);
  const [cursor, setCursorState] = useState(0);
  const [sel, setSel] = useState<{ from: number; to: number }>({ from: 0, to: 0 });
  const [selTracks, setSelTracks] = useState<string[]>([]);
  const [ghosts, setGhosts] = useState<Set<string>>(new Set());
  const [selStep, setSelStep] = useState(0);
  const [tools, setTools] = useState(false);
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [width, setWidth] = useState(1200);
  const rootRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  useEffect(() => void library.loadManifest().then(setManifest), []);
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const fit = () => setWidth(el.clientWidth);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const selectedId = useSelectedTrack();
  const track = song.tracks.find((t) => t.id === selectedId) ?? song.tracks[0]!;
  const selectTrack = (id: string) => setSelectedTrack(id);
  const selectPattern = (nb: number) => {
    setBlockIndex?.(nb);
    setPage(0);
    setCursorState(0);
    setSel({ from: 0, to: 0 });
    setSelTracks([]);
    setGhosts(new Set());
  };
  useEffect(() => {
    setPage(0);
    setCursorState(0);
    setSel({ from: 0, to: 0 });
    setSelTracks([]);
    setGhosts(new Set());
  }, [bi]);
  useEffect(() => {
    getEngine()?.setBlock(bi);
  }, [bi]);

  // ---------- the Windows geometry ----------
  const spb = Math.max(1, block.stepsPerBeat || 4),
    spBar = spb * 4,
    len = block.lengthSteps;
  const perform = view === 7,
    big = view === 5,
    overview = view === 6;
  const maxZoom = 3;
  const cap = spBar <= 64 ? Math.floor(64 / spBar) * spBar : 64;
  const z = Math.min(padZoom, maxZoom);
  const cols = overview
    ? Math.min(cap, len)
    : big
      ? Math.max(1, spBar / 2)
      : Math.max(1, Math.min(cap, z <= 0 ? spBar / 2 : spBar * (1 << (z - 1)), Math.max(len, spBar / 2)));
  const pageCount = Math.max(1, Math.ceil(len / cols));
  const pg = Math.min(page, pageCount - 1);
  const first = pg * cols;
  const sixteenths = Math.max(1, cols * padWidthInSquares(spb));
  // workspace first (John 2026-12-12): the strips give way on smaller screens so a page of pads fits at 30 px
  const padsNeed =
    big || overview || perform || padZoom >= 2 ? 0 : sixteenths * (30 + PAD_GAP) - PAD_GAP + 14 + 16; // + a desktop scrollbar
  // narrow E M S ⋮ and a tight knob (John 2026-12-12) hand their room to the pads
  const baseStrip = Math.round(Math.max(190, Math.min(300, width * 0.25, padsNeed ? width - padsNeed : 300)));
  const s = Math.floor((width - baseStrip - 14 + PAD_GAP) / sixteenths) - PAD_GAP;
  const lim = (lo: number, hi: number, v: number) => Math.max(lo, Math.min(hi, v));
  const zoomedOut = padZoom >= 2;
  const sq = perform
    ? 0
    : big
      ? lim(40, 84, s)
      : overview
        ? lim(14, 46, s)
        : // pads shrink with the screen, but stay bigger than the small buttons
          lim(zoomedOut ? 14 : 30, 92, s);
  const pitch = Math.max((sq + PAD_GAP) * padWidthInSquares(spb), 10 + PAD_GAP);
  const padX = (c: number) => Math.round(c * pitch);
  const padsW = Math.max(0, padX(cols) - PAD_GAP);
  const stripW = perform
    ? baseStrip
    : baseStrip + lim(0, 220, width - (baseStrip + 14 + padsW + PAD_GAP) - 8);
  const rowH = overview || (zoomedOut && !big) ? Math.max(sq, 30) : sq;
  const visibleRows = big ? 6 : folded ? 12 : 8;
  const panelsInView = [0, 2, 3, 4].includes(view);
  // nothing below the pads but the bar (panels folded, or a view without panels): the pads fill the screen down to it
  const shownPanels = panelsFor(view, folded);
  const fill = !perform && PANEL_KEYS.every((k, i) => !shownPanels[k] || panelFolds & (1 << i));
  const [roomH, setRoomH] = useState(0);
  useLayoutEffect(() => {
    if (!fill) return;
    const fit = () => {
      const g = gridRef.current;
      if (!g) return;
      const zoom = Number(document.body.style.zoom || 1);
      const below = (q: string) => document.querySelector(q)?.getBoundingClientRect().height ?? 0;
      setRoomH(
        Math.floor(
          (innerHeight - g.getBoundingClientRect().top) / zoom -
            below('.foot') -
            below('.bg-tools') -
            below('.bg-panels') -
            (folded ? 22 : 24),
        ),
      );
    };
    fit();
    // the footer and the rows above change height on their own (a hint wraps, the transport moves): measure again
    const ro = new ResizeObserver(fit);
    for (const q of ['.foot', '.pl-chrome', '.bg-top']) {
      const el = document.querySelector(q);
      if (el) ro.observe(el);
    }
    window.addEventListener('resize', fit);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, [fill, folded, topFolded, view, width, rowH, panelFolds]);
  const rowsH = RULER + visibleRows * (rowH + ROW_GAP) + 4;
  const gridH = fill ? Math.max(RULER + 3 * (rowH + ROW_GAP), roomH || rowsH) : rowsH;
  const compact = rowH < 44;
  const narrow = pitch - PAD_GAP < 22;

  const setView = (v: number) => {
    setViewPref(v);
    setPage(0);
    say(`VIEW ${v + 1}: ${VIEWS[v]}.`);
  };
  const setPadZoom = (nz: number) => {
    nz = lim(0, maxZoom, nz);
    if (nz === padZoom) return;
    setPadZoomPref(nz);
    const nc = Math.max(
      1,
      Math.min(cap, nz <= 0 ? spBar / 2 : spBar * (1 << (nz - 1)), Math.max(len, spBar / 2)),
    );
    setPage(Math.floor(first / nc)); // keep the same bars in view
  };
  const setCursor = (st: number) => setCursorState(lim(0, MAX_PATTERN_BARS * spBar, st));

  // ---------- rows: kits fold under their header ----------
  const rows: Row[] = [];
  const seenKits = new Set<string>();
  for (const t of song.tracks) {
    if (t.kitId && !seenKits.has(t.kitId)) {
      seenKits.add(t.kitId);
      const kit = song.kits.find((k) => k.id === t.kitId);
      rows.push({ kind: 'kit', kitId: t.kitId, name: kit?.name ?? 'Kit', folded: !!kit?.folded });
    }
    const kit = t.kitId ? song.kits.find((k) => k.id === t.kitId) : undefined;
    if (!kit?.folded) rows.push({ kind: 'track', t, inKit: !!t.kitId });
  }
  const playable = song.tracks.filter((t) => !song.kits.find((k) => k.id === t.kitId)?.folded);
  const anySolo = song.tracks.some((t) => t.solo);
  const bypass = song.console.fxBypassAll === true;
  const hasSel = sel.to > sel.from;
  const barText = (st: number) => `${Math.floor(st / spBar) + 1}.${Math.floor((st % spBar) / spb) + 1}`;
  const bars = len / spBar;

  // ---------- pads: tap toggles; SHIFT (key or touch latch) + drag draws a run ----------
  const audition = (t: Track, vel: number) => {
    if (getEngine()?.status().playing) return;
    const ti = store.get().tracks.findIndex((x) => x.id === t.id);
    void ensureEngine()
      .then((e) => e.noteOn(ti, stepNoteFor(t), vel / 127))
      .catch(() => {});
  };
  const draw = useRef<{ t: Track; on: boolean; last: number; el: HTMLElement } | null>(null);
  const justDrew = useRef(false);
  const colAt = (el: HTMLElement, clientX: number) =>
    lim(
      0,
      cols - 1,
      Math.floor(((clientX - el.getBoundingClientRect().left) / zoomOf() + PAD_GAP / 2) / pitch),
    );
  const stroke = (col: number) => {
    const d = draw.current!;
    const from = Math.min(d.last < 0 ? col : d.last, col),
      to = Math.max(d.last < 0 ? col : d.last, col);
    store.edit('draw', (x) => {
      for (let c = from; c <= to; c++) setStep(x as Song, bi, d.t.id, first + c, d.on, velPreset);
    });
    d.last = col;
  };
  const padsDown = (t: Track) => (e: RPE<HTMLDivElement>) => {
    // SHIFT + drag draws a run; right-click + drag erases along the row (FL).
    const erase = e.button === 2;
    if (!erase && (!(e.shiftKey || shiftLatch.on) || e.button !== 0)) return;
    e.preventDefault();
    const el = e.currentTarget;
    const col = colAt(el, e.clientX);
    const on = !erase && !block.parts.find((p) => p.trackId === t.id)?.steps.some((x) => x.i === first + col);
    store.begin(`${on ? 'Draw' : 'Erase'} ${t.name} steps`);
    draw.current = { t, on, last: -1, el };
    el.setPointerCapture(e.pointerId);
    stroke(col);
    if (on) audition(t, velPreset);
  };
  const padsMove = (e: RPE<HTMLDivElement>) => {
    if (draw.current?.el === e.currentTarget) stroke(colAt(e.currentTarget, e.clientX));
  };
  const padsUp = () => {
    if (!draw.current) return;
    draw.current = null;
    store.commit();
    justDrew.current = true;
    setTimeout(() => (justDrew.current = false), 0);
  };
  const padClicked = (t: Track, step: number) => {
    if (justDrew.current) return;
    const wasOn = !!block.parts.find((p) => p.trackId === t.id)?.steps.some((x) => x.i === step);
    selectTrack(t.id);
    setSelStep(step);
    store.edit(`${wasOn ? 'Remove' : 'Add'} ${t.name} step ${step + 1}`, (d) => {
      toggleStep(d as Song, bi, t.id, step, velPreset);
    });
    if (!wasOn) audition(t, velPreset);
  };

  // ---------- ruler: tap = cursor (where Ctrl+V pastes), drag = select bars ----------
  const ruler = useRef<{ down: number; x0: number } | null>(null);
  const rulerDown = (e: RPE<HTMLDivElement>) => {
    const st = first + colAt(e.currentTarget, e.clientX);
    e.currentTarget.setPointerCapture(e.pointerId);
    ruler.current = { down: st, x0: e.clientX };
    setSel({ from: 0, to: 0 });
    setCursor(st);
  };
  const rulerMove = (e: RPE<HTMLDivElement>) => {
    const r = ruler.current;
    if (!r) return;
    const st = first + colAt(e.currentTarget, e.clientX);
    let from = Math.min(r.down, st),
      to = Math.max(r.down, st) + 1;
    if (to - from <= 1 && Math.abs(e.clientX - r.x0) < 8) from = to = 0;
    setSel({ from, to });
    if (to > from) setCursorState(from);
  };
  const rulerUp = () => {
    if (!ruler.current) return;
    ruler.current = null;
    setSel((x) => {
      if (x.to > x.from)
        say(
          `Bars ${barText(x.from)} to ${barText(x.to - 1)} selected: Ctrl+C copies them, Delete clears them. Tap the ruler to set where Ctrl+V pastes.`,
        );
      return x;
    });
  };

  // ---------- copy / cut / paste / delete / select all (Windows wording) ----------
  const selectAll = () => {
    setSel({ from: 0, to: len });
    setSelTracks([]);
    say(`All ${bars} bars selected (royal blue). Ctrl+C copies, then tap the ruler and Ctrl+V pastes.`);
  };
  const copy = () => {
    if (!hasSel) {
      say('Select first: Ctrl+A for everything, or drag along the step ruler.');
      return false;
    }
    clipboard = copyRange(song, bi, sel.from, sel.to, selTracks);
    say(
      `Copied bars ${barText(sel.from)} to ${barText(sel.to - 1)}. Tap the ruler where they should go (the end is fine), then Ctrl+V.`,
    );
    return true;
  };
  const cut = () => {
    if (!copy()) return;
    setGhosts(new Set(clipboard!.steps.map((x) => `${x.trackId}:${sel.from + x.step.i}`)));
    store.edit(`Cut bars ${barText(sel.from)} to ${barText(sel.to - 1)}`, (d) =>
      clearStepRange(d as Song, bi, sel.from, sel.to, selTracks),
    );
    setSel({ from: 0, to: 0 });
    setSelTracks([]);
    say(
      'Cut. The ghosts show where they were: tap the ruler where they should go and Ctrl+V. Esc forgets the ghosts.',
    );
  };
  const paste = () => {
    if (!clipboard) return say('Nothing copied yet: select (Ctrl+A or drag the ruler) and Ctrl+C first.');
    let end = 0;
    const clip = clipboard;
    store.edit(`Paste at ${barText(cursor)}`, (d) => {
      end = pasteAt(d as Song, bi, cursor, clip);
    });
    setSel({ from: 0, to: 0 });
    setSelTracks([]);
    setGhosts(new Set());
    setCursorState(end);
    if (end >= first + cols) setPage(Math.floor(end / cols) - (end % cols === 0 ? 1 : 0));
    const b = store.get().blocks[bi]!;
    say(
      `Pasted. The Pattern is ${b.lengthSteps / spBar} bars now; the cursor moved to the end, so Ctrl+V again repeats it.`,
    );
  };
  const clearSel = () => {
    if (!hasSel) return false;
    store.edit(`Clear bars ${barText(sel.from)} to ${barText(sel.to - 1)}`, (d) =>
      clearStepRange(d as Song, bi, sel.from, sel.to, selTracks),
    );
    setSel({ from: 0, to: 0 });
    setSelTracks([]);
    return true;
  };
  const escape = () => {
    setGhosts(new Set());
    setSel({ from: 0, to: 0 });
    setSelTracks([]);
  };
  useScreenActions(
    {
      selectAll,
      copy,
      paste: clipboard ? paste : undefined,
      delete: hasSel ? () => void clearSel() : undefined,
    },
    [song, bi, sel, selTracks, cursor, first, cols],
  );
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)) return;
      if (document.querySelector('.sp-back, .pl-menu')) return;
      const ctrl = e.ctrlKey || e.metaKey,
        k = e.key.toLowerCase();
      if (e.altKey && !ctrl && /^[1-8]$/.test(e.key)) {
        e.preventDefault();
        setView(Number(e.key) - 1);
      } else if (ctrl && k === 'a') {
        e.preventDefault();
        selectAll();
      } else if (ctrl && k === 'c') {
        e.preventDefault();
        copy();
      } else if (ctrl && k === 'x') {
        e.preventDefault();
        cut();
      } else if (ctrl && k === 'v') {
        e.preventDefault();
        paste();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && !ctrl) {
        if (clearSel()) e.preventDefault();
      } else if (e.key === 'Escape') escape();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ---------- Shift+wheel / Ctrl+wheel over the pads zooms them (the wheel alone scrolls) ----------
  useEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (!(e.shiftKey || e.ctrlKey) || !e.deltaY || perform) return;
      e.preventDefault();
      e.stopPropagation();
      setPadZoom(padZoom + (e.deltaY > 0 ? 1 : -1));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  });

  // ---------- playhead: the engine's step lights its column, without re-rendering React ----------
  useEffect(() => {
    let raf = 0,
      last = -2;
    const tick = () => {
      const st = getEngine()?.status();
      let step = -1;
      if (st?.playing && st.mode === 'block' && st.songTick >= 0)
        step = Math.floor(st.songTick / (960 / spb)) % len;
      if (step !== last && rootRef.current) {
        rootRef.current.querySelectorAll('.ph').forEach((x) => x.classList.remove('ph'));
        const col = step - first;
        if (step >= 0 && col >= 0 && col < cols)
          rootRef.current.querySelectorAll(`[data-c="${col}"]`).forEach((x) => x.classList.add('ph'));
        const mk = rootRef.current.querySelector<HTMLElement>('.bg-posbar .play');
        if (mk) {
          mk.style.display = step >= 0 ? '' : 'none';
          mk.style.left = `${(step / Math.max(len, cols)) * 100}%`;
        }
        last = step;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [spb, len, first, cols]);

  // ---------- top row: LENGTH and RES menus ----------
  const setBars = (b: number) => {
    b = lim(1, MAX_PATTERN_BARS, b);
    if (b === bars) return;
    store.edit(`Set ${block.name} to ${b} ${b === 1 ? 'bar' : 'bars'}`, (d) =>
      setPatternBars(d as Song, bi, b),
    );
    setPage((p) => Math.min(p, Math.ceil((b * spBar) / cols) - 1));
    say(`${block.name} is now ${b} ${b === 1 ? 'bar' : 'bars'} long.`);
  };
  const lengthMenu = (el: Element) => {
    const items: MenuItem[] = [{ header: 'GRID LENGTH (1/16 STEPS)' }];
    for (const st of [8, 16, 24, 32])
      items.push({
        label: `${st} STEPS`,
        checked: len === (st * spb) / 4,
        action: () =>
          store.edit(`Set ${block.name} to ${st} steps`, (d) =>
            setPatternSteps(d as Song, bi, (st * spb) / 4),
          ),
      });
    for (const add of [16, 32, 64])
      items.push({
        label: `+${add} STEPS (empty room)`,
        action: () =>
          store.edit(`Add ${add} steps to ${block.name}`, (d) =>
            setPatternSteps(d as Song, bi, len + (add * spb) / 4),
          ),
      });
    items.push({ header: 'BARS' });
    for (const b of [1, 2, 3, 4, 6, 8, 12, 16])
      items.push({
        label: `${b} ${b === 1 ? 'BAR' : 'BARS'}`,
        checked: b === bars,
        action: () => setBars(b),
      });
    openMenu(el, items);
  };
  const resMenu = (el: Element) => {
    const item = (r: number): MenuItem => ({
      label: resolutionName(r),
      checked: r === spb,
      action: () => {
        let moved = 0;
        store.edit(`Set ${block.name} steps to ${resolutionName(r)}`, (d) => {
          moved = setResolution(d as Song, bi, r);
        });
        setPage(0);
        say(
          `${block.name} now has ${resolutionName(r)} pads.${moved > 0 ? ` ${moved} ${moved === 1 ? 'hit' : 'hits'} between the new pads moved to the pad before.` : ''}`,
        );
      },
    });
    openMenu(el, [
      { header: 'STRAIGHT' },
      ...RESOLUTIONS.filter((r) => [1, 2, 4, 8].includes(r)).map(item),
      { header: 'TRIPLETS' },
      ...[3, 6, 12].map(item),
    ]);
  };

  // ---------- track strip actions (shared with PIANO GRID) ----------
  const soundActions = (t: Track) => soundActionsFor(t, say);
  const trackMenu = (t: Track, el: Element) => openTrackMenu(t, el, say, { bi, vel: velPreset });
  const addTrack = () => {
    const n = song.tracks.length + 1;
    let id = '';
    store.edit(`Add Track ${n}`, (d) => {
      id = uniqueId(
        't',
        d.tracks.map((t) => t.id),
      );
      d.tracks.push(
        makeTrack(
          id,
          `Track ${n}`,
          NEW_COLORS[n % NEW_COLORS.length]!,
          { type: 'gm', id: 'gm', program: 1 },
          true,
        ),
      );
      regroup(d as Song); // a new track takes its family's place (Windows), same undo step
    });
    selectTrack(id);
    requestAnimationFrame(() =>
      gridRef.current
        ?.querySelector('.bg-strip.sel')
        ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }),
    );
    openSoundPicker(id);
  };
  const toggleRowSel = (t: Track) => {
    const next = selTracks.includes(t.id) ? selTracks.filter((x) => x !== t.id) : [...selTracks, t.id];
    setSelTracks(next);
    setSel(next.length ? { from: 0, to: len } : { from: 0, to: 0 });
    say(
      next.length
        ? `${next.length} ${next.length === 1 ? 'row' : 'rows'} selected (red). Ctrl+C copies, Ctrl+X cuts, Delete clears; Ctrl+click another colour bar to add it.`
        : 'Row selection cleared.',
    );
  };

  const showMix = view === 0 || view === 4;
  const pillW = Math.max(len, cols);
  const rowSelected = (id: string) => !selTracks.length || selTracks.includes(id);
  const bypassAll = song.console.fxBypassAll === true;
  const mutes = song.tracks.filter((t) => t.mute).length;

  // ---------- render ----------
  return (
    <div
      ref={rootRef}
      className={`bg${touch ? ' touch' : ''}${compact ? ' compact' : ''}`}
      style={{ '--strip': `${stripW}px` } as CSSProperties}
    >
      {/* VIEW row and the fold buttons */}
      <div className="bg-top">
        {(!topFolded || perform) && (
          <div className="bg-views" role="radiogroup" aria-label="View">
            {VIEWS.map((v, i) => (
              <ChromeButton
                key={v}
                className="view"
                on={view === i}
                onClick={() => setView(i)}
                data-hint={`VIEW ${i + 1}: ${v}. (Alt+${i + 1})`}
              >
                {i + 1} {v}
              </ChromeButton>
            ))}
          </div>
        )}
        {/* the fold buttons sit side by side, so folding both keeps them on one row (John 2026-12-12) */}
        {!perform && (
          <FoldButtons
            f={folds}
            top="everything above the pads (the views, SHOWING, PAD ZOOM, LENGTH, RES, PATTERN NAME; Alt+1 to Alt+8 still switch views)"
            bottom="everything below the pads (the track buttons and the panels)"
          />
        )}
      </div>

      {/* KEY · FROM NOTES, PATTERN NAME, + NEW, COPY, then SHOWING / PAD ZOOM / LENGTH / RES on the same line (John 2026-12-12) */}
      {!topFolded && (
        <div className="bg-head">
          <div className="bg-headl">
            <span className="bg-key">KEY: {keyName(song.notebook.key).toUpperCase()} · FROM NOTES</span>
            <label className="bg-name">
              <span>PATTERN NAME</span>
              <input
                className="input"
                value={block.name}
                aria-label="Pattern name"
                data-hint="PATTERN NAME: tap and type a name (Verse, Chorus...), Enter keeps it."
                onChange={(e) =>
                  store.edit(
                    `Rename Pattern to ${e.target.value}`,
                    (d) => void (d.blocks[bi]!.name = e.target.value),
                  )
                }
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              />
            </label>
            <ChromeButton
              data-hint="+ NEW: a new empty Pattern (it plays after this one in the list)."
              onClick={() => {
                let nb = 0;
                store.edit('New Pattern', (d) => {
                  nb = newPattern(d as Song);
                });
                selectPattern(nb);
              }}
            >
              + NEW
            </ChromeButton>
            <ChromeButton
              data-hint="COPY: a copy of this Pattern to change (the original stays)."
              onClick={() => {
                let nb = 0;
                store.edit(`Copy ${block.name}`, (d) => {
                  nb = copyPattern(d as Song, bi);
                });
                selectPattern(nb);
              }}
            >
              COPY
            </ChromeButton>
          </div>
          {!perform && (
            <div className="bg-ctl">
              <span className="bg-stepper" data-hint="Which bars of the Pattern the pads show.">
                <ChromeButton
                  className="small"
                  aria-label="Previous page"
                  disabled={pg <= 0}
                  onClick={() => setPage(pg - 1)}
                >
                  ◀
                </ChromeButton>
                <Lcd
                  label="SHOWING"
                  size={17}
                  value={(() => {
                    const fb = Math.floor(first / spBar) + 1,
                      lb = Math.min(Math.ceil(bars), Math.floor((first + cols - 1) / spBar) + 1);
                    return `${fb === lb ? `BAR ${fb}` : `BARS ${fb}-${lb}`} / ${Math.ceil(bars)}`;
                  })()}
                />
                <ChromeButton
                  className="small"
                  aria-label="Next page"
                  disabled={pg >= pageCount - 1}
                  onClick={() => setPage(pg + 1)}
                >
                  ▶
                </ChromeButton>
              </span>
              <span className="bg-stepper" data-hint="How much of the Pattern the pads show at once.">
                <ChromeButton
                  className="small"
                  aria-label="Show more bars"
                  disabled={overview || big || padZoom >= maxZoom || cols >= Math.min(cap, len)}
                  onClick={() => setPadZoom(padZoom + 1)}
                >
                  −
                </ChromeButton>
                <Lcd
                  label="PAD ZOOM"
                  size={17}
                  value={
                    cols / spBar < 1 ? '½ BAR' : `${cols / spBar} ${cols / spBar === 1 ? 'BAR' : 'BARS'}`
                  }
                />
                <ChromeButton
                  className="small"
                  aria-label="Show fewer bars"
                  disabled={overview || big || padZoom <= 0}
                  onClick={() => setPadZoom(padZoom - 1)}
                >
                  +
                </ChromeButton>
              </span>
              <span className="bg-stepper">
                <ChromeButton
                  className="small"
                  aria-label="Pattern one bar shorter"
                  data-hint="Pattern one bar shorter."
                  disabled={bars <= 1}
                  onClick={() => setBars(Math.ceil(bars) - 1)}
                >
                  −
                </ChromeButton>
                <button
                  className="pl-lcd bg-lcd lcd-btn"
                  onClick={(e) => lengthMenu(e.currentTarget)}
                  data-hint="Pattern length in bars. Tap to pick 1 to 16 bars."
                  aria-label="Pattern length"
                >
                  <span className="pl-lcd-l">LENGTH ▾</span>
                  <span className="pl-lcd-v" style={{ fontSize: 17 }}>
                    {len % spBar === 0
                      ? `${bars} ${bars === 1 ? 'BAR' : 'BARS'}`
                      : `${(len * 16) / spBar} STEPS`}
                  </span>
                </button>
                <ChromeButton
                  className="small"
                  aria-label="Pattern one bar longer"
                  data-hint="Pattern one bar longer (up to 16 bars)."
                  disabled={bars >= MAX_PATTERN_BARS}
                  onClick={() => setBars(Math.floor(bars) + 1)}
                >
                  +
                </ChromeButton>
              </span>
              <button
                className="pl-lcd bg-lcd lcd-btn res"
                onClick={(e) => resMenu(e.currentTarget)}
                data-hint="RES: how long each pad is (1/4 to 1/32, and triplets)."
                aria-label="Step size"
              >
                <span className="pl-lcd-l">RES ▾</span>
                <span className="pl-lcd-v" style={{ fontSize: 17 }}>
                  {resolutionName(spb)}
                </span>
              </button>
            </div>
          )}
        </div>
      )}

      {perform ? (
        <PerformPads tracks={playable} velocity={velPreset} width={width} onHit={audition} />
      ) : (
        <>
          {/* the position bar: which part of the Pattern the pads show; green = playhead, amber = cursor */}
          <div className="bg-posrow">
            <div
              className="bg-posbar"
              style={{ width: padsW, marginLeft: stripW + 14 }}
              data-hint="Slide left and right through the Pattern."
              onPointerDown={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                const go = (x: number) =>
                  setPage(lim(0, pageCount - 1, Math.floor((((x - r.left) / r.width) * pillW) / cols)));
                go(e.clientX);
                e.currentTarget.setPointerCapture(e.pointerId);
                e.currentTarget.onpointermove = (m) => go(m.clientX);
                e.currentTarget.onpointerup = (u) => {
                  (u.currentTarget as HTMLElement).onpointermove = null;
                };
              }}
            >
              <span
                className="pill"
                style={{
                  left: `${(first / pillW) * 100}%`,
                  width: `${(Math.min(cols, len - first) / pillW) * 100}%`,
                }}
              />
              <span className="cur" style={{ left: `${(Math.min(cursor, pillW) / pillW) * 100}%` }} />
              <span className="play" style={{ display: 'none' }} />
            </div>
          </div>

          <div
            ref={gridRef}
            className="bg-grid"
            style={{ maxHeight: gridH }}
            data-hint="Tap a pad to turn the step on (it uses the velocity preset). Hold SHIFT and drag along the row to draw a run; right-drag erases along the row."
          >
            {/* step ruler: tap = cursor, drag = select */}
            <div className="bg-rulerrow" style={{ height: RULER }}>
              <div className="bg-corner" style={{ width: stripW + 14 }} />
              <div
                className="bg-ruler"
                style={{ width: padsW }}
                onPointerDown={rulerDown}
                onPointerMove={rulerMove}
                onPointerUp={rulerUp}
                data-hint="Step ruler: tap to set where Ctrl+V pastes; drag to select bars."
                aria-label="Step ruler"
              >
                {hasSel && sel.to > first && sel.from < first + cols && (
                  <span
                    className={`sel${selTracks.length ? ' rows' : ''}`}
                    style={{
                      left: padX(Math.max(0, sel.from - first)),
                      width:
                        padX(Math.min(cols, sel.to - first)) - padX(Math.max(0, sel.from - first)) - PAD_GAP,
                    }}
                  />
                )}
                {Array.from({ length: cols }, (_, c) => {
                  const st = first + c;
                  const label = narrow
                    ? st % spb === 0
                      ? `${Math.floor(st / spBar) + 1}.${(Math.floor(st / spb) % 4) + 1}`
                      : ''
                    : cols <= 16 || st % 2 === 0
                      ? String(st + 1)
                      : '';
                  return (
                    <span
                      key={c}
                      data-c={c}
                      className={`n${Math.floor(st / spb) % 2 ? ' odd' : ''}${narrow && label ? ' lbl' : ''}${narrow && st % spBar === 0 ? ' bar' : ''}`}
                      style={{ left: padX(c), width: padX(c + 1) - padX(c) - PAD_GAP }}
                    >
                      {label}
                    </span>
                  );
                })}
                {cursor >= first && cursor <= first + cols && (
                  <i className="cursor" style={{ left: padX(cursor - first) - PAD_GAP / 2 }} />
                )}
              </div>
            </div>

            {rows.map((r) => {
              if (r.kind === 'kit')
                return (
                  <div
                    key={`kit-${r.kitId}`}
                    className="bg-row"
                    style={{ height: rowH, marginBottom: ROW_GAP }}
                  >
                    <button
                      className="bg-kit"
                      style={{ width: stripW, height: Math.min(rowH, 46) }}
                      data-hint="Drum kit: tap to fold or show its pieces."
                      onClick={() =>
                        store.edit(`${r.folded ? 'Unfold' : 'Fold'} ${r.name}`, (d) => {
                          const k = d.kits.find((x) => x.id === r.kitId);
                          if (k) k.folded = !k.folded;
                        })
                      }
                    >
                      {r.folded ? '▸' : '▾'}&nbsp; {r.name.toUpperCase()}
                    </button>
                  </div>
                );
              const t = r.t;
              const part = block.parts.find((p) => p.trackId === t.id);
              const silenced = anySolo ? !t.solo : t.mute;
              const lane = t.pitched && !t.kitId && !!part?.notes.length;
              return (
                <div
                  key={t.id}
                  className={`bg-row${silenced ? ' silenced' : ''}`}
                  style={{ height: rowH, marginBottom: ROW_GAP }}
                >
                  <Strip
                    t={t}
                    song={song}
                    w={stripW}
                    h={rowH}
                    inKit={r.inKit}
                    compact={compact}
                    touch={touch}
                    selected={t.id === track.id}
                    rowSel={selTracks.includes(t.id)}
                    label={instrumentLabel(t.instrument, manifest)}
                    bypass={bypass}
                    onSelect={() => selectTrack(t.id)}
                    onRowSel={() => toggleRowSel(t)}
                    onSound={() => openSoundPicker(t.id, soundActions(t))}
                    onMenu={(el) => trackMenu(t, el)}
                    say={say}
                  />
                  <span className="bg-sp" />
                  {lane ? (
                    <NoteLane
                      block={block}
                      t={t}
                      first={first}
                      cols={cols}
                      spb={spb}
                      pitch={pitch}
                      w={padsW}
                      h={rowH}
                      onSelect={() => selectTrack(t.id)}
                      onOpen={() => {
                        selectTrack(t.id);
                        setPianoTrack(t.id);
                        onGo?.('piano');
                      }}
                    />
                  ) : (
                    <div
                      className="bg-pads"
                      style={{ width: padsW, height: rowH }}
                      onPointerDown={padsDown(t)}
                      onPointerMove={padsMove}
                      onPointerUp={padsUp}
                      onPointerCancel={padsUp}
                      onContextMenu={(e) => e.preventDefault()}
                    >
                      {Array.from({ length: cols }, (_, c) => {
                        const i = first + c;
                        const st = part?.steps.find((x) => x.i === i);
                        const color = padColors === 'random' ? randomColor(t.id, i) : t.color;
                        const shown =
                          st && padColors === 'velocity'
                            ? `color-mix(in srgb, ${color} ${Math.round(20 + (st.vel / 127) * 80)}%, #000)`
                            : color;
                        const marked = hasSel && i >= sel.from && i < sel.to && rowSelected(t.id);
                        const x0 = padX(c);
                        return (
                          <div
                            key={c}
                            role="button"
                            aria-pressed={!!st}
                            aria-label={`${t.name} step ${i + 1}`}
                            data-c={c}
                            className={`pl-pad${Math.floor(i / spb) % 2 ? ' alt' : ''}${st ? ' lit' : ''}${t.id === track.id && i === selStep ? ' sel' : ''}${marked ? (selTracks.length ? ' mark rows' : ' mark') : ''}${ghosts.has(`${t.id}:${i}`) ? ' ghost' : ''}`}
                            style={
                              {
                                left: x0,
                                width: Math.max(1, padX(c + 1) - x0 - PAD_GAP),
                                top: (rowH - sq) / 2,
                                height: sq,
                                '--c': shown,
                              } as CSSProperties
                            }
                            onClick={() => padClicked(t, i)}
                          >
                            {st && (st.ratchet > 1 || st.chance < 100) && sq >= 30 && (
                              <span className="rt">
                                {st.ratchet > 1 ? `×${st.ratchet}` : ''}
                                {st.chance < 100 ? ` ${st.chance}%` : ''}
                              </span>
                            )}
                          </div>
                        );
                      })}
                      {/* bar lines: half bar thin, bar, 4 bars green */}
                      {Array.from({ length: cols - 1 }, (_, k) => {
                        const c = k + 1,
                          st = first + c;
                        const cls =
                          st % (spBar * 4) === 0
                            ? 'b4'
                            : st % (spBar * 2) === 0
                              ? 'b2'
                              : st % spBar === 0
                                ? 'b1'
                                : st % (spBar / 2) === 0 && cols > 8
                                  ? 'bh'
                                  : '';
                        return cls ? (
                          <i key={`l${c}`} className={`bl ${cls}`} style={{ left: padX(c) - PAD_GAP / 2 }} />
                        ) : null;
                      })}
                      {cursor > first && cursor < first + cols && (
                        <i className="bl cur" style={{ left: padX(cursor - first) - PAD_GAP / 2 }} />
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* tools row; HIDE BOTTOM folds it with the panels and the footer (John 2026-12-12) */}
      {!folded && (
        <div className="bg-tools">
          <span className="bg-scroll">
            <ChromeButton
              aria-label="Scroll tracks up"
              onClick={() => gridRef.current?.scrollBy({ top: -(rowH + ROW_GAP) * 4, behavior: 'smooth' })}
            >
              ▲
            </ChromeButton>
            <ChromeButton
              aria-label="Scroll tracks down"
              onClick={() => gridRef.current?.scrollBy({ top: (rowH + ROW_GAP) * 4, behavior: 'smooth' })}
            >
              ▼
            </ChromeButton>
          </span>
          <ChromeButton onClick={addTrack} data-hint="+ ADD TRACK: a new track; pick its sound.">
            + ADD TRACK
          </ChromeButton>
          <span className="bt-anchor">
            <ChromeButton
              data-beat-tools
              on={tools}
              onClick={() => setTools(!tools)}
              data-hint="BEAT TOOLS: Euclid rhythms for this track, and FILL / VARIATION Patterns."
            >
              BEAT TOOLS
            </ChromeButton>
            {tools && (
              <BeatTools
                song={song}
                bi={bi}
                trackId={track.id}
                velocity={velPreset}
                touch={touch}
                onClose={() => setTools(false)}
                selectPattern={selectPattern}
                say={say}
              />
            )}
          </span>
          {!touch && showMix && (
            <span className="bg-colors" role="radiogroup" aria-label="Pad colors">
              <span className="plate">PAD COLORS</span>
              {(['track', 'random', 'velocity'] as const).map((c) => (
                <ChromeButton
                  key={c}
                  className="small"
                  on={padColors === c}
                  onClick={() => setPadColors(c)}
                  data-hint={
                    c === 'velocity'
                      ? 'PAD COLORS VELOCITY: brighter pads play harder.'
                      : `PAD COLORS ${c.toUpperCase()}.`
                  }
                >
                  {c.toUpperCase()}
                </ChromeButton>
              ))}
            </span>
          )}
          {showMix && (
            <span className="bg-mix">
              <ChromeButton
                className={mutes ? 'amber' : ''}
                on={mutes > 0}
                onClick={() =>
                  store.edit('Clear all mutes', (d) => d.tracks.forEach((t) => (t.mute = false)))
                }
                data-hint={withKey('CLEAR ALL MUTES: unmute every track.', 'clearMutes')}
              >
                CLEAR ALL MUTES
              </ChromeButton>
              <ChromeButton
                onClick={() => store.edit('Clear solos', (d) => d.tracks.forEach((t) => (t.solo = false)))}
                data-hint="CLEAR SOLOS: un-solo every track."
              >
                CLEAR SOLOS
              </ChromeButton>
              <ChromeButton
                className={bypassAll ? 'pink' : ''}
                on={bypassAll}
                onClick={() =>
                  store.edit(
                    bypassAll ? 'Turn effects back on' : 'Disable all FX',
                    (d) => void (d.console.fxBypassAll = !bypassAll),
                  )
                }
                data-hint={withKey(
                  'DISABLE ALL FX: turns every effect off to compare. Sends stay as they are.',
                  'fxOff',
                )}
              >
                DISABLE ALL FX
              </ChromeButton>
            </span>
          )}
        </div>
      )}

      {!perform && (
        <BuildPanels
          song={song}
          block={block}
          bi={bi}
          track={track}
          step={selStep}
          view={view}
          folded={folded}
          folds={panelFolds}
          setFolds={setPanelFolds}
          velPreset={velPreset}
          setVelPreset={setVelPresetPref}
          velScopeAll={velScopeAll}
          setVelScopeAll={setVelScopeAll}
          say={say}
        />
      )}
    </div>
  );
}

/** A track strip (Windows: colour bar, name + sound + badges, then volume, E, M, S, ⋯ from the right). */
function Strip(p: {
  t: Track;
  song: Song;
  w: number;
  h: number;
  inKit: boolean;
  compact: boolean;
  touch: boolean;
  selected: boolean;
  rowSel: boolean;
  label: string;
  bypass: boolean;
  onSelect: () => void;
  onRowSel: () => void;
  onSound: () => void;
  onMenu: (el: Element) => void;
  say: (m: string) => void;
}) {
  const { t } = p;
  const long = useRef<number>(0);
  const start = useRef<{ x: number; y: number } | null>(null);
  const down = (e: RPE<HTMLDivElement>) => {
    if ((e.target as Element).closest('.bg-sbtn')) return;
    const r = e.currentTarget.getBoundingClientRect();
    if ((e.ctrlKey || e.metaKey) && (e.clientX - r.left) / zoomOf() < 24 + (p.inKit ? 12 : 0)) {
      p.onRowSel();
      return;
    }
    if (e.button === 2) return;
    p.onSelect();
    start.current = { x: e.clientX, y: e.clientY };
    window.clearTimeout(long.current);
    long.current = window.setTimeout(() => {
      start.current = null;
      p.onSound();
    }, 550);
  };
  const cancel = () => {
    window.clearTimeout(long.current);
    start.current = null;
  };
  const move = (e: RPE<HTMLDivElement>) => {
    if (start.current && Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > 10) cancel();
  };
  const frozen = !!t.freeze && frozenBlockFiles(t).size > 0;
  const arp = t.pitched && arpOf(t).on;
  const badges: [string, string][] = [];
  // no KIT badge: the kit's header already says it, and the badge cut "Closed Hat" to "Close…" (readability)
  if (t.quickEq.lowCutOn && !p.bypass) badges.push(['LC', 'lc']);
  if (t.quickEq.highCutOn && !p.bypass) badges.push(['HC', 'hc']);
  if (t.groove.swingOn || t.groove.humanOn) badges.push(['FEEL', 'feel']);
  if (arp) badges.push(['ARP', 'feel']);
  if (frozen) badges.push(['FROZEN', 'frozen']);
  if (t.originalInstrument) badges.push(['VST3', 'vst']);
  const btn = Math.min(p.w < 230 ? 24 : 28, p.h - 4); // E M S ⋮: small, like the other one-letter buttons
  return (
    <div
      className={`bg-strip${p.selected ? ' sel' : ''}${p.rowSel ? ' rowsel' : ''}${p.inKit ? ' inkit' : ''}`}
      style={
        {
          width: p.w,
          height: p.h,
          '--c': t.color,
          '--btn': `${btn}px`,
          '--btnw': `${Math.max(20, btn - 6)}px`,
        } as CSSProperties
      }
      onPointerDown={down}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerMove={move}
      onContextMenu={(e) => {
        e.preventDefault();
        cancel();
        p.onSound();
      }}
      onDoubleClick={(e) => {
        if ((e.target as Element).closest('.bg-sbtn')) return;
        cancel();
        openEditSound(t.id); // Windows: double-click a track = EDIT SOUND
      }}
      data-hint="Right-click (or long-press) a track name to choose its sound; double-click to EDIT SOUND. Ctrl+click the colour bar selects the whole row."
    >
      <i className="cbar" />
      <div className="txt">
        <div className="nm">
          <b>{t.name}</b>
          {badges.map(([b, c]) => (
            <span key={b} className={`badge ${c}`}>
              {b}
            </span>
          ))}
        </div>
        {!p.compact && (
          <div className="in">
            <TrackGlyph t={t} size={17} />
            {p.label}
          </div>
        )}
      </div>
      <div className="bg-sbtns">
        {/* a narrow strip keeps the name readable: volume is in the MIXER and EDIT SOUND */}
        {p.w >= 270 && <VolKnob t={t} size={Math.min(34, p.h - 2)} say={p.say} />}
        <TrackButtons t={t} bypass={p.bypass} say={p.say} onMenu={p.onMenu} />
      </div>
    </div>
  );
}

/** A tonal track with notes in this Pattern shows its notes, not pads (Windows `notelane::shows`). */
function NoteLane(p: {
  block: Block;
  t: Track;
  first: number;
  cols: number;
  spb: number;
  pitch: number;
  w: number;
  h: number;
  onSelect: () => void;
  onOpen: () => void;
}) {
  const notes = p.block.parts.find((x) => x.trackId === p.t.id)?.notes ?? [];
  let lo = Math.min(...notes.map((n) => n.pitch)),
    hi = Math.max(...notes.map((n) => n.pitch));
  if (hi - lo < 12) {
    const mid = (hi + lo) / 2;
    lo = Math.floor(mid - 6);
    hi = lo + 12;
  }
  const span = hi - lo + 1,
    nh = Math.max(5, (p.h - 8) / span);
  const lastTap = useRef(0);
  return (
    <div
      className="bg-lane"
      style={{ width: p.w, height: p.h, '--c': p.t.color } as CSSProperties}
      role="button"
      aria-label={`${p.t.name}: ${notes.length} notes. Double-tap to edit them in PIANO GRID.`}
      data-hint="Notes: this track plays notes here. Double-tap (or double-click) to edit them in PIANO GRID."
      onPointerDown={() => {
        const now = performance.now();
        if (now - lastTap.current < 350) p.onOpen();
        else p.onSelect();
        lastTap.current = now;
      }}
    >
      {notes.map((n, k) => {
        const x = (n.start * p.spb - p.first) * p.pitch,
          w = Math.max(3, n.length * p.spb * p.pitch - 2);
        if (x + w < 0 || x > p.cols * p.pitch) return null;
        return (
          <i
            key={k}
            style={{
              left: x,
              width: w,
              top: 4 + (hi - n.pitch) * ((p.h - 8 - nh) / Math.max(1, span - 1)),
              height: nh,
            }}
          />
        );
      })}
    </div>
  );
}

/** PERFORM: 4×4 finger pads, pad 1 bottom-left like hardware; they play the tracks in order. */
function PerformPads({
  tracks,
  velocity,
  width,
  onHit,
}: {
  tracks: Track[];
  velocity: number;
  width: number;
  onHit: (t: Track, v: number) => void;
}) {
  const size = Math.min(110, Math.floor((width - 30) / 4));
  return (
    <div
      className="perform-pads"
      style={{ '--fp': `${size}px` } as CSSProperties}
      data-hint="Finger pads: tap to play each track's sound."
    >
      {Array.from({ length: 16 }, (_, k) => {
        const i = (3 - Math.floor(k / 4)) * 4 + (k % 4); // top row = pads 13–16
        const t = tracks[i];
        return (
          <button
            key={k}
            className={`fpad${t ? '' : ' empty'}`}
            disabled={!t}
            style={{ '--c': t?.color ?? '#26282D' } as CSSProperties}
            aria-label={t ? `Pad ${i + 1}: play ${t.name}` : `Pad ${i + 1}`}
            onPointerDown={(e) => {
              if (!t) return;
              e.currentTarget.classList.add('down');
              onHit(t, velocity);
            }}
            onPointerUp={(e) => e.currentTarget.classList.remove('down')}
            onPointerLeave={(e) => e.currentTarget.classList.remove('down')}
          >
            <span>
              {i + 1}
              {t ? ` · ${t.name}` : ''}
            </span>
          </button>
        );
      })}
    </div>
  );
}
