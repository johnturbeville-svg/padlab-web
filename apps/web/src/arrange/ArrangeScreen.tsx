import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ChromeButton, withKey } from '@padlab/ui-kit';
import {
  automationNow,
  barBeats,
  blockBars,
  compRange,
  copyBlock,
  deleteTake,
  ensureRow,
  isFree,
  makeUnique,
  splitByTrack,
  makeTrack,
  moveSection,
  placeBlock,
  revoiceBlock,
  ROW_COLOURS,
  rowName,
  secondsPerBar,
  sliceClip,
  songLength,
  timelineBars,
  trimClipStart,
  uniqueId,
  PPQ,
  type ArrangeClip,
  type ArrangeLane,
  type Block,
  type Song,
  type Take,
} from '@padlab/model';
import type { Manifest } from '@padlab/soundlib';
import { projectFiles, store, useSong } from '../state';
import { ensureEngine, getEngine, songCursor } from '../transport';
import { library } from '../sounds';
import { choiceKey, instrumentFromChoice, instrumentLabel } from '../instruments';
import { setPianoTrack, shiftLatch, usePianoTrack, useScreenActions } from '../actions';
import { openMenu, type MenuItem } from '../menu';
import { usePref } from '../prefs';
import { FoldButtons, useFolds } from '../folds';
import { openInput, updateMonitor } from './recorder';
import { PianoGrid } from '../piano/PianoGrid';

// SONG (Windows ArrangeScreen, Nov 21 + Dec 4 notes): Pattern rows (ROW n, spare rows up to 8), audio rows with
// takes, Markers, automation. Positions are bars (fractional with BEAT / OFF snap).

type Tool = 'draw' | 'select' | 'erase' | 'slice';
type Snap = 'bar' | 'beat' | 'off';
const MINUS = '−';
const ZOOM_BARS = [8, 16, 24, 32, 48, 64, 128, 256];
const MARKERS = ['INTRO', 'VERSE', 'PRE-CHORUS', 'CHORUS', 'BRIDGE', 'BREAK', 'DROP', 'OUTRO'];
const AUDIO_FILE = /\.(wav|mp3|flac|aiff?|ogg|opus|m4a)$/i;
const MARKER_COLORS = ['#7CE0FF', '#3AA0FF', '#8B6CFF', '#FF5FA2', '#FFB020', '#22D3A6'];
const BLOCK_COLORS = [
  '#FF6A3D',
  '#8B6CFF',
  '#22D3A6',
  '#3AA0FF',
  '#FFB020',
  '#FF5FA2',
  '#7CE0FF',
  '#B07CFF',
  '#5B8CFF',
  '#FFE45C',
];
const AUTO_WHAT: Record<string, string> = {
  fader: 'VOLUME',
  pan: 'PAN',
  sendA: 'SEND A',
  sendB: 'SEND B',
  lowCut: 'LOW CUT',
  highCut: 'HIGH CUT',
};
const TOOL_HINTS: Record<Tool, string> = {
  draw: withKey(
    'DRAW: tap an empty spot to place the picked Pattern. Drag clips to move, their edge to lengthen. Right-drag erases along a row.',
    'draw',
  ),
  select: withKey(
    'SELECT: tap a clip to select it, drag to move (Ctrl+drag or SHIFT copies). Delete removes it; Ctrl+G makes it unique.',
    'select',
  ),
  erase: withKey('ERASE: tap clips (or automation points) to remove them.', 'erase'),
  slice: withKey('SLICE: tap a clip to cut it in two at the snap line.', 'slice'),
};

/** Kept while you visit other screens, as the Windows screen keeps them. */
const session = { tool: 'draw' as Tool, snap: 'bar' as Snap, zoom: 2, scroll: 0 };

/** Peaks of an audio file for waveform drawing (once per file's bytes: another song may reuse the name). */
const peakCache = new WeakMap<Uint8Array, { peaks: Float32Array; secs: number }>();
const peaksFor = (path: string) => {
  const b = projectFiles.get(path);
  return b ? peakCache.get(b) : undefined;
};
async function peaksOf(path: string): Promise<{ peaks: Float32Array; secs: number } | null> {
  const bytes = projectFiles.get(path);
  if (!bytes) return null;
  if (peakCache.has(bytes)) return peakCache.get(bytes)!;
  const ctx = new OfflineAudioContext(1, 1, 48000);
  const buf = await ctx.decodeAudioData(bytes.slice().buffer);
  const n = 1200,
    data = buf.getChannelData(0),
    per = Math.max(1, Math.floor(data.length / n)),
    peaks = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let m = 0;
    for (let j = i * per; j < Math.min(data.length, (i + 1) * per); j++) m = Math.max(m, Math.abs(data[j]!));
    peaks[i] = m;
  }
  const out = { peaks, secs: buf.duration };
  peakCache.set(bytes, out);
  return out;
}

type Row =
  | { kind: 'block'; i: number; lane?: ArrangeLane; h: number }
  | { kind: 'audio'; lane: ArrangeLane; h: number }
  | { kind: 'take'; lane: ArrangeLane; take: Take; h: number }
  | { kind: 'auto'; ai: number; h: number };

type Drag =
  | { kind: 'move'; i: number; down: number; start: number; lane: string; audio: boolean }
  | { kind: 'resize'; i: number; start: number }
  | { kind: 'trim'; i: number }
  | { kind: 'loop'; from: number; down: number }
  | { kind: 'marker'; i: number; down: number; start: number; copy: boolean }
  | { kind: 'comp'; lane: string; take: string; from: number }
  | { kind: 'point'; ai: number; idx: number }
  | { kind: 'map' };

type Renaming =
  { kind: 'row'; i: number } | { kind: 'audio'; id: string } | { kind: 'marker'; i: number } | null;

const clipName = (s: Song, c: ArrangeClip) => {
  if (c.takeId)
    return (
      s.arrange.lanes.find((l) => l.id === c.laneId)?.takes?.find((t) => t.id === c.takeId)?.name ?? 'Take'
    );
  if (c.audio) return c.audio.replace(/^audio\//, '').replace(/\.[^.]+$/, '');
  return s.blocks.find((b) => b.id === c.blockId)?.name ?? '(deleted Pattern)';
};
const barLabel = (b: number) =>
  Math.abs(b - Math.round(b)) < 1e-6 ? String(Math.round(b) + 1) : (b + 1).toFixed(2);

/** Re-voice choices (Windows soundChoices): the sound now, its GM family, a few other colours; kits: the other kits. */
function revoiceChoices(key: string): string[] {
  const [kind, v] = key.split(':');
  if (kind === 'kit') return [key, ...[1, 2, 3, 4].filter((k) => `kit:${k}` !== key).map((k) => `kit:${k}`)];
  const p = kind === 'gm' ? Number(v) : 0;
  const fam = kind === 'gm' ? Math.floor((p - 1) / 8) : 4; // non-GM sounds: try the Bass family
  const out = [key];
  for (let q = fam * 8 + 1; q <= fam * 8 + 8; q++) if (q !== p) out.push(`gm:${q}`);
  if (kind === 'gm')
    for (const q of [1, 5, 49, 89, 34]) if (Math.floor((q - 1) / 8) !== fam) out.push(`gm:${q}`);
  return out;
}

export function ArrangeScreen({
  blockIndex,
  setBlockIndex,
  touch,
  onGo,
}: {
  blockIndex: number;
  setBlockIndex: (i: number) => void;
  touch: boolean;
  onGo: (id: 'build') => void;
}) {
  const song = useSong((s) => s);
  const block = song.blocks[Math.min(blockIndex, song.blocks.length - 1)]!;
  const [tool, setToolState] = useState<Tool>(session.tool);
  const [snap, setSnapState] = useState<Snap>(session.snap);
  const [zoom, setZoomState] = useState(session.zoom);
  const [folded, setFolded] = usePref('songPatternsFolded', false);
  const sf = useFolds('song'); // HIDE TOP / HIDE BOTTOM, as on BEAT GRID and PIANO GRID
  const [sel, setSel] = useState(-1);
  const [status, setStatus] = useState('');
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [revoice, setRevoice] = useState<{ tracks: string[]; choices: string[][]; pick: number[] } | null>(
    null,
  );
  const [renaming, setRenaming] = useState<Renaming>(null);
  const [panel, setPanel] = useState(false);
  const pianoTrack = usePianoTrack();
  const renameRef = useRef<Renaming>(null);
  renameRef.current = renaming;
  const [preview, setPreview] = useState<{
    loop?: [number, number];
    marker?: number;
    comp?: [number, number];
  }>({});
  const [cursor, setCursor] = useState(songCursor.tick);
  const [, setPeaksTick] = useState(0);
  const [scroll, setScroll] = useState(session.scroll);
  const [timeW, setTimeW] = useState(900);
  const [boxH, setBoxH] = useState<number>();
  const tlRef = useRef<HTMLDivElement>(null),
    playRef = useRef<HTMLDivElement>(null),
    fileRef = useRef<HTMLInputElement>(null),
    fileTarget = useRef<{ lane?: string; bar?: number }>({}),
    drag = useRef<Drag | null>(null),
    pendingMenu = useRef<(() => void) | null>(null),
    rdrag = useRef<{ lane: string; x0: number; moved: boolean } | null>(null),
    noMenu = useRef(false);
  useEffect(() => {
    void library.loadManifest().then(setManifest);
  }, []);

  const setTool = (t: Tool) => {
    session.tool = t;
    setToolState(t);
    setStatus(`Tool: ${t.toUpperCase()}`);
  };
  const setSnap = (s: Snap) => {
    session.snap = s;
    setSnapState(s);
  };
  const setZoom = (z: number) => {
    const nz = Math.max(0, Math.min(ZOOM_BARS.length - 1, z));
    session.zoom = nz;
    setZoomState(nz);
  };

  // ---------- geometry ----------
  const NAME_W = 132; // one size for touch too: the timeline gets the room (John 2026-12-12)
  const bb = barBeats(song);
  const visBars = ZOOM_BARS[zoom]!;
  const total = Math.max(visBars, timelineBars(song));
  const barW = timeW / visBars;
  const W = total * barW;
  const blockH = 44,
    audioH = 64,
    takeH = 36,
    autoH = 46;
  const unit = snap === 'bar' ? 1 : snap === 'beat' ? 1 / bb : 0;
  const snapR = (b: number) => (unit ? Math.round(b / unit) * unit : b);
  const snapD = (b: number) => (unit ? Math.floor(b / unit + 1e-9) * unit : b);
  const loop = song.transport.loop;

  useLayoutEffect(() => {
    const el = tlRef.current;
    if (!el) return;
    const fit = () => {
      const z = Number(document.body.style.zoom || 1),
        foot = document.querySelector('.foot')?.getBoundingClientRect().height ?? 120,
        own = document.querySelector('.arr-foot')?.getBoundingClientRect().height ?? 0,
        pg = document.querySelector('.arr-panel')?.getBoundingClientRect().height ?? 0; // PIANO GRID panel under it
      setBoxH(
        Math.max(
          pg ? 150 : 260,
          (window.innerHeight - el.getBoundingClientRect().top - scrollY - foot - own - pg - 24) / z,
        ),
      );
      setTimeW(Math.max(200, el.clientWidth - NAME_W));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    const f = document.querySelector('.foot');
    if (f) ro.observe(f);
    window.addEventListener('resize', fit);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, [touch, folded, NAME_W, panel, sf.top, sf.bottom]);
  // Keep the same first bar on screen across zoom changes and visits.
  const firstBar = useRef(session.scroll);
  useLayoutEffect(() => {
    const el = tlRef.current;
    if (el) el.scrollLeft = firstBar.current * barW;
  }, [barW]);
  const onScroll = () => {
    const el = tlRef.current;
    if (!el) return;
    firstBar.current = el.scrollLeft / barW;
    session.scroll = firstBar.current;
    setScroll(el.scrollLeft);
  };

  // Waveforms: peaks for every audio file in use.
  useEffect(() => {
    const files = new Set<string>();
    for (const c of song.arrange.clips) if (c.audio) files.add(c.audio);
    for (const l of song.arrange.lanes) for (const t of l.takes ?? []) files.add(t.audio);
    for (const f of files)
      if (!peaksFor(f))
        void peaksOf(f)
          .then(() => setPeaksTick((n) => n + 1))
          .catch(() => {});
  }, [song.arrange.clips, song.arrange.lanes]);

  // Playhead from the audio clock; follows page by page (Windows setPlayhead).
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const st = getEngine()?.status(),
        pl = playRef.current,
        el = tlRef.current;
      if (pl) {
        if (st?.playing && st.mode === 'song') {
          const bar = st.songTick / (bb * PPQ);
          pl.style.display = 'block';
          pl.style.left = `${NAME_W + bar * barW}px`;
          if (el && !drag.current && (bar >= firstBar.current + visBars || bar < firstBar.current - 0.01))
            el.scrollLeft = Math.floor(bar / 4) * 4 * barW;
        } else pl.style.display = 'none';
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [barW, bb, NAME_W, visBars]);

  // ---------- rows ----------
  const blockLanes = song.arrange.lanes.filter((l) => l.type === 'block');
  const rows: Row[] = [];
  for (let i = 0; i < Math.max(8, blockLanes.length); i++)
    rows.push({ kind: 'block', i, lane: blockLanes[i], h: blockH });
  for (const lane of song.arrange.lanes)
    if (lane.type === 'audio') {
      rows.push({ kind: 'audio', lane, h: audioH });
      if (lane.takesOpen)
        for (const take of [...(lane.takes ?? [])].reverse())
          rows.push({ kind: 'take', lane, take, h: takeH });
    }
  song.arrange.automation.forEach((_, ai) => rows.push({ kind: 'auto', ai, h: autoH }));

  const at = (e: { clientX: number }, el: Element) => {
    const r = el.getBoundingClientRect();
    return { bar: Math.max(0, ((e.clientX - r.left) / r.width) * total), px: (r.width / W) * barW };
  };
  const laneIdOf = (row: Row) =>
    row.kind === 'block' ? row.lane?.id : row.kind === 'auto' ? undefined : row.lane.id;
  const selectBlockOf = (c: ArrangeClip) => {
    const i = song.blocks.findIndex((b) => b.id === c.blockId);
    if (i >= 0) setBlockIndex(i);
  };
  const editBlock = (blockId?: string) => {
    const i = song.blocks.findIndex((b) => b.id === blockId);
    if (i >= 0) setBlockIndex(i);
    onGo('build');
  };
  const copyHeld = (e: { ctrlKey: boolean; altKey: boolean; metaKey: boolean }) =>
    e.ctrlKey || e.altKey || e.metaKey || shiftLatch.on;

  // ---------- timeline rows: clips, takes, automation ----------
  const onRowDown = (e: React.PointerEvent<HTMLElement>, row: Row) => {
    if (e.button === 2) {
      // Right-click = the menu (onContextMenu); right-click + drag erases clips along this row (FL).
      const lid = laneIdOf(row);
      if (lid && (row.kind === 'block' || row.kind === 'audio')) {
        e.currentTarget.setPointerCapture(e.pointerId);
        rdrag.current = { lane: lid, x0: e.clientX, moved: false };
      }
      return;
    }
    const el = e.currentTarget,
      { bar, px } = at(e, el);
    if (row.kind === 'auto') return autoDown(e, row.ai);
    if (row.kind === 'take') {
      el.setPointerCapture(e.pointerId);
      drag.current = { kind: 'comp', lane: row.lane.id, take: row.take.id, from: bar };
      setPreview({ comp: [bar, bar] });
      return;
    }
    const laneId = laneIdOf(row);
    const ci = laneId
      ? song.arrange.clips.findIndex(
          (c) => c.laneId === laneId && bar >= c.startBar && bar < c.startBar + c.lengthBars,
        )
      : -1;
    if (ci >= 0) {
      const c = song.arrange.clips[ci]!;
      setSel(ci);
      if (c.blockId) selectBlockOf(c);
      if (tool === 'erase') {
        store.edit(`Remove ${clipName(song, c)}`, (d) => {
          d.arrange.clips.splice(ci, 1);
        });
        setSel(-1);
        return;
      }
      if (tool === 'slice') {
        let ok = false;
        store.edit(`Slice ${clipName(song, c)}`, (d) => {
          ok = sliceClip(d as Song, ci, snapR(bar));
        });
        if (!ok) setStatus('Slice inside the clip, away from its ends.');
        return;
      }
      if (c.takeId) {
        setStatus(
          `This part comes from ${clipName(song, c)}. Open TAKES on the row's name and swipe across another take to change it.`,
        );
        return;
      }
      el.setPointerCapture(e.pointerId);
      const end = c.startBar + c.lengthBars;
      if ((end - bar) * px < 10) {
        store.begin(`Resize ${clipName(song, c)}`);
        drag.current = { kind: 'resize', i: ci, start: c.startBar };
      } else if (c.audio && (bar - c.startBar) * px < 10) {
        store.begin(`Trim ${clipName(song, c)}`);
        drag.current = { kind: 'trim', i: ci };
      } else {
        let i = ci;
        if (copyHeld(e)) {
          store.begin(`Copy ${clipName(song, c)}`);
          store.edit(`Copy ${clipName(song, c)}`, (d) => {
            d.arrange.clips.push({ ...d.arrange.clips[ci]! });
          });
          i = song.arrange.clips.length;
          setSel(i);
        } else store.begin(`Move ${clipName(song, c)}`);
        drag.current = { kind: 'move', i, down: bar, start: c.startBar, lane: c.laneId, audio: !!c.audio };
      }
      return;
    }
    setSel(-1);
    if (tool !== 'draw') return;
    const start = snapD(bar);
    if (row.kind === 'block') {
      if (row.lane && !isFree(song, row.lane.id, start, blockBars(song, block)))
        return setStatus('That spot is taken. Pick an empty space or another row.');
      let idx = -1;
      store.edit(`Place ${block.name} at bar ${barLabel(start)}`, (d) => {
        idx = placeBlock(d as Song, ensureRow(d as Song, row.i), block.id, start); // a spare row is made here
      });
      setSel(idx);
    } else if (row.kind === 'audio') {
      fileTarget.current = { lane: row.lane.id, bar: start };
      fileRef.current?.click();
    }
  };

  const onRowMove = (e: React.PointerEvent<HTMLElement>) => {
    const rd = rdrag.current;
    if (rd) {
      if (!rd.moved && Math.abs(e.clientX - rd.x0) < 5) return;
      if (!rd.moved) store.begin('Erase clips');
      rd.moved = true;
      const { bar } = at(e, e.currentTarget);
      const ci = store
        .get()
        .arrange.clips.findIndex(
          (c) => c.laneId === rd.lane && !c.takeId && bar >= c.startBar && bar < c.startBar + c.lengthBars,
        );
      if (ci >= 0) {
        store.edit('Erase clips', (s) => {
          s.arrange.clips.splice(ci, 1);
        });
        setSel(-1);
      }
      return;
    }
    const d = drag.current;
    if (!d) return;
    const { bar } = at(e, e.currentTarget);
    if (d.kind === 'comp') return setPreview({ comp: [d.from, bar] });
    if (d.kind === 'point') return autoMove(e);
    if (d.kind === 'move') {
      const ns = Math.max(0, snapR(d.start + bar - d.down));
      const under = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest(
        '[data-row]',
      ) as HTMLElement | null;
      const c = store.get().arrange.clips[d.i];
      if (!c) return;
      let lane = c.laneId;
      if (under?.dataset.kind === (d.audio ? 'audio' : 'block')) {
        if (under.dataset.lane) lane = under.dataset.lane;
        else if (!d.audio && under.dataset.index) {
          // a spare row: it is made when the clip lands there
          store.edit('Move clip', (s) => {
            lane = ensureRow(s as Song, Number(under.dataset.index));
          });
        }
      }
      if (isFree(store.get(), lane, ns, c.lengthBars, d.i))
        store.edit('Move clip', (s) => {
          const x = s.arrange.clips[d.i]!;
          x.startBar = ns;
          x.laneId = lane;
        });
    } else if (d.kind === 'resize') {
      const c = store.get().arrange.clips[d.i];
      const len = Math.max(unit || 0.25, snapR(bar) - d.start);
      if (c && isFree(store.get(), c.laneId, d.start, len, d.i))
        store.edit('Resize clip', (s) => {
          s.arrange.clips[d.i]!.lengthBars = len;
        });
    } else if (d.kind === 'trim')
      store.edit('Trim clip', (s) => {
        trimClipStart(s as Song, s.arrange.clips[d.i]!, snapR(bar));
      });
  };

  const onUp = () => {
    const rd = rdrag.current;
    rdrag.current = null;
    const menu = pendingMenu.current;
    pendingMenu.current = null;
    if (rd && !rd.moved) menu?.(); // a plain right-click after all: the menu
    if (rd?.moved) {
      store.commit();
      noMenu.current = true; // Windows sends the context menu after the button comes up
      setTimeout(() => (noMenu.current = false), 400);
    }
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.kind === 'loop') {
      const [a, b] = preview.loop ?? [d.from, d.from];
      if (b - a >= 1) {
        store.edit(`Loop bars ${a + 1} to ${b}`, (s) => {
          s.transport.loop = { ...s.transport.loop, on: true, startBar: a, endBar: b };
        });
        setStatus(`Loop on: bars ${a + 1} to ${b}. Tap LOOP to turn it off.`);
      } else locate(d.down);
    } else if (d.kind === 'marker') {
      const to = preview.marker;
      const m = song.arrange.sections[d.i];
      if (m && to !== undefined && Math.abs(to - d.start) > 0.5) {
        store.edit(`${d.copy ? 'Copy' : 'Move'} ${m.name}`, (s) => {
          moveSection(s as Song, d.i, to, d.copy);
        });
        setStatus(
          `${d.copy ? 'Copied' : 'Moved'} ${m.name} with everything in it to bar ${barLabel(to)}. Ctrl+Z undoes.`,
        );
      }
    } else if (d.kind === 'comp') {
      const [x, y] = preview.comp ?? [d.from, d.from];
      const u = unit || 0.25;
      let a = Math.min(x, y),
        b = Math.max(x, y);
      const px =
        barW * (tlRef.current ? tlRef.current.getBoundingClientRect().width / tlRef.current.clientWidth : 1);
      a = Math.floor(a / u + 1e-9) * u;
      b = (b - Math.min(x, y)) * px < 6 ? a + u : Math.ceil(b / u - 1e-9) * u; // a tap: one snap step
      const t = song.arrange.lanes.find((l) => l.id === d.lane)?.takes?.find((k) => k.id === d.take);
      if (t) {
        store.edit(`Comp ${t.name}`, (s) => {
          compRange(s as Song, d.lane, d.take, a, b);
        });
        setStatus(
          `${t.name} now plays bars ${barLabel(Math.max(a, t.startBar))} to ${barLabel(Math.min(b, t.startBar + t.lengthBars))}. Ctrl+Z undoes.`,
        );
      }
    } else if (d.kind === 'point') {
      store.commit();
    } else if (d.kind !== 'map') store.commit();
    setPreview({});
  };
  useEffect(() => {
    window.addEventListener('pointerup', onUp);
    return () => window.removeEventListener('pointerup', onUp);
  });

  // ---------- automation ----------
  const autoGeom = (e: { clientX: number; clientY: number }, el: Element) => {
    const r = el.getBoundingClientRect();
    const beatRaw = ((e.clientX - r.left) / r.width) * total * bb;
    const beat = Math.max(0, unit ? Math.round(beatRaw) : beatRaw); // snaps to beats unless OFF
    const v = Math.max(0, Math.min(1, 1 - (e.clientY - r.top - 6) / (r.height - 12)));
    return { beat, v, r };
  };
  const autoDown = (e: React.PointerEvent<HTMLElement>, ai: number) => {
    const el = e.currentTarget,
      { beat, v, r } = autoGeom(e, el);
    const pts = song.arrange.automation[ai]!.points;
    const sx = r.width / (total * bb);
    const hit = pts.findIndex(
      ([b, y]) =>
        Math.hypot(b * sx + r.left - e.clientX, (1 - y) * (r.height - 12) + 6 + r.top - e.clientY) < 14,
    );
    if (tool === 'erase') {
      if (hit >= 0 && pts.length > 1)
        store.edit('Remove automation point', (d) => {
          d.arrange.automation[ai]!.points.splice(hit, 1);
        });
      return;
    }
    el.setPointerCapture(e.pointerId);
    store.begin(`Draw automation ${autoName(ai)}`);
    let idx = hit;
    if (idx < 0) {
      store.edit('Add automation point', (d) => {
        const p = d.arrange.automation[ai]!.points;
        p.push([beat, v]);
        p.sort((a, b) => a[0] - b[0]);
      });
      idx = store.get().arrange.automation[ai]!.points.findIndex(([b, y]) => b === beat && y === v);
    }
    drag.current = { kind: 'point', ai, idx };
  };
  const autoMove = (e: React.PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (d?.kind !== 'point') return;
    const { beat, v } = autoGeom(e, e.currentTarget);
    store.edit('Draw automation', (s) => {
      const p = s.arrange.automation[d.ai]!.points;
      const lo = d.idx > 0 ? p[d.idx - 1]![0] : 0,
        hi = d.idx + 1 < p.length ? p[d.idx + 1]![0] : Infinity;
      if (p[d.idx]) p[d.idx] = [Math.min(hi, Math.max(lo, beat)), v];
    });
  };
  const autoName = (ai: number) => {
    const a = song.arrange.automation[ai]!;
    const [id = '', what = ''] = a.target.split('.');
    const who = id === 'master' ? 'MASTER' : (song.tracks.find((t) => t.id === id)?.name ?? id);
    return `${who} ${AUTO_WHAT[what] ?? what}`;
  };

  // ---------- ruler (loop + locate) and Markers ----------
  const locate = (bar: number) => {
    const b = Math.max(0, snapD(bar));
    songCursor.tick = Math.round(b * bb * PPQ);
    setCursor(songCursor.tick);
    const e = getEngine();
    if (e?.status().playing && e.status().mode === 'song')
      e.play({ mode: 'song', block: 0, startTick: songCursor.tick });
  };
  const onRulerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button === 2) return;
    const { bar } = at(e, e.currentTarget);
    e.currentTarget.setPointerCapture(e.pointerId);
    const from = Math.floor(bar);
    drag.current = { kind: 'loop', from, down: bar };
    setPreview({ loop: [from, from] });
  };
  const onRulerMove = (e: React.PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (d?.kind !== 'loop') return;
    const { bar, px } = at(e, e.currentTarget);
    if (Math.abs(bar - d.down) * px < 6) return setPreview({ loop: [d.from, d.from] });
    const b = Math.round(bar);
    setPreview({ loop: [Math.min(d.from, b), Math.max(d.from, b)] });
  };
  const loopMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    openMenu({ x: e.clientX, y: e.clientY }, [
      {
        label: loop.on ? 'LOOP OFF' : 'LOOP ON',
        action: () =>
          store.edit(`Loop ${loop.on ? 'off' : 'on'}`, (d) => {
            d.transport.loop.on = !d.transport.loop.on;
          }),
      },
      {
        label: 'LOOP THE WHOLE SONG',
        action: () =>
          store.edit('Loop the whole song', (d) => {
            d.transport.loop = {
              ...d.transport.loop,
              on: true,
              startBar: 0,
              endBar: Math.max(1, Math.ceil(songLength(song))),
            };
          }),
      },
    ]);
  };
  const markerAt = (bar: number) =>
    song.arrange.sections.findIndex((m) => bar >= m.startBar && bar < m.startBar + m.lengthBars);
  const addMarkerMenu = (pos: { x: number; y: number }, bar: number) =>
    openMenu(
      pos,
      MARKERS.map((name, k) => ({
        label: `ADD ${name} AT BAR ${barLabel(bar)}`,
        action: () =>
          store.edit(`Add ${name}`, (d) => {
            // 4 bars, or up to the next Marker
            let len = 4;
            for (const m of d.arrange.sections) if (m.startBar > bar) len = Math.min(len, m.startBar - bar);
            d.arrange.sections.push({
              name,
              startBar: bar,
              lengthBars: Math.max(1, len),
              color: MARKER_COLORS[k % 6]!,
            });
            d.arrange.sections.sort((a, b) => a.startBar - b.startBar);
          }),
      })),
    );
  const markerMenu = (pos: { x: number; y: number }, i: number) => {
    const m = song.arrange.sections[i]!;
    openMenu(pos, [
      { label: 'RENAME...', action: () => setRenaming({ kind: 'marker', i }) },
      ...[1, 2, 4, 8, 16].map((len) => ({
        label: `${len} ${len === 1 ? 'BAR' : 'BARS'} LONG`,
        checked: m.lengthBars === len,
        action: () =>
          store.edit(`Marker length ${len}`, (d) => {
            d.arrange.sections[i]!.lengthBars = len;
          }),
      })),
      { label: 'COPY: Ctrl + drag the Marker (or SHIFT on)', disabled: true, action: () => {} },
      { sep: true },
      {
        label: 'DELETE MARKER (clips stay)',
        action: () =>
          store.edit(`Delete ${m.name}`, (d) => {
            d.arrange.sections.splice(i, 1);
          }),
      },
    ]);
  };
  const onMarkersDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button === 2) return;
    const { bar } = at(e, e.currentTarget);
    const i = markerAt(bar);
    if (i < 0) return addMarkerMenu({ x: e.clientX, y: e.clientY }, Math.floor(bar));
    e.currentTarget.setPointerCapture(e.pointerId);
    const m = song.arrange.sections[i]!;
    drag.current = { kind: 'marker', i, down: bar, start: m.startBar, copy: copyHeld(e) };
    setPreview({ marker: m.startBar });
  };
  const onMarkersMove = (e: React.PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (d?.kind !== 'marker') return;
    const { bar } = at(e, e.currentTarget);
    setPreview({ marker: Math.max(0, Math.round(d.start + bar - d.down)) });
  };

  /** Right-click (or long-press) on a timeline row: take, automation point or clip menu. */
  const rowContext = (row: Row, target: Element, bar: number, pos: { x: number; y: number }) => {
    if (row.kind === 'take') return takeMenu(pos, row.lane, row.take);
    if (row.kind === 'auto') {
      const pts = song.arrange.automation[row.ai]!.points;
      const near = pts.findIndex(([b]) => Math.abs(b / bb - bar) * barW < 14);
      if (near >= 0 && pts.length > 1)
        store.edit('Remove automation point', (d) => {
          d.arrange.automation[row.ai]!.points.splice(near, 1);
        });
      else rowMenu(target, row);
      return;
    }
    const lid = laneIdOf(row);
    const ci = song.arrange.clips.findIndex(
      (x) => x.laneId === lid && bar >= x.startBar && bar < x.startBar + x.lengthBars,
    );
    if (ci >= 0) {
      setSel(ci);
      clipMenu(pos, ci);
    }
  };

  // ---------- menus ----------
  const clipMenu = (pos: { x: number; y: number }, ci: number) => {
    const c = song.arrange.clips[ci]!;
    const name = clipName(song, c);
    const set = (label: string, fn: (x: ArrangeClip) => void) => () =>
      store.edit(label, (d) => {
        const x = d.arrange.clips[ci];
        if (x) fn(x);
      });
    const items: MenuItem[] = [];
    if (c.audio) {
      const beatsPerSec = song.transport.bpm / 60;
      items.push({ header: 'GAIN' });
      for (const db of [6, 3, 0, -3, -6, -12])
        items.push({
          label: `${db > 0 ? '+' : ''}${db} dB`,
          checked: Math.abs((c.gainDb ?? 0) - db) < 0.01,
          action: set(`Clip gain ${db} dB`, (x) => {
            x.gainDb = db;
          }),
        });
      for (const [what, key] of [
        ['FADE IN', 'fadeIn'],
        ['FADE OUT', 'fadeOut'],
      ] as const) {
        items.push({ header: what });
        for (const sec of [0, 0.05, 0.25, 0.5, 1, 2, 4])
          items.push({
            label: sec ? `${sec} s` : 'None',
            checked: Math.abs((c[key] ?? 0) - sec * beatsPerSec) < 1e-3, // the web stores fades in beats
            action: set(`${what === 'FADE IN' ? 'Fade in' : 'Fade out'} ${sec} s`, (x) => {
              x[key] = sec * beatsPerSec;
            }),
          });
      }
      items.push(
        { sep: true },
        {
          label: 'REVERSE',
          checked: !!c.reverse,
          action: set(c.reverse ? 'Reverse off' : 'Reverse', (x) => {
            x.reverse = !x.reverse;
          }),
        },
        {
          label: 'FIT TO TEMPO (follows tempo changes, pitch moves too)',
          checked: !!c.sourceBpm,
          action: set(c.sourceBpm ? 'Fit to tempo off' : 'Fit to tempo', (x) => {
            if (x.sourceBpm) delete x.sourceBpm;
            else x.sourceBpm = song.transport.bpm;
          }),
        },
        { label: "TRIM: drag the clip's left or right edge", disabled: true, action: () => {} },
      );
    } else {
      items.push(
        { label: 'EDIT IN BEAT GRID', action: () => editBlock(c.blockId) },
        { label: 'MAKE UNIQUE (its own copy of the Pattern)', action: () => unique(ci) },
        {
          label: 'SPLIT BY TRACK (one row per track)',
          action: () => {
            let n = 0;
            store.edit(`Split ${name} by track`, (d) => {
              n = splitByTrack(d as Song, ci);
            });
            setSel(-1);
            setStatus(
              n > 1
                ? `${name} is now ${n} Patterns, one per track, on their own rows.`
                : `${name} has only one track playing: nothing to split.`,
            );
          },
        },
        {
          label: 'DUPLICATE AFTER',
          action: () => {
            const end = c.startBar + c.lengthBars;
            if (!isFree(song, c.laneId, end, c.lengthBars)) return setStatus('No room right after it.');
            store.edit(`Duplicate ${name}`, (d) => {
              d.arrange.clips.push({ ...d.arrange.clips[ci]!, startBar: end });
            });
          },
        },
      );
    }
    items.push(
      { sep: true },
      {
        label: `REMOVE ${name.toUpperCase()}`,
        action: () => {
          store.edit(`Remove ${name}`, (d) => {
            d.arrange.clips.splice(ci, 1);
          });
          setSel(-1);
        },
      },
    );
    openMenu(pos, items);
  };
  const takeMenu = (pos: { x: number; y: number }, lane: ArrangeLane, t: Take) =>
    openMenu(pos, [
      {
        label: `USE ALL OF ${t.name.toUpperCase()}`,
        action: () =>
          store.edit(`Comp ${t.name}`, (d) => {
            compRange(d as Song, lane.id, t.id, t.startBar, t.startBar + t.lengthBars);
          }),
      },
      { label: 'Swipe across a take to use just that part.', disabled: true, action: () => {} },
      { sep: true },
      {
        label: `DELETE ${t.name.toUpperCase()} (the file stays)`,
        action: () =>
          store.edit(`Delete ${t.name}`, (d) => {
            deleteTake(d as Song, lane.id, t.id);
          }),
      },
    ]);
  const rowMenu = (anchor: Element, row: Row) => {
    if (row.kind === 'auto')
      return openMenu(anchor, [
        {
          label: 'DELETE THIS AUTOMATION',
          action: () =>
            store.edit(`Remove automation ${autoName(row.ai)}`, (d) => {
              d.arrange.automation.splice(row.ai, 1);
            }),
        },
        {
          label: 'Tap the row to add points, drag them; ERASE removes one.',
          disabled: true,
          action: () => {},
        },
      ]);
    if (row.kind === 'take') return takeMenu(anchor.getBoundingClientRect(), row.lane, row.take);
    const lane = row.lane;
    const items: MenuItem[] = [
      {
        label: 'RENAME...',
        action: () =>
          setRenaming(row.kind === 'block' ? { kind: 'row', i: row.i } : { kind: 'audio', id: row.lane.id }),
      },
    ];
    if (row.kind === 'audio')
      items.push({
        label: 'IMPORT AUDIO HERE...',
        action: () => {
          fileTarget.current = { lane: row.lane.id, bar: Math.floor(firstBar.current) };
          fileRef.current?.click();
        },
      });
    if (lane)
      items.push(
        { sep: true },
        {
          label: `DELETE ${row.kind === 'block' ? 'ROW' : 'AUDIO ROW'} (and its clips)`,
          action: () =>
            store.edit(`Delete ${row.kind === 'block' ? rowName(lane.name, row.i) : lane.name}`, (d) => {
              d.arrange.clips = d.arrange.clips.filter((c) => c.laneId !== lane.id);
              d.arrange.lanes = d.arrange.lanes.filter((l) => l.id !== lane.id);
              // an audio row's own MIXER channel goes with it
              if (lane.trackId && !d.arrange.lanes.some((l) => l.trackId === lane.trackId))
                d.tracks = d.tracks.filter((t) => t.id !== lane.trackId || t.instrument.type !== 'audio');
            }),
        },
      );
    openMenu(anchor, items);
  };
  const automationMenu = (anchor: Element) => {
    const add = (target: string, name: string) => () => {
      if (song.arrange.automation.some((a) => a.target === target))
        return setStatus(`${name} already has an automation row.`);
      store.edit(`Add automation: ${name}`, (d) => {
        d.arrange.automation.push({ target, points: [[0, automationNow(d as Song, target)]] });
      });
    };
    openMenu(anchor, [
      { label: 'MASTER VOLUME', action: add('master.fader', 'Master volume') },
      { sep: true },
      ...song.tracks.flatMap((t): MenuItem[] => [
        { header: t.name.toUpperCase() },
        ...(
          [
            ['fader', 'Volume'],
            ['pan', 'Pan'],
            ['sendA', 'Send A (reverb)'],
            ['sendB', 'Send B (delay)'],
          ] as const
        ).map(([w, l]) => ({ label: l, action: add(`${t.id}.${w}`, `${t.name} ${l}`) })),
      ]),
    ]);
  };

  // ---------- commands ----------
  const addAudioRow = () =>
    store.edit('Add audio row', (d) => {
      const tid = uniqueId(
          'a',
          d.tracks.map((t) => t.id),
        ),
        id = uniqueId(
          'A',
          d.arrange.lanes.map((l) => l.id),
        );
      const n = d.arrange.lanes.filter((l) => l.type === 'audio').length + 1;
      d.tracks.push(makeTrack(tid, `Audio ${n}`, '#C4C8CE', { type: 'audio', id: 'audio' }, false));
      d.arrange.lanes.push({ id, name: `Audio ${n}`, type: 'audio', trackId: tid });
    });
  const removeEmptyRow = () => {
    const s = store.get();
    const empty = [...s.arrange.lanes]
      .reverse()
      .find((l) => l.type === 'block' && !s.arrange.clips.some((c) => c.laneId === l.id));
    if (!empty) return setStatus('Every Pattern row has Patterns on it. Only empty rows can be removed.');
    store.edit(`Remove ${empty.name || 'row'}`, (d) => {
      d.arrange.lanes = d.arrange.lanes.filter((l) => l.id !== empty.id);
    });
  };

  const importAudio = async (files: FileList | File[], atBar?: number, laneId?: string) => {
    for (const file of Array.from(files)) {
      if (!AUDIO_FILE.test(file.name)) {
        setStatus(`${file.name}: not an audio file PADLAB can read.`);
        continue;
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      const base = file.name.replace(/[^\w.\- ]+/g, '_');
      let path = `audio/${base}`;
      for (let n = 2; projectFiles.has(path); n++) path = `audio/${n}-${base}`;
      projectFiles.set(path, bytes);
      let info: Awaited<ReturnType<typeof peaksOf>> = null;
      try {
        info = await peaksOf(path);
      } catch {
        projectFiles.delete(path);
        setStatus(`${file.name}: this browser can't decode it.`);
        continue;
      }
      const s = store.get();
      const bar = atBar ?? 0,
        len = Math.max(0.25, (info?.secs ?? 4) / secondsPerBar(s));
      if (laneId && !isFree(s, laneId, bar, len)) {
        projectFiles.delete(path);
        setStatus('That spot on the audio row is taken.');
        continue;
      }
      store.edit(`Import ${file.name}`, (d) => {
        let lane = laneId
          ? d.arrange.lanes.find((l) => l.id === laneId)
          : d.arrange.lanes.find((l) => l.type === 'audio' && isFree(d as Song, l.id, bar, len));
        if (!lane) {
          const tid = uniqueId(
              'a',
              d.tracks.map((t) => t.id),
            ),
            id = uniqueId(
              'A',
              d.arrange.lanes.map((l) => l.id),
            ),
            name = base.replace(/\.[^.]+$/, '');
          d.tracks.push(makeTrack(tid, name, '#C4C8CE', { type: 'audio', id: 'audio' }, false));
          d.arrange.lanes.push({ id, name, type: 'audio', trackId: tid });
          lane = d.arrange.lanes[d.arrange.lanes.length - 1]!;
        }
        d.arrange.clips.push({ laneId: lane.id, audio: path, startBar: bar, lengthBars: len, gainDb: 0 });
      });
      setStatus(
        `Imported ${file.name} (${(info?.secs ?? 0).toFixed(1)} s) at bar ${barLabel(bar)}. Right-click it for gain, fades, reverse.`,
      );
      void ensureEngine();
    }
  };

  const toggleArm = async (lane: ArrangeLane) => {
    const on = !lane.arm;
    store.edit(`${on ? 'Arm' : 'Disarm'} ${lane.name}`, (d) => {
      const l = d.arrange.lanes.find((x) => x.id === lane.id);
      if (l) l.arm = on;
    });
    if (!on) updateMonitor();
    const err = on ? await openInput() : null;
    setStatus(
      err ??
        (on
          ? `${lane.name} armed: you hear its input. Press ● REC (R), then PLAY: each loop pass becomes a take.`
          : `${lane.name} disarmed.`),
    );
  };

  const openRevoice = () => {
    const tracks = block.parts
      .filter((p) => p.steps.length || p.notes.length)
      .map((p) => p.trackId)
      .filter((id) => song.tracks.some((t) => t.id === id));
    if (!tracks.length) return setStatus('This Pattern is empty: put some steps or notes in it first.');
    const choices = tracks.map((id) =>
      revoiceChoices(block.voicing?.[id] ?? choiceKey(song.tracks.find((t) => t.id === id)!.instrument)),
    );
    setRevoice({ tracks, choices, pick: tracks.map(() => 0) });
  };
  useEffect(() => setRevoice(null), [block.id]);

  const unique = (ci: number) => {
    const c = song.arrange.clips[ci];
    if (!c?.blockId) return setStatus('Tap a Pattern clip first.');
    let id: string | null = null;
    store.edit(`Make ${clipName(song, c)} unique`, (d) => {
      id = makeUnique(d as Song, [ci]);
    });
    const i = store.get().blocks.findIndex((b) => b.id === id);
    if (i >= 0) {
      setBlockIndex(i);
      setStatus(
        `This clip now plays "${store.get().blocks[i]!.name}": change it without changing the other copies.`,
      );
    }
  };

  // Keys: P / E / D / C tools, Delete removes the selected clip (Windows); Ctrl+G = MAKE UNIQUE (FL).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName) || panel) return; // the panel has the keys
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        return unique(sel);
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = ({ p: 'draw', e: 'select', d: 'erase', c: 'slice' } as Record<string, Tool>)[
        e.key.toLowerCase()
      ];
      if (t) {
        e.preventDefault();
        setTool(t);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && song.arrange.clips[sel]) {
        e.preventDefault();
        store.edit(`Remove ${clipName(song, song.arrange.clips[sel]!)}`, (d) => {
          d.arrange.clips.splice(sel, 1);
        });
        setSel(-1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  // Ctrl+wheel zooms, Shift+wheel scrolls along the song.
  useEffect(() => {
    const el = tlRef.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey) {
        e.preventDefault();
        setZoom(session.zoom + (e.deltaY < 0 ? -1 : 1));
      } else if (e.shiftKey) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);

  const selClip = song.arrange.clips[sel];
  useScreenActions(
    {
      duplicate:
        selClip && !selClip.takeId
          ? () => {
              const end = selClip.startBar + selClip.lengthBars;
              if (!isFree(song, selClip.laneId, end, selClip.lengthBars))
                return setStatus('No room right after it.');
              store.edit(`Duplicate ${clipName(song, selClip)}`, (d) => {
                d.arrange.clips.push({ ...d.arrange.clips[sel]!, startBar: end });
              });
            }
          : undefined,
      delete: selClip
        ? () => {
            store.edit(`Remove ${clipName(song, selClip)}`, (d) => {
              d.arrange.clips.splice(sel, 1);
            });
            setSel(-1);
          }
        : undefined,
    },
    [sel, selClip],
  );

  // ---------- render ----------
  const loopShown =
    preview.loop && preview.loop[1] > preview.loop[0]
      ? { on: true, startBar: preview.loop[0], endBar: preview.loop[1] }
      : loop;
  const tlBars = timelineBars(song);
  const every = barW < 24 ? 4 : barW < 40 ? 2 : 1;
  const nameEdit = (value: string, done: (v: string | null) => void): ReactNode => (
    <input
      className="input arr-rename"
      autoFocus
      defaultValue={value}
      aria-label="New name"
      onKeyDown={(e) => {
        if (e.key === 'Enter') done(e.currentTarget.value.trim());
        if (e.key === 'Escape') done(null);
      }}
      onBlur={(e) => done(e.currentTarget.value.trim())}
    />
  );
  const finishRename = (v: string | null) => {
    const r = renameRef.current; // Enter / Esc, then the blur that follows: only the first one counts
    renameRef.current = null;
    setRenaming(null);
    if (!r || v === null) return;
    if (r.kind === 'row')
      store.edit(`Rename ROW ${r.i + 1}`, (d) => {
        const id = ensureRow(d as Song, r.i);
        d.arrange.lanes.find((l) => l.id === id)!.name = v;
      });
    else if (r.kind === 'audio' && v)
      store.edit(`Rename ${v}`, (d) => {
        const l = d.arrange.lanes.find((x) => x.id === r.id);
        if (l) l.name = v;
      });
    else if (r.kind === 'marker' && v)
      store.edit(`Rename Marker ${v}`, (d) => {
        d.arrange.sections[r.i]!.name = v;
      });
  };

  return (
    <div
      className={`arrange${folded ? ' folded' : ''}${touch ? ' touch' : ''}${sf.top ? ' top-folded' : ''}${sf.bottom ? ' bottom-folded' : ''}`}
    >
      <div className="arr-head">
        <ChromeButton
          className="arr-fold"
          on={folded}
          onClick={() => setFolded(!folded)}
          data-hint="Fold the Patterns list away for a wider timeline (tap again to bring it back)."
        >
          {folded ? '▸ PATTERNS' : '◂ PATTERNS'}
        </ChromeButton>
        <FoldButtons
          f={sf}
          top="the tools above the timeline (DRAW to SONG length)"
          bottom="+ PATTERN ROW, + AUDIO ROW, + AUTOMATION, IMPORT AUDIO"
        />
        <span className="grp">
          {(['draw', 'select', 'erase', 'slice'] as Tool[]).map((t) => (
            <ChromeButton key={t} on={tool === t} onClick={() => setTool(t)} data-hint={TOOL_HINTS[t]}>
              {`${t.toUpperCase()} (${{ draw: 'P', select: 'E', erase: 'D', slice: 'C' }[t]})`}
            </ChromeButton>
          ))}
        </span>
        <span className="grp" role="group" aria-label="Snap">
          {(['bar', 'beat', 'off'] as Snap[]).map((s) => (
            <ChromeButton
              key={s}
              className="arr-snap"
              on={snap === s}
              onClick={() => setSnap(s)}
              data-hint={`Snap clips to ${s === 'bar' ? 'whole bars (default).' : s === 'beat' ? 'beats.' : 'nothing (free).'}`}
            >
              {s.toUpperCase()}
            </ChromeButton>
          ))}
        </span>
        <span className="arr-right">
          <span className="grp">
            <ChromeButton
              className="small"
              disabled={zoom >= ZOOM_BARS.length - 1}
              onClick={() => setZoom(zoom + 1)}
              aria-label="Show more bars"
              data-hint={withKey('ZOOM out: more bars on screen.', 'zoomWheel')}
            >
              {MINUS}
            </ChromeButton>
            <div className="pl-lcd bg-lcd arr-lcd">
              <span className="pl-lcd-l">ZOOM</span>
              <span className="pl-lcd-v" data-testid="song-zoom">
                {visBars} BARS
              </span>
            </div>
            <ChromeButton
              className="small"
              disabled={zoom <= 0}
              onClick={() => setZoom(zoom - 1)}
              aria-label="Show fewer bars"
              data-hint="ZOOM in: fewer, wider bars."
            >
              +
            </ChromeButton>
          </span>
          <ChromeButton
            on={!!loop.punch}
            onClick={() => {
              const on = !loop.punch;
              store.edit(on ? 'Punch on' : 'Punch off', (d) => {
                d.transport.loop.punch = on;
              });
              setStatus(
                on
                  ? 'PUNCH on: recording only happens inside the loop range, and playback runs straight through it. Start a bar or two early.'
                  : 'PUNCH off: with LOOP on, every loop pass records a new take.',
              );
            }}
            data-hint="PUNCH in / out: record only inside the loop range (drag it on the bar ruler). Playback runs through instead of looping."
          >
            PUNCH
          </ChromeButton>
          <ChromeButton
            on={loop.on}
            onClick={() =>
              store.edit(`Loop ${loop.on ? 'off' : 'on'}`, (d) => {
                d.transport.loop.on = !d.transport.loop.on;
              })
            }
            data-hint="LOOP on/off. Drag along the bar ruler to set the loop range."
          >
            LOOP
          </ChromeButton>
          <div className="pl-lcd bg-lcd arr-lcd">
            <span className="pl-lcd-l">LOOP</span>
            <span className="pl-lcd-v" data-testid="loop-lcd">
              {loop.on ? `${loop.startBar + 1}-${loop.endBar}` : 'OFF'}
            </span>
          </div>
          <button
            className="pl-lcd bg-lcd lcd-btn arr-lcd"
            aria-label="Song length"
            data-hint="Song length on the timeline (256 bars to start). Tap to make it longer."
            onClick={(e) =>
              openMenu(e.currentTarget, [
                ...[64, 128, 256, 512, 1024, 2048].map((n) => ({
                  label: `${n} BARS`,
                  checked: n === tlBars,
                  action: () =>
                    store.edit(`Song length ${n} bars`, (d) => {
                      d.arrange.timelineBars = n;
                    }),
                })),
                {
                  label: '+ 64 MORE BARS',
                  action: () =>
                    store.edit(`Song length ${tlBars + 64} bars`, (d) => {
                      d.arrange.timelineBars = Math.min(4096, tlBars + 64);
                    }),
                },
              ])
            }
          >
            <span className="pl-lcd-l">SONG ▾</span>
            <span className="pl-lcd-v" data-testid="song-bars">
              {tlBars} BARS
            </span>
          </button>
        </span>
      </div>

      {!folded && (
        <aside className="arr-side">
          <div className="arr-side-t">PATTERNS</div>
          <div
            className="blist"
            data-hint="Tap a Pattern to pick it (the DRAW tool places it). Double-tap to edit it in BEAT GRID."
          >
            {song.blocks.map((b, i) => (
              <button
                key={b.id}
                className={`bitem${b.id === block.id ? ' sel' : ''}`}
                onClick={() => setBlockIndex(i)}
                onDoubleClick={() => editBlock(b.id)}
              >
                <span className="sw" style={{ background: b.color }} />
                <span className="t">{b.name}</span>
                <span className="n">{blockBars(song, b)}</span>
              </button>
            ))}
          </div>
          {revoice && (
            <div className="arr-revoice" role="group" aria-label={`Re-voice ${block.name}`}>
              <div className="t">RE-VOICE · {block.name.toUpperCase()}</div>
              <p className="hint">Same notes and rhythm, new instruments. Tap a part to change its sound.</p>
              {revoice.tracks.map((tid, k) => {
                const t = song.tracks.find((x) => x.id === tid)!;
                const key = revoice.choices[k]![revoice.pick[k]!]!;
                return (
                  <ChromeButton
                    key={tid}
                    className="arr-rv"
                    on={revoice.pick[k]! > 0}
                    aria-label={`Sound for ${t.name}`}
                    data-hint="Tap to change this part's sound."
                    onClick={() =>
                      setRevoice({
                        ...revoice,
                        pick: revoice.pick.map((p, j) =>
                          j === k ? (p + 1) % revoice.choices[k]!.length : p,
                        ),
                      })
                    }
                  >
                    {t.name}: {instrumentLabel(instrumentFromChoice(key, t).instrument, manifest)} ▸
                  </ChromeButton>
                );
              })}
              <div className="row2">
                <ChromeButton onClick={() => setRevoice(null)}>CANCEL</ChromeButton>
                <ChromeButton
                  className="go"
                  onClick={() => {
                    const changed = Object.fromEntries(
                      revoice.tracks.flatMap((tid, k) =>
                        revoice.pick[k]! > 0 ? [[tid, revoice.choices[k]![revoice.pick[k]!]!]] : [],
                      ),
                    );
                    if (!Object.keys(changed).length)
                      return setStatus('Tap a part to pick a new sound first.');
                    let id: string | null = null;
                    store.edit(`Re-voice ${block.name}`, (d) => {
                      id = revoiceBlock(d as Song, block.id, changed);
                    });
                    setRevoice(null);
                    const ni = store.get().blocks.findIndex((b) => b.id === id);
                    if (ni >= 0) {
                      setBlockIndex(ni);
                      setStatus(
                        `New Pattern "${store.get().blocks[ni]!.name}" made with the same notes and new sounds.`,
                      );
                    }
                  }}
                >
                  CREATE PATTERN
                </ChromeButton>
              </div>
            </div>
          )}
          <div className="row2">
            <ChromeButton
              className="small"
              onClick={() => {
                store.edit('New Pattern', (d) => {
                  d.blocks.push({
                    id: uniqueId(
                      'b',
                      d.blocks.map((b) => b.id),
                    ),
                    name: `Pattern ${d.blocks.length + 1}`,
                    color: BLOCK_COLORS[d.blocks.length % BLOCK_COLORS.length]!,
                    lengthSteps: 16,
                    stepsPerBeat: 4,
                    parts: [],
                    chords: [],
                    voicing: {},
                  });
                });
                setBlockIndex(song.blocks.length);
                setStatus('New Pattern made. Build it on the BEAT GRID screen.');
              }}
            >
              + NEW
            </ChromeButton>
            <ChromeButton
              className="small"
              onClick={() => {
                store.edit(`Copy ${block.name}`, (d) => {
                  copyBlock(d as Song, block.id);
                });
                setBlockIndex(Math.min(blockIndex, song.blocks.length - 1) + 1);
              }}
            >
              COPY
            </ChromeButton>
          </div>
          <ChromeButton
            on
            onClick={() => (revoice ? setRevoice(null) : openRevoice())}
            data-hint="RE-VOICE: the same notes and rhythm with new instruments, as a new Pattern."
          >
            RE-VOICE
          </ChromeButton>
          <ChromeButton className="small" onClick={() => editBlock(block.id)}>
            EDIT IN BEAT GRID
          </ChromeButton>
        </aside>
      )}

      <div className="arr-main">
        <div className="arr-maprow" style={{ '--nameW': `${NAME_W}px` } as CSSProperties}>
          <span className="lab">SONG MAP</span>
          <div
            className="minimap"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = { kind: 'map' };
              mapTo(e);
            }}
            onPointerMove={(e) => drag.current?.kind === 'map' && mapTo(e)}
            data-hint="Song overview: tap or drag to move the timeline there."
          >
            {song.arrange.clips.map((c, i) => {
              const k = Math.max(
                0,
                song.arrange.lanes.findIndex((l) => l.id === c.laneId),
              );
              const n = Math.max(1, song.arrange.lanes.length);
              return (
                <span
                  key={i}
                  style={{
                    left: `${(c.startBar / total) * 100}%`,
                    width: `${Math.max(0.2, (c.lengthBars / total) * 100)}%`,
                    top: `${(k / n) * 100}%`,
                    height: `${100 / n}%`,
                    background: c.audio
                      ? '#7CFFB2'
                      : (song.blocks.find((b) => b.id === c.blockId)?.color ?? '#9AA0A8'),
                  }}
                />
              );
            })}
            <i className="view" style={{ left: `${(scroll / W) * 100}%`, width: `${(timeW / W) * 100}%` }} />
          </div>
        </div>

        <div
          className="arr-tl"
          ref={tlRef}
          style={{ height: boxH }}
          onScroll={onScroll}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            // only audio is placed on a row; songs and MIDI go on to the window's FILE drop
            if (![...e.dataTransfer.files].some((f) => AUDIO_FILE.test(f.name))) return;
            e.preventDefault();
            const row = (e.target as HTMLElement).closest('[data-row]') as HTMLElement | null;
            const bar = row ? snapD(at(e, row).bar) : 0;
            void importAudio(
              e.dataTransfer.files,
              bar,
              row?.dataset.kind === 'audio' ? row.dataset.lane : undefined,
            );
          }}
        >
          <div
            className="tl-in"
            style={{ width: NAME_W + W, '--barW': `${barW}px`, '--nameW': `${NAME_W}px` } as CSSProperties}
          >
            <div className="playline" ref={playRef} />
            <div className="tl-row tl-ruler">
              <div className="tl-name">BAR</div>
              <div
                className="tl-bars ruler"
                style={{ width: W }}
                onPointerDown={onRulerDown}
                onPointerMove={onRulerMove}
                onContextMenu={loopMenu}
                data-hint="Drag along the bar numbers to set the loop range; tap to play from there. Right-click for more."
              >
                {loopShown.endBar > loopShown.startBar && (
                  <div
                    className={`loopband${loopShown.on ? ' on' : ''}`}
                    style={{
                      left: loopShown.startBar * barW,
                      width: (loopShown.endBar - loopShown.startBar) * barW,
                    }}
                  />
                )}
                {Array.from({ length: Math.ceil(total / every) }, (_, k) => (
                  <span
                    key={k}
                    className={`num${(k * every) % 4 === 0 ? ' b4' : ''}`}
                    style={{ left: k * every * barW }}
                  >
                    {k * every + 1}
                  </span>
                ))}
                <i className="cursor" style={{ left: (cursor / (bb * PPQ)) * barW }} />
              </div>
            </div>
            <div className="tl-row tl-markers">
              <div className="tl-name">MARKERS</div>
              <div
                className="tl-bars sections"
                style={{ width: W }}
                onPointerDown={onMarkersDown}
                onPointerMove={onMarkersMove}
                onContextMenu={(e) => {
                  e.preventDefault();
                  const { bar } = at(e, e.currentTarget);
                  const i = markerAt(bar);
                  if (i >= 0) markerMenu({ x: e.clientX, y: e.clientY }, i);
                  else addMarkerMenu({ x: e.clientX, y: e.clientY }, Math.floor(bar));
                }}
                data-hint="Tap an empty spot to add a Marker. Drag a Marker to move everything inside it; Ctrl+drag (or SHIFT) copies. Right-click for more."
              >
                {song.arrange.sections.map((m, i) => {
                  const d = drag.current;
                  const st =
                    d?.kind === 'marker' && d.i === i && preview.marker !== undefined
                      ? preview.marker
                      : m.startBar;
                  return (
                    <div
                      key={i}
                      className="section"
                      style={
                        {
                          left: st * barW + 1,
                          width: m.lengthBars * barW - 3,
                          '--c': m.color,
                        } as CSSProperties
                      }
                    >
                      {renaming?.kind === 'marker' && renaming.i === i ? (
                        nameEdit(m.name, finishRename)
                      ) : (
                        <span>{m.name}</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {rows.map((row) => {
              const key =
                row.kind === 'block'
                  ? `b${row.i}`
                  : row.kind === 'audio'
                    ? row.lane.id
                    : row.kind === 'take'
                      ? `${row.lane.id}.${row.take.id}`
                      : `x${row.ai}`;
              return (
                <div className="tl-row" key={key}>
                  {rowHeader(row)}
                  <div
                    className={`tl-bars ${row.kind}`}
                    data-row={key}
                    data-kind={row.kind}
                    data-lane={laneIdOf(row) ?? ''}
                    data-index={row.kind === 'block' ? row.i : undefined}
                    style={{ width: W, height: row.h }}
                    onPointerDown={(e) => onRowDown(e, row)}
                    onPointerMove={onRowMove}
                    onDoubleClick={(e) => {
                      const lid = laneIdOf(row);
                      if (row.kind !== 'block' || !lid) return;
                      const { bar } = at(e, e.currentTarget);
                      const c = song.arrange.clips.find(
                        (x) => x.laneId === lid && bar >= x.startBar && bar < x.startBar + x.lengthBars,
                      );
                      if (!c?.blockId) return;
                      // its notes open in a PIANO GRID panel under the timeline (John, from FL Studio)
                      selectBlockOf(c);
                      const b = song.blocks.find((x) => x.id === c.blockId);
                      const withNotes = b?.parts.find((p) => p.notes.length)?.trackId;
                      if (withNotes && !b!.parts.some((p) => p.trackId === pianoTrack && p.notes.length))
                        setPianoTrack(withNotes);
                      setPanel(true);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      if (noMenu.current) return; // that right-click was an erase drag (Windows: menu after release)
                      const target = e.currentTarget;
                      const { bar } = at(e, target);
                      const pos = { x: e.clientX, y: e.clientY };
                      // Chrome on Linux / Mac sends the menu on press: wait to see whether it becomes an erase drag
                      if (rdrag.current) {
                        pendingMenu.current = () => rowContext(row, target, bar, pos);
                        return;
                      }
                      rowContext(row, target, bar, pos);
                    }}
                    data-hint={
                      row.kind === 'take'
                        ? 'Swipe across a take to use that part of it. Right-click for more.'
                        : row.kind === 'auto'
                          ? 'Tap to add a point, drag to move it; ERASE (or right-click) removes one.'
                          : TOOL_HINTS[tool]
                    }
                  >
                    {rowBody(row)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        {panel && (
          <div
            className="arr-panel"
            role="region"
            aria-label="PIANO GRID panel"
            ref={(el) => el?.scrollIntoView({ block: 'nearest' })} // small screens: bring the notes into view
          >
            <div className="arr-panel-t">
              <span>
                PIANO GRID · {block.name} ·{' '}
                {song.tracks.find((t) => t.id === pianoTrack)?.name ?? 'first track'}
              </span>
              <ChromeButton
                className="small"
                onClick={() => setPanel(false)}
                aria-label="Close the PIANO GRID panel"
              >
                ✕
              </ChromeButton>
            </div>
            <PianoGrid blockIndex={blockIndex} touch={touch} panel />
          </div>
        )}
      </div>

      <div className="arr-foot">
        <ChromeButton
          className="small"
          onClick={() =>
            store.edit('Add Pattern row', (d) => {
              ensureRow(d as Song, Math.max(8, d.arrange.lanes.filter((l) => l.type === 'block').length));
            })
          }
        >
          + PATTERN ROW
        </ChromeButton>
        <ChromeButton
          className="small arr-minus"
          aria-label="Remove an empty Pattern row"
          onClick={removeEmptyRow}
          data-hint="Remove an empty Pattern row (rows with Patterns on them are never removed)."
        >
          {MINUS}
        </ChromeButton>
        <ChromeButton
          className="small"
          onClick={() => {
            addAudioRow();
            setStatus('Audio row added, with its own channel on MIXER.');
          }}
        >
          + AUDIO ROW
        </ChromeButton>
        <ChromeButton className="small" onClick={(e) => automationMenu(e.currentTarget)}>
          + AUTOMATION
        </ChromeButton>
        <ChromeButton
          className="small"
          onClick={() => {
            fileTarget.current = {};
            fileRef.current?.click();
          }}
          data-hint="Import an audio file onto an audio row. You can also drop files on the timeline."
        >
          IMPORT AUDIO
        </ChromeButton>
        <input
          ref={fileRef}
          type="file"
          accept=".wav,.mp3,.flac,.aif,.aiff,.ogg,.opus,.m4a,audio/*"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files)
              void importAudio(e.target.files, fileTarget.current.bar, fileTarget.current.lane);
            e.target.value = '';
          }}
        />
        <p className="arr-status" role="status">
          {status}
        </p>
      </div>
    </div>
  );

  function mapTo(e: React.PointerEvent<HTMLElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    const el = tlRef.current;
    if (el) el.scrollLeft = ((e.clientX - r.left) / r.width) * W - timeW / 2;
  }

  function rowHeader(row: Row): ReactNode {
    if (row.kind === 'take')
      return (
        <button className="tl-name take" onClick={(e) => rowMenu(e.currentTarget, row)}>
          {row.take.name}
        </button>
      );
    if (row.kind === 'auto') {
      const [id = '', what = ''] = song.arrange.automation[row.ai]!.target.split('.');
      return (
        <button
          className="tl-name auto"
          onClick={(e) => rowMenu(e.currentTarget, row)}
          data-hint="Tap for this automation row's menu."
        >
          {id === 'master' ? 'MASTER' : (song.tracks.find((t) => t.id === id)?.name ?? id)}
          <small>{AUTO_WHAT[what] ?? what}</small>
        </button>
      );
    }
    if (row.kind === 'block') {
      const name = rowName(row.lane?.name ?? '', row.i);
      if (renaming?.kind === 'row' && renaming.i === row.i)
        return (
          <div className="tl-name">
            {nameEdit(row.lane?.name && !/^Lane \d+$/.test(row.lane.name) ? row.lane.name : '', finishRename)}
          </div>
        );
      return (
        <button
          className={`tl-name${row.lane ? '' : ' spare'}`}
          style={{ '--c': ROW_COLOURS[row.i % ROW_COLOURS.length] } as CSSProperties}
          onClick={(e) => rowMenu(e.currentTarget, row)}
          onDoubleClick={() => setRenaming({ kind: 'row', i: row.i })}
          data-hint="Tap for RENAME / DELETE; double-tap to rename."
        >
          {name}
        </button>
      );
    }
    const lane = row.lane;
    const n = lane.takes?.length ?? 0;
    return (
      <div className="tl-name audio">
        {renaming?.kind === 'audio' && renaming.id === lane.id ? (
          nameEdit(lane.name, finishRename)
        ) : (
          <button
            className="nm"
            onClick={(e) => rowMenu(e.currentTarget, row)}
            onDoubleClick={() => setRenaming({ kind: 'audio', id: lane.id })}
          >
            {lane.name}
          </button>
        )}
        <span className="chips">
          <button
            className={`arm${lane.arm ? ' on' : ''}`}
            aria-label={`Record arm ${lane.name}`}
            aria-pressed={!!lane.arm}
            onClick={() => void toggleArm(lane)}
            data-hint="Arm this row for recording: you hear its input."
          >
            ●
          </button>
          <button
            className="chip"
            aria-label={`Input for ${lane.name}`}
            onClick={(e) =>
              openMenu(
                e.currentTarget,
                (['1', '2', '1+2'] as const).map((inp) => ({
                  label: inp === '1+2' ? 'INPUT 1+2 (stereo)' : `INPUT ${inp} (mono)`,
                  checked: (lane.input ?? '1') === inp,
                  action: () =>
                    store.edit(`Input ${inp} for ${lane.name}`, (d) => {
                      const l = d.arrange.lanes.find((x) => x.id === lane.id);
                      if (l) l.input = inp;
                    }),
                })),
              )
            }
            data-hint="Which input this row records: 1, 2 or both (stereo)."
          >
            {lane.input ?? '1'}
          </button>
          <button
            className={`chip takes${lane.takesOpen && n ? ' on' : ''}`}
            aria-label={`Takes on ${lane.name}`}
            onClick={() => {
              if (!n) return setStatus('No takes yet: arm the row (●), press ● REC, then PLAY.');
              store.edit(lane.takesOpen ? 'Hide takes' : 'Show takes', (d) => {
                const l = d.arrange.lanes.find((x) => x.id === lane.id);
                if (l) l.takesOpen = !l.takesOpen;
              });
            }}
            data-hint="TAKES: show every recorded take and swipe across the best parts."
          >
            {n ? `${lane.takesOpen ? '▾' : '▸'} ${n}` : 'T 0'}
          </button>
        </span>
      </div>
    );
  }

  function rowBody(row: Row): ReactNode {
    if (row.kind === 'auto') {
      const a = song.arrange.automation[row.ai]!;
      const h = row.h,
        y = (v: number) => 6 + (1 - v) * (h - 12),
        x = (beat: number) => (beat / bb) * barW;
      const first = a.points[0]?.[1] ?? 0.8,
        last = a.points[a.points.length - 1]?.[1] ?? 0.8;
      const line = `0,${y(first)} ${a.points.map(([b, v]) => `${x(b)},${y(v)}`).join(' ')} ${W},${y(last)}`;
      return (
        <svg className="autolane" width={W} height={h}>
          <polygon points={`${line} ${W},${h} 0,${h}`} fill="rgba(124,224,255,.14)" />
          <polyline points={line} fill="none" stroke="#7CE0FF" strokeWidth="3" />
          {a.points.map(([b, v], pi) => (
            <circle key={pi} cx={x(b)} cy={y(v)} r={6} fill="#fff" stroke="#7CE0FF" strokeWidth="2" />
          ))}
        </svg>
      );
    }
    if (row.kind === 'take') {
      const t = row.take;
      const d = drag.current;
      const swipe =
        d?.kind === 'comp' && d.take === t.id && d.lane === row.lane.id && preview.comp ? preview.comp : null;
      return (
        <div className="take-box" style={{ left: t.startBar * barW + 1, width: t.lengthBars * barW - 2 }}>
          {(row.lane.compSegs ?? [])
            .filter((g) => g.takeId === t.id)
            .map((g, k) => (
              <i
                key={k}
                className="used"
                style={{ left: (g.startBar - t.startBar) * barW, width: (g.endBar - g.startBar) * barW }}
              />
            ))}
          {swipe && (
            <i
              className="swipe"
              style={{
                left: (Math.min(...swipe) - t.startBar) * barW,
                width: Math.abs(swipe[1] - swipe[0]) * barW,
              }}
            />
          )}
          <Waveform
            path={t.audio}
            clip={{ laneId: '', audio: t.audio, startBar: t.startBar, lengthBars: t.lengthBars }}
            song={song}
            color="rgba(124,255,178,.7)"
          />
        </div>
      );
    }
    const lid = laneIdOf(row);
    if (!lid) return null;
    return song.arrange.clips.map((c, ci) => {
      if (c.laneId !== lid) return null;
      const b = c.blockId ? song.blocks.find((x) => x.id === c.blockId) : undefined;
      const style = {
        left: c.startBar * barW + 1,
        width: Math.max(6, c.lengthBars * barW - 2),
        '--c': b?.color ?? '#9AA0A8',
      } as CSSProperties;
      let label = clipName(song, c);
      if (c.audio) {
        if (c.gainDb) label += `  ${c.gainDb > 0 ? '+' : ''}${c.gainDb.toFixed(1)} dB`;
        if (c.reverse) label += '  REVERSED';
        if (c.sourceBpm) label += '  FIT TO TEMPO';
        if (!projectFiles.has(c.audio)) label += '  (MISSING FILE)';
      }
      const spb = 60 / song.transport.bpm;
      return (
        <div
          key={ci}
          className={`clip${ci === sel ? ' sel' : ''}${c.audio ? ' audio' : ''}`}
          data-clip={ci}
          style={style}
        >
          {c.audio ? (
            <>
              <Waveform path={c.audio} clip={c} song={song} color="rgba(124,255,178,.85)" />
              {!!c.fadeIn && (
                <i className="fade in" style={{ width: ((c.fadeIn * spb) / secondsPerBar(song)) * barW }} />
              )}
              {!!c.fadeOut && (
                <i className="fade out" style={{ width: ((c.fadeOut * spb) / secondsPerBar(song)) * barW }} />
              )}
            </>
          ) : (
            b && <PatternPreview song={song} block={b} clip={c} barW={barW} h={row.h - 8} />
          )}
          <span>{label}</span>
        </div>
      );
    });
  }
}

/** The Pattern's steps and notes drawn inside its clip, repeated as it loops (John: clips show their notes). */
function PatternPreview({
  song,
  block,
  clip,
  barW,
  h,
}: {
  song: Song;
  block: Block;
  clip: ArrangeClip;
  barW: number;
  h: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const w = Math.max(6, clip.lengthBars * barW - 2);
  useLayoutEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.min(16384, Math.round(w * dpr));
    cv.height = Math.round(h * dpr);
    const c = cv.getContext('2d')!;
    c.setTransform(cv.width / w, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, h);
    const bb = barBeats(song),
      spb = block.stepsPerBeat || 4,
      loopBeats = block.lengthSteps / spb,
      pxBeat = barW / bb,
      off = (clip.offsetSteps ?? 0) / spb,
      len = clip.lengthBars * bb;
    const parts = block.parts.filter((p) => p.steps.length || p.notes.length);
    if (!parts.length || loopBeats <= 0) return;
    const pitches = parts.flatMap((p) => p.notes.map((n) => n.pitch));
    const lo = Math.min(...pitches, 127),
      hi = Math.max(...pitches, 0);
    const stepRows = parts.filter((p) => p.steps.length).length;
    const top = 16, // under the name plate
      area = h - top - 3;
    c.fillStyle = 'rgba(10,11,14,.62)';
    for (let pass = Math.floor(off / loopBeats) * loopBeats - off; pass < len; pass += loopBeats) {
      let sr = 0;
      for (const p of parts) {
        if (p.steps.length) {
          const y = top + (area * sr) / Math.max(1, stepRows),
            rh = Math.max(1.5, area / Math.max(1, stepRows) - 1);
          for (const st of p.steps) {
            const beat = pass + st.i / spb;
            if (beat < 0 || beat >= len) continue;
            c.fillRect(beat * pxBeat, y, Math.max(1.5, pxBeat / spb - 1), rh);
          }
          sr++;
        }
        for (const n of p.notes) {
          const beat = pass + n.start;
          if (beat + n.length <= 0 || beat >= len) continue;
          const y = top + (hi === lo ? area / 2 : ((hi - n.pitch) / (hi - lo)) * (area - 3));
          c.fillRect(Math.max(0, beat) * pxBeat, y, Math.max(1.5, n.length * pxBeat - 1), 3);
        }
      }
      // where the Pattern starts again
      if (pass > 0) c.fillRect(pass * pxBeat, 2, 1.5, h - 4);
    }
  }, [song, block, clip, barW, h, w]);
  return <canvas ref={ref} className="notes" style={{ width: w, height: h }} />;
}

function Waveform({
  path,
  clip,
  song,
  color,
}: {
  path: string;
  clip: ArrangeClip;
  song: Song;
  color: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const info = peaksFor(path);
  useLayoutEffect(() => {
    const cv = ref.current;
    if (!cv || !info) return;
    const w = cv.clientWidth,
      h = cv.clientHeight,
      dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.min(16384, w * dpr);
    cv.height = h * dpr;
    const c = cv.getContext('2d')!;
    c.setTransform(cv.width / w, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, h);
    const barSecs = secondsPerBar(song),
      rate = clip.sourceBpm ? song.transport.bpm / clip.sourceBpm : 1;
    const secs = clip.lengthBars * barSecs * rate,
      from = clip.trimStart ?? 0;
    const g = Math.pow(10, (clip.gainDb ?? 0) / 20);
    c.fillStyle = color;
    for (let x = 0; x < w; x++) {
      let t = from + (x / w) * secs;
      if (clip.reverse) t = from + secs - (x / w) * secs;
      const i = Math.floor((t / info.secs) * info.peaks.length);
      const p = i >= 0 && i < info.peaks.length ? info.peaks[i]! : 0;
      const hh = Math.min(1, p * g) * (h * 0.42);
      c.fillRect(x, h / 2 - hh, 1, hh * 2);
    }
  }, [info, clip, song, color]);
  return <canvas ref={ref} className="wave" />;
}
