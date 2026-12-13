/**
 * PIANO GRID (Windows PianoGridScreen): views 1–8, the INSTRUMENT header with the track's volume / E / M / S / ⋯,
 * SHOWING / ZOOM / ROWS / LENGTH, the EDIT, KEY, CHORDS (+ BUILD CHORD), TRANSPOSE and ARP rows (each folds away),
 * then the note grid: keys, bar ruler (cursor and selection), chord lane, notes and the velocity lane.
 * Every change is one undoable step; Force to Key and Transpose never touch drum tracks.
 */
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as RPE,
  type ReactNode,
} from 'react';
import { ChromeButton, ToggleChip, useHint, withKey } from '@padlab/ui-kit';
import {
  ARP_MODES,
  ARP_RATES,
  CHORD_EACH,
  MAX_PATTERN_BARS,
  NOTE_NAMES,
  ROW_SIZES,
  SNAP_VALUES,
  ZOOM_BARS,
  allowedPitchClasses,
  applyForceToKey,
  arpOf,
  copyNotes,
  duplicateNotes,
  floorToGrid,
  forcePitch,
  isDrumTrack,
  isTriplet,
  keyName,
  makeTrack,
  nextChordBeat,
  nextChords,
  noteName,
  parseChord,
  pasteNotes,
  placeChordsAt,
  quantizeNotes,
  quantizeTime,
  resetTranspose,
  setPatternBars,
  sliceNote,
  sliceNoteTrim,
  randomizeVelocity,
  snapBeats,
  splitChords,
  transposeNotes,
  transposeTotal,
  uniqueId,
  wasForced,
  type ArpSettings,
  type Note,
  type NoteClip,
  type SnapName,
  type Song,
} from '@padlab/model';
import type { Manifest } from '@padlab/soundlib';
import { stepNoteFor } from '@padlab/engine';
import { store, useSong } from '../state';
import { ensureEngine, getEngine } from '../transport';
import { library } from '../sounds';
import { instrumentLabel } from '../instruments';
import { setPianoTrack, usePianoTrack, useScreenActions, shiftLatch } from '../actions';
import { openMenu, type MenuItem } from '../menu';
import { usePref } from '../prefs';
import { FoldButtons, useFolds } from '../folds';
import { Lcd } from '../build/BuildPanels';
import { openSoundPicker } from '../build/SoundPicker';
import { TrackButtons, VolKnob } from '../build/trackStrip';

export const PIANO_VIEWS = [
  'FULL',
  'NOTES ONLY',
  'NOTES + VEL',
  'CHORDS',
  'KEY & SCALE',
  'ARP',
  'WIDE',
  'TOUCH BIG',
] as const;
type Tool = 'draw' | 'select' | 'erase' | 'slice';
const TOOLS: [Tool, string, string, string][] = [
  [
    'draw',
    'Draw (P)',
    'p',
    withKey(
      'DRAW: tap to add notes, tap a note to delete it, drag a note to move it, drag either end to stretch it. Shift+drag copies.',
      'draw',
    ),
  ],
  [
    'select',
    'Select (E)',
    'e',
    withKey('SELECT: tap or drag a box to select notes, then move, delete or quantize them.', 'select'),
  ],
  [
    'erase',
    'Erase (D)',
    'd',
    withKey(
      'ERASE: tap or drag over notes to remove them. Right-drag erases along one row with any tool.',
      'erase',
    ),
  ],
  [
    'slice',
    'Slice (C)',
    'c',
    withKey(
      'SLICE: tap a note to cut it in two at the snap line; the right button also drops the shorter piece.',
      'slice',
    ),
  ],
];
const SCALES: [Song['forceToKey']['scale'], string][] = [
  ['chromatic', 'Chromatic'],
  ['major', 'Major'],
  ['minor', 'Minor'],
  ['pentMajor', 'Pent. Major'],
  ['pentMinor', 'Pent. Minor'],
  ['chordTones', 'Chord Tones'],
];
const B_TYPES = ['', 'm', '7', 'm7', 'maj7', 'sus2', 'sus4', 'dim', 'aug', 'add9', '6', '9'];
const FOLDS = ['EDIT', '', 'KEY', 'CHORDS', 'TRANSPOSE', 'ARP'] as const;
const CHORD_COLOURS = [
  '#3AA0FF',
  '#22D3A6',
  '#FFB020',
  '#FF5FA2',
  '#8B6CFF',
  '#A3E635',
  '#FF6A3D',
  '#FFE45C',
];
const KEYS = 84,
  RULER = 26,
  LANE = 34,
  VEL = 84,
  SB = 20;
const isBlack = (p: number) => [1, 3, 6, 8, 10].includes(((p % 12) + 12) % 12);
const minus = '−';
const signedSemis = (t: number) =>
  t === 0
    ? '0 · original'
    : `${t > 0 ? '+' : minus}${Math.abs(t)} ${Math.abs(t) === 1 ? 'semitone' : 'semitones'}`;
const barsText = (bars: number) =>
  bars < 0.99 ? '½ BAR' : `${Math.round(bars)} ${Math.round(bars) === 1 ? 'BAR' : 'BARS'}`;

/** Session settings that last while the app is open (the Windows screen object keeps them). */
const session = {
  tool: 'draw' as Tool,
  snap: '1/16' as SnapName,
  strength: 100,
  chordBeats: 4,
  transposeAll: false,
  lastLength: 1,
  cursorBeat: 0,
  chordText: 'F-Dm-Am7-Asus4-',
  builderRoot: 0,
  scrollBeat: 0,
  topPitch: 84,
  chordMode: false,
  showGhosts: true,
};
let clipboard: NoteClip | null = null;
const NO_NOTES: Note[] = [];
function useSession<K extends keyof typeof session>(
  k: K,
): [(typeof session)[K], (v: (typeof session)[K]) => void] {
  const [v, setV] = useState(session[k]);
  return [
    v,
    (x) => {
      session[k] = x;
      setV(x);
    },
  ];
}

interface Drag {
  mode: 'ruler' | 'keys' | 'vel' | 'erase' | 'rubber' | 'create' | 'resize' | 'resizeL' | 'move' | 'scroll';
  x0: number;
  y0: number;
  beat0: number;
  pitch0: number;
  orig: { i: number; n: Note }[];
  anchor?: number;
  hit?: number;
  /** CHORD MODE: the notes that start with the pressed one. */
  group?: number[];
  longTimer?: number;
  tapDelete?: boolean;
  began?: boolean;
  lastPitch?: number;
  lastX?: number;
  rubber?: { x: number; y: number; w: number; h: number };
  /** Right-button erase: stays on the row it started in. */
  row?: boolean;
  /** Shift + drag: move copies (made on the first move). */
  dup?: boolean;
}

/** `panel`: shown under the SONG timeline (John, from FL Studio): NOTES ONLY at a fixed height, scrolled to the notes. */
export function PianoGrid({
  blockIndex,
  touch,
  panel = false,
}: {
  blockIndex: number;
  touch: boolean;
  panel?: boolean;
}) {
  const song = useSong((s) => s);
  const block = song.blocks[blockIndex] ?? song.blocks[0]!;
  const bi = song.blocks.indexOf(block);
  const { say } = useHint();
  const [manifest, setManifest] = useState<Manifest | null>(null);
  useEffect(() => void library.loadManifest().then(setManifest), []);

  // ---------- the track (Windows getTrack: the first non-drum GM track by default) ----------
  const pianoId = usePianoTrack();
  const defaultTrack =
    song.tracks.find((t) => !isDrumTrack(t) && t.instrument.type === 'gm') ??
    song.tracks.find((t) => !isDrumTrack(t)) ??
    song.tracks[0]!;
  const track = song.tracks.find((t) => t.id === pianoId) ?? defaultTrack;
  const ti = song.tracks.indexOf(track);
  const drums = isDrumTrack(track);
  const part = block.parts.find((p) => p.trackId === track.id);
  const notes = part?.notes ?? NO_NOTES;

  // ---------- settings ----------
  const [viewPref, setViewPref] = usePref('padlab.piano.view', 0);
  const view = panel ? 1 : viewPref; // SONG panel: NOTES ONLY
  const [gridZoom, setGridZoomPref] = usePref('padlab.piano.zoom', 2);
  const [rowSizePref, setRowSizePref] = usePref('padlab.piano.rows', 2);
  const [folds, setFolds] = usePref('padlab.piano.folds', 0);
  const screenFolds = useFolds('piano', undefined, !panel); // HIDE TOP / HIDE BOTTOM, as on BEAT GRID and SONG
  const rowSize = Math.max(0, Math.min(ROW_SIZES.length - 1, rowSizePref));
  const [tool, setToolS] = useSession('tool');
  const [snap, setSnap] = useSession('snap');
  const [strength, setStrength] = useSession('strength');
  const [chordBeats, setChordBeats] = useSession('chordBeats');
  const [transposeAll, setTransposeAll] = useSession('transposeAll');
  const [lastLength, setLastLength] = useSession('lastLength');
  const [cursorBeat, setCursorS] = useSession('cursorBeat');
  const [chordText, setChordText] = useSession('chordText');
  const [builderRoot, setBuilderRoot] = useSession('builderRoot');
  const [scrollBeatS, setScrollBeat] = useSession('scrollBeat');
  const [topPitchS, setTopPitch] = useSession('topPitch');
  const [chordMode, setChordMode] = useSession('chordMode');
  const [showGhosts, setShowGhosts] = useSession('showGhosts');
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [range, setRange] = useState<{ from: number; to: number }>({ from: 0, to: 0 });
  const [, setTick] = useState(0); // redraw during drags
  const setTool = (t: Tool) => {
    setToolS(t);
    say(`Tool: ${t.toUpperCase()}`);
  };
  const setCursorBeat = (b: number) => setCursorS(Math.max(0, Math.min(64, b)));

  // ---------- views (Windows: which rows show) ----------
  const showEdit = [0, 2, 5, 6, 7].includes(view) && !panel, // the SONG panel keeps just the notes
    showKey = [0, 4].includes(view),
    showChords = [0, 3].includes(view),
    showBuilder = view === 3 || (view === 0 && touch),
    showTranspose = [0, 3].includes(view),
    showArp = view === 5;
  const showLane = view !== 1,
    showVel = view === 0 || view === 2;
  const folded = (i: number) => ((folds >> i) & 1) !== 0;
  const setView = (v: number) => {
    setViewPref(v);
    setRowSizePref(v === 6 ? 0 : v === 7 ? 4 : 2);
    if (v === 6) setGridZoomPref(ZOOM_BARS.length - 1); // WIDE: all the bars
    say(`VIEW ${v + 1}: ${PIANO_VIEWS[v]}`);
  };

  // ---------- grid geometry ----------
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const playRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 1100, h: 520 });
  const minH = view === 7 ? 480 : 240; // small so the grid fits short screens (a folded phone)
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const fit = () => {
      const zoom = Number(document.body.style.zoom || 1);
      // HIDE BOTTOM: no footer and no bottom bar, the notes reach the bottom of the screen
      const foot = screenFolds.bottom
        ? 12
        : (document.querySelector('.foot')?.getBoundingClientRect().height ?? 100) + 46;
      const h = panel
        ? 270
        : Math.max(minH, (window.innerHeight - el.getBoundingClientRect().top - scrollY - foot) / zoom);
      setSize({ w: el.clientWidth, h: Math.round(h) });
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    // the footer and the header change height on their own (a hint wraps, the transport moves): measure again
    for (const q of ['.foot', '.pl-chrome']) {
      const x = document.querySelector(q);
      if (x && !panel) ro.observe(x);
    }
    window.addEventListener('resize', fit);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, [minH, touch, view, folds, panel, screenFolds.top, screenFolds.bottom]);
  const rowH = ROW_SIZES[rowSize]!;
  const spb = block.stepsPerBeat || 4;
  const blockBeats = block.lengthSteps / spb;
  const beatsVisible = Math.min(ZOOM_BARS[Math.min(gridZoom, ZOOM_BARS.length - 1)]! * 4, blockBeats);
  const gh = size.h - SB;
  const na = {
    x: KEYS,
    y: RULER + (showLane ? LANE : 0),
    w: Math.max(100, size.w - KEYS - SB),
    h: Math.max(60, gh - RULER - (showLane ? LANE : 0) - (showVel ? VEL : 0)),
  };
  const ppb = na.w / Math.max(0.25, beatsVisible);
  const rowsVisible = Math.max(1, Math.floor(na.h / rowH));
  const scrollBeat = Math.max(0, Math.min(Math.max(0, blockBeats - beatsVisible), scrollBeatS));
  const topPitch = Math.max(Math.min(127, rowsVisible - 1), Math.min(127, topPitchS));
  // SONG panel: open centred on the notes
  useEffect(() => {
    if (!panel || !notes.length) return;
    const hi = notes.reduce((m, n) => Math.max(m, n.pitch), 0),
      lo = notes.reduce((m, n) => Math.min(m, n.pitch), 127);
    setTopPitch(Math.min(127, Math.round((hi + lo) / 2 + rowsVisible / 2)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panel, track.id, bi, rowsVisible]);
  const xForBeat = (b: number) => na.x + (b - scrollBeat) * ppb;
  const beatForX = (x: number) => scrollBeat + (x - na.x) / ppb;
  const yForPitch = (p: number) => na.y + (topPitch - p) * rowH;
  const pitchForY = (y: number) => Math.max(0, Math.min(127, topPitch - Math.floor((y - na.y) / rowH)));
  const grid = snapBeats(snap, song.transport.timeSig);
  const snapBeat = (b: number, down: boolean) =>
    !grid ? b : down ? floorToGrid(b, grid) : quantizeTime(b, grid);
  const rulerBeat = (x: number) => {
    const raw = beatForX(x);
    return Math.max(0, Math.min(blockBeats, grid ? snapBeat(raw, false) : Math.round(raw * 4) / 4));
  };
  const centreOn = (pitch: number) =>
    setTopPitch(Math.max(rowsVisible - 1, Math.min(127, Math.round(pitch + rowsVisible / 2))));

  // Show where this track's notes are (or its pads' note) when the track or Pattern changes.
  useEffect(() => {
    setSel(new Set());
    setRange({ from: 0, to: 0 });
    const regC = !drums ? stepNoteFor(track) : 0;
    const pads = !drums && !!part?.steps.length;
    if (notes.length || pads) {
      let lo = pads ? regC : 127,
        hi = pads ? regC : 0;
      for (const n of notes) {
        lo = Math.min(lo, n.pitch);
        hi = Math.max(hi, n.pitch);
      }
      centreOn((lo + hi) / 2);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track.id, bi]);
  useEffect(() => setScrollBeat(0), [bi]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- audition ----------
  const lastAudition = useRef(-1);
  const audition = (pitch: number, vel = 100) => {
    if (pitch === lastAudition.current || getEngine()?.status().playing) return;
    lastAudition.current = pitch;
    void ensureEngine()
      .then((e) => {
        e.noteOn(ti, pitch, vel / 127);
        window.setTimeout(() => e.noteOff(ti, pitch), 350);
      })
      .catch(() => {});
  };
  const forced = (pitch: number, beat: number) => (drums ? pitch : forcePitch(song, block, pitch, beat));

  // ---------- edits ----------
  const editNotes = (label: string, fn: (ns: Note[], d: Song) => void) =>
    store.edit(label, (d) => {
      const b = d.blocks[bi]!;
      let p = b.parts.find((x) => x.trackId === track.id);
      if (!p) b.parts.push((p = { trackId: track.id, steps: [], notes: [] }));
      fn(p.notes as Note[], d as Song);
    });
  const noteRect = (n: Note) => {
    const x0 = xForBeat(n.start),
      x1 = xForBeat(n.start + n.length);
    return { x: x0, y: yForPitch(n.pitch) + 1, w: Math.max(4, x1 - x0 - 1), h: rowH - 2 };
  };
  const noteAt = (x: number, y: number) => {
    for (let i = notes.length - 1; i >= 0; i--) {
      const r = noteRect(notes[i]!);
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return i;
    }
    return -1;
  };

  // ---------- painting ----------
  const drag = useRef<Drag | null>(null);
  useLayoutEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.round(size.w * dpr);
    cv.height = Math.round(gh * dpr);
    cv.style.width = `${size.w}px`;
    cv.style.height = `${gh}px`;
    const g = cv.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#0B0C0E';
    g.fillRect(0, 0, size.w, gh);
    const f = song.forceToKey;
    const lockOn = !drums && f.scale !== 'chromatic';
    const toneMode = lockOn && f.scale === 'chordTones';
    const root = f.useSongKey ? song.notebook.key.root : f.root;
    const allowed = lockOn && !toneMode ? allowedPitchClasses(song, block, 0) : null;
    // rows
    g.save();
    g.beginPath();
    g.rect(na.x, na.y, na.w, na.h);
    g.clip();
    for (let p = topPitch; p >= topPitch - rowsVisible && p >= 0; p--) {
      const y = yForPitch(p),
        pc = p % 12;
      const inKey = !allowed || allowed.has(pc);
      const isRoot = lockOn && !toneMode && pc === root;
      g.fillStyle = isRoot ? '#16301F' : isBlack(p) ? '#0B0C0E' : pc === 0 ? '#1E2025' : '#16171A';
      g.fillRect(na.x, y, na.w, rowH);
      if (!inKey) {
        g.fillStyle = '#070708';
        g.fillRect(na.x, y, na.w, rowH);
        g.strokeStyle = '#1A1A1D';
        g.lineWidth = 5;
        for (let x = na.x - rowH; x < na.x + na.w; x += 12) {
          g.beginPath();
          g.moveTo(x, y + rowH);
          g.lineTo(x + rowH, y);
          g.stroke();
        }
      }
      g.fillStyle = '#1B1C20';
      g.fillRect(na.x, y + rowH - 1, na.w, 1);
    }
    // Chord Tones: green lanes for the notes of the chord playing then
    if (toneMode)
      for (const c of block.chords ?? []) {
        const set = allowedPitchClasses(song, block, c.start + 1e-3);
        const x0 = xForBeat(c.start),
          x1 = xForBeat(c.start + c.length);
        g.fillStyle = 'rgba(124,255,178,0.13)';
        for (let p = topPitch; p >= topPitch - rowsVisible && p >= 0; p--)
          if (set.has(p % 12)) g.fillRect(x0, yForPitch(p), x1 - x0, rowH);
      }
    // grid lines: snap (triplets teal), beats, bars, 2 bars, 4 bars (green)
    if (grid && grid * ppb >= 4)
      for (let x = grid; x < blockBeats - 1e-6; x += grid) {
        g.fillStyle = isTriplet(snap) ? 'rgba(34,211,166,0.35)' : 'rgba(255,255,255,0.10)';
        g.fillRect(xForBeat(x), na.y, 1, na.h);
      }
    for (let beat = 1; beat < Math.ceil(blockBeats); beat++) {
      const x = xForBeat(beat);
      const [col, w] =
        beat % 16 === 0
          ? ['rgba(124,255,178,0.85)', 4]
          : beat % 8 === 0
            ? ['rgba(255,255,255,0.7)', 3]
            : beat % 4 === 0
              ? ['rgba(255,255,255,0.5)', 2]
              : ['rgba(255,255,255,0.22)', 1];
      g.fillStyle = col;
      g.fillRect(x - (w > 1 ? w / 2 : 0), na.y, w, na.h);
    }
    // ghost notes: the other tracks in this Pattern, grey and read only
    for (const p of showGhosts ? block.parts : []) {
      if (p.trackId === track.id) continue;
      if (!song.tracks.some((t) => t.id === p.trackId)) continue;
      g.fillStyle = '#C4C8CE';
      g.globalAlpha = 0.2;
      for (const n of p.notes) {
        const x0 = xForBeat(n.start),
          x1 = xForBeat(n.start + n.length);
        roundRect(g, x0, yForPitch(n.pitch) + 2, Math.max(3, x1 - x0 - 1), rowH - 4, 3);
        g.fill();
      }
      g.globalAlpha = 1;
    }
    // notes
    notes.forEach((n, i) => {
      const r = noteRect(n);
      if (r.x > na.x + na.w || r.x + r.w < na.x) return;
      const isSel = sel.has(i);
      const col = isSel ? '#2F5BFF' : track.color;
      const vel = n.vel / 127;
      g.globalAlpha = 0.35;
      g.fillStyle = col;
      roundRect(g, r.x - 2, r.y - 2, r.w + 4, r.h + 4, 5);
      g.fill();
      g.globalAlpha = 1;
      const grad = g.createLinearGradient(0, r.y, 0, r.y + r.h);
      grad.addColorStop(0, shade(col, 1.55));
      grad.addColorStop(0.5, col);
      grad.addColorStop(0.51, shade(col, 0.55 + 0.45 * vel));
      grad.addColorStop(1, shade(col, 0.5 + 0.4 * vel));
      g.fillStyle = grad;
      roundRect(g, r.x, r.y, r.w, r.h, 4);
      g.fill();
      const moved = wasForced(n);
      g.strokeStyle = isSel || moved ? '#fff' : 'rgba(255,255,255,0.7)';
      g.lineWidth = isSel ? 2.5 : moved ? 2 : 1;
      if (moved) g.setLineDash([5, 3]);
      roundRect(g, r.x, r.y, r.w, r.h, 4);
      g.stroke();
      g.setLineDash([]);
      if (rowH >= 14 && r.w > 30) {
        g.fillStyle = '#0B0C0E';
        g.font = `800 ${Math.min(16, rowH - 5)}px Inter, sans-serif`;
        g.textBaseline = 'middle';
        g.fillText(noteName(n.pitch) + (moved ? ' ⇢' : ''), r.x + 5, r.y + r.h / 2 + 1, r.w - 8);
      }
    });
    // BEAT GRID pads on a tonal track show as notes on its pad note (dashed, PAD): they are edited on BEAT GRID
    if (!drums && part?.steps.length) {
      const regC = stepNoteFor(track);
      g.globalAlpha = 1;
      for (const st of part.steps) {
        const start = st.i / spb,
          x0 = xForBeat(start),
          x1 = xForBeat(start + 1 / spb);
        const r = { x: x0 + 0.5, y: yForPitch(regC) + 1, w: Math.max(4, x1 - x0 - 1), h: rowH - 2 };
        g.globalAlpha = 0.7;
        g.fillStyle = track.color;
        roundRect(g, r.x, r.y, r.w, r.h, 4);
        g.fill();
        g.globalAlpha = 1;
        g.strokeStyle = '#fff';
        g.lineWidth = 1.5;
        g.setLineDash([4, 3]);
        g.stroke();
        g.setLineDash([]);
        if (rowH >= 14 && r.w > 34) {
          g.fillStyle = '#0B0C0E';
          g.font = `800 ${Math.min(14, rowH - 5)}px Inter, sans-serif`;
          g.fillText(noteName(regC) + (r.w > 70 ? ' PAD' : ''), r.x + 4, r.y + r.h / 2 + 1);
        }
      }
    }
    const rb = drag.current?.mode === 'rubber' ? drag.current.rubber : undefined;
    if (rb) {
      g.fillStyle = 'rgba(255,255,255,0.12)';
      g.fillRect(rb.x, rb.y, rb.w, rb.h);
      g.strokeStyle = '#fff';
      g.lineWidth = 1.5;
      g.strokeRect(rb.x, rb.y, rb.w, rb.h);
    }
    {
      const x = xForBeat(cursorBeat);
      g.fillStyle = 'rgba(255,176,32,0.3)';
      g.fillRect(x - 3, na.y, 6, na.h);
      g.fillStyle = '#FFB020';
      g.fillRect(x - 1, na.y, 2, na.h);
    }
    g.restore();

    // keys
    g.save();
    g.beginPath();
    g.rect(0, na.y, KEYS, na.h);
    g.clip();
    for (let p = topPitch; p >= topPitch - rowsVisible && p >= 0; p--) {
      const y = yForPitch(p);
      const inKey = !allowed || allowed.has(p % 12);
      const isRoot = lockOn && !toneMode && p % 12 === root;
      g.globalAlpha = inKey ? 1 : 0.35;
      const kg = g.createLinearGradient(0, 0, KEYS, 0);
      kg.addColorStop(0, isBlack(p) ? '#050506' : '#C9CCD1');
      kg.addColorStop(1, isBlack(p) ? '#2A2C31' : '#FFFFFF');
      g.fillStyle = kg;
      g.fillRect(0, y, KEYS, rowH);
      g.globalAlpha = 1;
      g.fillStyle = '#9A9EA6';
      g.fillRect(0, y + rowH - 1, KEYS, 1);
      if (p % 12 === 0 || isRoot || rowH >= 28) {
        g.fillStyle = isBlack(p) ? '#E6E8EB' : '#111214';
        g.font = `800 ${Math.min(14, rowH - 4)}px Inter, sans-serif`;
        g.textAlign = 'right';
        g.textBaseline = 'middle';
        g.fillText(noteName(p), KEYS - 6, y + rowH / 2 + 1);
        g.textAlign = 'left';
      }
    }
    g.restore();

    // ruler
    g.fillStyle = '#121316';
    g.fillRect(0, 0, size.w, RULER);
    g.save();
    g.beginPath();
    g.rect(na.x, 0, na.w, RULER);
    g.clip();
    if (range.to > range.from) {
      g.fillStyle = 'rgba(47,91,255,0.55)';
      roundRect(g, xForBeat(range.from), 2, xForBeat(range.to) - xForBeat(range.from), RULER - 4, 4);
      g.fill();
    }
    const narrowBars = ppb * 4 < 70;
    g.fillStyle = '#fff';
    g.font = '800 15px Inter, sans-serif';
    g.textBaseline = 'middle';
    for (let bar = 0; bar < Math.ceil(blockBeats / 4 - 1e-6); bar++)
      if (!narrowBars || bar % 2 === 0)
        g.fillText(`${narrowBars ? '' : 'Bar '}${bar + 1}`, xForBeat(bar * 4) + 4, RULER / 2 + 1);
    {
      const x = xForBeat(cursorBeat);
      g.fillStyle = '#FFB020';
      g.beginPath();
      g.moveTo(x - 8, 0);
      g.lineTo(x + 8, 0);
      g.lineTo(x, 12);
      g.fill();
      g.fillRect(x - 1, 0, 2, RULER);
    }
    g.restore();

    // chord lane
    if (showLane) {
      const ly = RULER;
      g.fillStyle = '#C4C8CE';
      g.font = '800 12px Inter, sans-serif';
      g.textAlign = 'right';
      g.fillText('CHORDS', KEYS - 6, ly + LANE / 2);
      g.textAlign = 'left';
      g.save();
      g.beginPath();
      g.rect(na.x, ly, na.w, LANE);
      g.clip();
      (block.chords ?? []).forEach((c, i) => {
        const x0 = xForBeat(c.start),
          x1 = xForBeat(c.start + c.length);
        g.fillStyle = CHORD_COLOURS[i % 8]!;
        roundRect(g, x0, ly + 3, Math.max(8, x1 - x0 - 4), LANE - 6, 6);
        g.fill();
        g.fillStyle = '#0B0C0E';
        g.font = '800 16px Inter, sans-serif';
        g.fillText(c.name, x0 + 8, ly + LANE / 2 + 1, Math.max(8, x1 - x0 - 16));
      });
      g.restore();
    }

    // velocity lane
    if (showVel) {
      const vy = na.y + na.h;
      g.fillStyle = '#101113';
      g.fillRect(na.x, vy, na.w, VEL);
      g.fillStyle = 'rgba(255,255,255,0.2)';
      g.fillRect(na.x, vy, na.w, 1);
      g.fillStyle = '#C4C8CE';
      g.font = '800 12px Inter, sans-serif';
      g.textAlign = 'right';
      g.fillText('VELOCITY', KEYS - 6, vy + VEL / 2);
      g.textAlign = 'left';
      g.save();
      g.beginPath();
      g.rect(na.x, vy, na.w, VEL);
      g.clip();
      notes.forEach((n, i) => {
        const x = xForBeat(n.start),
          h = ((VEL - 12) * n.vel) / 127;
        g.fillStyle = sel.has(i) ? '#fff' : track.color;
        g.fillRect(x, vy + VEL - 4 - h, 3, h);
        g.beginPath();
        g.arc(x + 1.5, vy + VEL - 4 - h, 4.5, 0, Math.PI * 2);
        g.fill();
      });
      g.restore();
    }
  });

  // ---------- playhead (audio clock, no re-render) ----------
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const st = getEngine()?.status(),
        pl = playRef.current;
      if (pl) {
        const beat =
          st?.playing && st.mode === 'block' && st.songTick >= 0 ? (st.songTick / 960) % blockBeats : -1;
        const x = beat >= 0 ? na.x + (beat - scrollBeat) * ppb : -1;
        if (x >= na.x && x <= na.x + na.w) {
          pl.style.display = 'block';
          pl.style.left = `${x - 1}px`;
        } else pl.style.display = 'none';
        const mk = boxRef.current?.querySelector<HTMLElement>('.bg-posbar .play');
        if (mk) {
          mk.style.display = beat >= 0 ? '' : 'none';
          mk.style.left = `${(beat / Math.max(blockBeats, 1e-6)) * 100}%`;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [blockBeats, scrollBeat, ppb, na.x, na.w]);

  // ---------- pointer ----------
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pos = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect();
    const k = size.w / r.width;
    return { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k };
  };
  const minLen = grid || 1 / 32;
  const onDown = (e: RPE<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = pos(e);
    pointers.current.set(e.pointerId, p);
    // two fingers: drop what the first finger started, then scroll
    if (pointers.current.size === 2) {
      const d = drag.current;
      if (d?.began) {
        store.commit();
        if (d.mode === 'create') store.undo();
      }
      drag.current = { mode: 'scroll', x0: p.x, y0: p.y, beat0: scrollBeat, pitch0: topPitch, orig: [] };
      return;
    }
    if (pointers.current.size > 2) return;
    lastAudition.current = -1;
    const base = { x0: p.x, y0: p.y, beat0: beatForX(p.x), pitch0: pitchForY(p.y), orig: [] as Drag['orig'] };
    // ruler: place the cursor, drag to select a stretch
    if (p.y < RULER && p.x >= na.x) {
      const b = rulerBeat(p.x);
      setRange({ from: 0, to: 0 });
      setCursorBeat(b);
      drag.current = { ...base, mode: 'ruler', beat0: b };
      return;
    }
    if (p.x < KEYS && p.y >= na.y && p.y < na.y + na.h) {
      drag.current = { ...base, mode: 'keys' };
      audition(forced(pitchForY(p.y), 0));
      return;
    }
    if (showVel && p.y >= na.y + na.h && p.x >= na.x) {
      store.begin('Set note velocity');
      drag.current = { ...base, mode: 'vel', began: true, lastX: p.x };
      applyVelocity(p.x, p.x, p.y);
      return;
    }
    if (p.x < na.x || p.y < na.y || p.y >= na.y + na.h || p.x > na.x + na.w) return;
    const hit = noteAt(p.x, p.y);
    if (e.button === 2 && tool === 'slice') {
      // SLICE with the right button also drops the shorter piece (FL)
      if (hit >= 0)
        editNotes(
          `Slice note ${noteName(notes[hit]!.pitch)}`,
          (ns) => void sliceNoteTrim(ns, hit, snapBeat(base.beat0, false)),
        );
      setSel(new Set());
      return;
    }
    if (e.button === 2) {
      // Right-click deletes the note; right-click + drag erases along this one row (FL).
      store.begin('Erase notes');
      drag.current = { ...base, mode: 'erase', began: true, row: true };
      eraseAt(p.x, p.y);
      return;
    }
    if (tool === 'erase') {
      store.begin('Erase notes');
      drag.current = { ...base, mode: 'erase', began: true };
      eraseAt(p.x, p.y);
      return;
    }
    if (tool === 'slice') {
      if (hit >= 0) {
        const at = snapBeat(base.beat0, false);
        let ok = false;
        editNotes(`Slice note ${noteName(notes[hit]!.pitch)}`, (ns) => {
          ok = sliceNote(ns, hit, at);
        });
        if (!ok) say('Slice inside the note, away from its ends.');
        setSel(new Set());
      }
      return;
    }
    if (hit >= 0) {
      // Ctrl+tap adds to the selection; Shift (or the SHIFT latch) + drag moves copies, the originals stay (FL).
      const dup = e.shiftKey || shiftLatch.on;
      const add = (e.ctrlKey || e.metaKey) && !dup;
      const group = chordMode
        ? notes.flatMap((n, k) => (Math.abs(n.start - notes[hit]!.start) < 1e-6 ? [k] : []))
        : [hit];
      let s = sel;
      if (add) {
        s = new Set(sel);
        const allIn = group.every((k) => s.has(k));
        group.forEach((k) => (allIn ? s.delete(k) : s.add(k)));
      } else if (!group.every((k) => sel.has(k))) s = new Set(group);
      setSel(s);
      const n = notes[hit]!,
        r = noteRect(n);
      const edge = Math.max(6, Math.min(14, r.w / 3));
      const mode = p.x > r.x + r.w - edge ? 'resize' : p.x < r.x + edge && r.w > 18 ? 'resizeL' : 'move';
      const idx = mode === 'move' || s.size > 1 ? [...s].filter((k) => notes[k]) : [...group];
      for (const k of group) if (!idx.includes(k)) idx.push(k);
      const d: Drag = {
        ...base,
        mode,
        orig: idx.map((k) => ({ i: k, n: { ...notes[k]! } })),
        anchor: hit,
        hit,
        group,
        tapDelete: tool === 'draw' && !add && !dup,
        dup: dup && mode === 'move',
      };
      // a touch hold adds the note (or chord) to the selection instead
      if (e.pointerType === 'touch')
        d.longTimer = window.setTimeout(() => {
          if (drag.current !== d || d.began) return;
          d.tapDelete = false;
          setSel((old) => new Set([...old, ...group]));
          say('Added to the selection: hold more notes, then drag one to move them all.');
        }, 500);
      drag.current = d;
      audition(n.pitch, n.vel);
      return;
    }
    if (tool === 'select') {
      if (!(e.shiftKey || e.ctrlKey || e.metaKey)) setSel(new Set());
      drag.current = { ...base, mode: 'rubber', rubber: { x: p.x, y: p.y, w: 0, h: 0 } };
      return;
    }
    // DRAW: a new note at the grid line before the pointer, forced to the key
    const start = Math.max(0, Math.min(blockBeats - 1 / 32, snapBeat(base.beat0, true)));
    const len = Math.max(grid || 1 / 16, Math.min(lastLength, blockBeats - start));
    const pitch = forced(base.pitch0, start);
    store.begin(`Draw note ${noteName(pitch)}`);
    const k = notes.length;
    editNotes(
      `Draw note ${noteName(pitch)}`,
      (ns) =>
        void ns.push({
          pitch,
          start,
          length: len,
          vel: 100,
          ...(pitch !== base.pitch0 ? { forcedFrom: base.pitch0 } : {}),
        }),
    );
    setSel(new Set([k]));
    drag.current = {
      ...base,
      mode: 'create',
      began: true,
      orig: [{ i: k, n: { pitch, start, length: len, vel: 100 } }],
    };
    audition(pitch);
  };
  const onMove = (e: RPE<HTMLCanvasElement>) => {
    const p = pos(e);
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, p);
    const d = drag.current;
    if (!d) {
      hoverCursor(e.currentTarget, p);
      return;
    }
    switch (d.mode) {
      case 'scroll': {
        const pts = [...pointers.current.values()];
        const cx = pts.reduce((a, q) => a + q.x, 0) / pts.length,
          cy = pts.reduce((a, q) => a + q.y, 0) / pts.length;
        if (d.lastX === undefined) {
          d.lastX = cx;
          d.lastPitch = cy;
        }
        setScrollBeat(Math.max(0, Math.min(blockBeats - beatsVisible, scrollBeat - (cx - d.lastX) / ppb)));
        setTopPitch(
          Math.max(rowsVisible - 1, Math.min(127, topPitch + Math.round((cy - d.lastPitch!) / rowH))),
        );
        if (Math.abs(cy - d.lastPitch!) >= rowH) d.lastPitch = cy;
        d.lastX = cx;
        return;
      }
      case 'ruler': {
        const b = rulerBeat(p.x);
        const from = Math.min(d.beat0, b),
          to = Math.max(d.beat0, b);
        setRange({ from, to });
        setSel(new Set(notes.flatMap((n, i) => (n.start >= from - 1e-9 && n.start < to - 1e-9 ? [i] : []))));
        setCursorS(from);
        return;
      }
      case 'keys':
        audition(forced(pitchForY(p.y), 0));
        return;
      case 'vel':
        applyVelocity(d.lastX!, p.x, p.y);
        d.lastX = p.x;
        return;
      case 'erase':
        eraseAt(p.x, d.row ? d.y0 : p.y);
        return;
      case 'rubber':
        d.rubber = {
          x: Math.min(d.x0, p.x),
          y: Math.min(d.y0, p.y),
          w: Math.abs(p.x - d.x0),
          h: Math.abs(p.y - d.y0),
        };
        setTick((t) => t + 1);
        return;
      default:
        break;
    }
    const far = Math.hypot(p.x - d.x0, p.y - d.y0) > 3;
    if (!d.began) {
      if (!far) return;
      window.clearTimeout(d.longTimer);
      d.began = true;
      store.begin(
        d.mode === 'move'
          ? d.dup
            ? `Copy ${d.orig.length > 1 ? 'notes' : 'note'}`
            : d.orig.length > 1
              ? 'Move notes'
              : 'Move note'
          : d.orig.length > 1
            ? 'Change note lengths'
            : `Change ${noteName(d.orig[0]!.n.pitch)} length`,
      );
    }
    const beat = beatForX(p.x);
    if (d.mode === 'create') {
      const o = d.orig[0]!;
      const end = Math.min(blockBeats, snapBeat(beat, false));
      editNotes('length', (ns) => {
        const n = ns[o.i];
        if (n) n.length = Math.max(minLen, end - o.n.start);
      });
      return;
    }
    if (d.mode === 'resize' || d.mode === 'resizeL') {
      const single = d.orig.length === 1;
      const dB = grid ? quantizeTime(beat - d.beat0, grid) : beat - d.beat0;
      editNotes('length', (ns) =>
        d.orig.forEach((o) => {
          const n = ns[o.i];
          if (!n) return;
          const end0 = o.n.start + o.n.length;
          if (d.mode === 'resize') {
            const end = single && grid ? snapBeat(beat, false) : end0 + dB;
            n.length = Math.max(minLen, Math.min(blockBeats, end) - o.n.start);
          } else {
            const start = single && grid ? snapBeat(beat, false) : o.n.start + dB;
            n.start = Math.max(0, Math.min(end0 - minLen, start));
            n.length = end0 - n.start;
          }
        }),
      );
      return;
    }
    if (d.mode === 'move' && d.dup) {
      // first move of a Shift-drag: copies go on top of the originals, then they are what moves
      const at = notes.length,
        k = Math.max(
          0,
          d.orig.findIndex((o) => o.i === d.anchor),
        );
      editNotes('copy', (ns) => d.orig.forEach((o) => void ns.push({ ...o.n })));
      d.orig = d.orig.map((o, j) => ({ i: at + j, n: o.n }));
      d.anchor = at + k;
      d.dup = false;
      setSel(new Set(d.orig.map((o) => o.i)));
    }
    if (d.mode === 'move') {
      const anchor = d.orig.find((o) => o.i === d.anchor) ?? d.orig[0]!;
      let dBeat = snapBeat(anchor.n.start + (beat - d.beat0), false) - anchor.n.start;
      const dPitch = pitchForY(p.y) - d.pitch0;
      const minStart = Math.min(...d.orig.map((o) => o.n.start)),
        minP = Math.min(...d.orig.map((o) => o.n.pitch)),
        maxP = Math.max(...d.orig.map((o) => o.n.pitch));
      dBeat = Math.max(-minStart, Math.min(blockBeats - 1 / 32 - anchor.n.start, dBeat));
      const dp = Math.max(-minP, Math.min(127 - maxP, dPitch));
      editNotes('move', (ns, song2) =>
        d.orig.forEach((o) => {
          const n = ns[o.i];
          if (!n) return;
          n.start = o.n.start + dBeat;
          const raw = o.n.pitch + dp;
          n.pitch = drums ? raw : forcePitch(song2, song2.blocks[bi]!, raw, n.start); // moved notes stay in key
          if (dp !== 0 && n.forcedFrom !== undefined) delete n.forcedFrom;
          if (dp !== 0 && n.forced) delete n.forced;
        }),
      );
      audition(anchor.n.pitch + dp, anchor.n.vel);
    }
  };
  const onUp = (e: RPE<HTMLCanvasElement>) => {
    pointers.current.delete(e.pointerId);
    const d = drag.current;
    if (!d || (d.mode === 'scroll' && pointers.current.size)) return;
    drag.current = null;
    window.clearTimeout(d.longTimer);
    if (d.mode === 'scroll') return;
    if (
      (d.mode === 'move' || d.mode === 'resize' || d.mode === 'resizeL') &&
      d.tapDelete &&
      !d.began &&
      d.hit !== undefined
    ) {
      // DRAW: a tap on a note (no drag) deletes it, like a lit BEAT GRID pad (CHORD MODE: the whole chord)
      const gone = [...(d.group ?? [d.hit])].sort((x, y) => y - x);
      const label =
        gone.length > 1
          ? `Delete chord (${gone.length} notes)`
          : `Delete note ${noteName(notes[d.hit]?.pitch ?? 60)}`;
      editNotes(label, (ns) => gone.forEach((k) => void ns.splice(k, 1)));
      setSel(new Set());
      return;
    }
    if (d.mode === 'ruler') {
      setSel((s) => {
        if (range.to > range.from || s.size)
          say(
            `${s.size} notes selected (royal blue). Ctrl+C copies, then tap the ruler where they go and Ctrl+V.`,
          );
        return s;
      });
      return;
    }
    if (d.mode === 'rubber' && d.rubber) {
      const r = d.rubber;
      const s = new Set(sel);
      notes.forEach((n, i) => {
        const q = noteRect(n);
        if (q.x < r.x + r.w && q.x + q.w > r.x && q.y < r.y + r.h && q.y + q.h > r.y) s.add(i);
      });
      setSel(s);
      say(`${s.size} ${s.size === 1 ? 'note' : 'notes'} selected.`);
      return;
    }
    if (d.began) {
      store.commit();
      if (d.mode === 'create' || d.mode === 'resize' || d.mode === 'resizeL') {
        const n = store.get().blocks[bi]?.parts.find((x) => x.trackId === track.id)?.notes[d.orig[0]!.i];
        if (n) setLastLength(n.length);
      }
    }
  };
  const hoverCursor = (el: HTMLCanvasElement, p: { x: number; y: number }) => {
    let c = 'default';
    if (p.y < RULER) c = 'pointer';
    else if (p.x >= na.x && p.y >= na.y && p.y < na.y + na.h) {
      c =
        tool === 'erase'
          ? 'not-allowed'
          : tool === 'select'
            ? 'default'
            : tool === 'slice'
              ? 'col-resize'
              : 'crosshair';
      const k = noteAt(p.x, p.y);
      if (k >= 0 && (tool === 'draw' || tool === 'select')) {
        const r = noteRect(notes[k]!);
        const edge = Math.max(6, Math.min(14, r.w / 3));
        c = p.x > r.x + r.w - edge || (p.x < r.x + edge && r.w > 18) ? 'ew-resize' : 'grab';
      }
    } else if (showVel && p.y >= na.y + na.h) c = 'ns-resize';
    el.style.cursor = c;
  };
  const eraseAt = (x: number, y: number) => {
    const k = noteAt(x, y);
    if (k < 0) return;
    editNotes('Erase notes', (ns) => void ns.splice(k, 1));
    setSel(new Set());
  };
  const applyVelocity = (xFrom: number, xTo: number, y: number) => {
    const vy = na.y + na.h;
    const vel = Math.max(1, Math.min(127, Math.round((127 * (vy + VEL - 4 - y)) / (VEL - 12))));
    const lo = Math.min(xFrom, xTo) - 5,
      hi = Math.max(xFrom, xTo) + 5;
    editNotes('Set note velocity', (ns) =>
      ns.forEach((n, i) => {
        if (sel.size && !sel.has(i)) return;
        const x = xForBeat(n.start);
        if (x >= lo && x <= hi) n.vel = vel;
      }),
    );
  };

  // ---------- wheel: scroll keys; Shift = row size; Ctrl = bars across; Alt / sideways = along the bars ----------
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.ctrlKey)
        setGridZoomPref(Math.max(0, Math.min(ZOOM_BARS.length - 1, gridZoom + (e.deltaY > 0 ? 1 : -1))));
      else if (e.shiftKey && e.deltaY) setRowSize(rowSize + (e.deltaY < 0 ? 1 : -1));
      else if (e.altKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        const dd = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        setScrollBeat(
          Math.max(0, Math.min(blockBeats - beatsVisible, scrollBeat + Math.sign(dd) * beatsVisible * 0.25)),
        );
      } else
        setTopPitch(
          Math.max(
            rowsVisible - 1,
            Math.min(127, topPitch - Math.sign(e.deltaY) * Math.max(1, Math.round(Math.abs(e.deltaY) / 33))),
          ),
        );
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  });
  const setRowSize = (r: number) => {
    r = Math.max(0, Math.min(ROW_SIZES.length - 1, r));
    if (r === rowSize) return;
    const mid = topPitch - rowsVisible / 2;
    setRowSizePref(r);
    const rows = Math.max(1, Math.floor(na.h / ROW_SIZES[r]!));
    setTopPitch(Math.max(rows - 1, Math.min(127, Math.round(mid + rows / 2))));
  };

  // ---------- commands ----------
  const all = () => notes.map((_, i) => i);
  const quantizeCmd = () => {
    if (!grid) {
      say('Pick a SNAP value first (QUANTIZE snaps to it).');
      return false;
    }
    const idx = sel.size ? [...sel] : all();
    if (!idx.length) {
      say('No notes to quantize.');
      return false;
    }
    let moved = 0;
    editNotes(`Quantize ${snap} (${idx.length} notes)`, (ns) => {
      moved = quantizeNotes(idx.map((i) => ns[i]!).filter(Boolean), grid, strength / 100);
    });
    say(`Quantized to ${snap}: ${moved} ${moved === 1 ? 'note' : 'notes'} moved.`);
    return true;
  };
  const randomVelCmd = () => {
    const idx = sel.size ? [...sel] : all();
    if (!idx.length) return say('No notes to change.');
    editNotes(`Randomize velocity (${idx.length} notes)`, (ns) =>
      randomizeVelocity(ns, idx, 12, Date.now() | 0),
    );
    say(`${idx.length} ${idx.length === 1 ? 'note' : 'notes'}: velocities spread up to ±12. Ctrl+Z undoes.`);
  };
  const deleteSelected = () => {
    if (!sel.size) {
      say('Select notes first (Select tool, or Ctrl+A).');
      return false;
    }
    editNotes(`Delete ${sel.size} ${sel.size === 1 ? 'note' : 'notes'}`, (ns) => {
      for (const i of [...sel].sort((a, b) => b - a)) ns.splice(i, 1);
    });
    setSel(new Set());
    return true;
  };
  const selectAll = () => {
    setSel(new Set(all()));
    setRange({ from: 0, to: blockBeats });
    say(`${notes.length} notes selected (royal blue). Ctrl+C copies, then tap the ruler and Ctrl+V pastes.`);
  };
  const duplicateSel = () => {
    if (!sel.size) return say('Select notes first.');
    let made: number[] = [];
    store.edit(`Duplicate notes (${sel.size})`, (d) => {
      made = duplicateNotes(d as Song, bi, track.id, [...sel], grid);
    });
    setSel(new Set(made));
  };
  const copySel = () => {
    if (!sel.size) {
      say('Select notes first: Ctrl+A, drag along the ruler, or the Select tool.');
      return false;
    }
    let from = range.from,
      to = range.to;
    const picked = [...sel].map((i) => notes[i]!).filter(Boolean);
    if (to <= from) {
      const lo = Math.min(...picked.map((n) => n.start)),
        hi = Math.max(...picked.map((n) => n.start + n.length));
      from = Math.floor(lo / 4 + 1e-9) * 4;
      to = Math.max(from + 4, Math.ceil(hi / 4 - 1e-9) * 4);
    }
    clipboard = copyNotes(picked, from, to);
    say(
      `Copied ${picked.length} notes (${+((to - from) / 4).toFixed(2)} bars). Tap the ruler where they go (the end is fine), then Ctrl+V.`,
    );
    return true;
  };
  const cutSel = () => {
    if (!copySel()) return;
    deleteSelected();
  };
  const paste = () => {
    if (!clipboard) return say('Nothing copied yet: select notes and Ctrl+C first.');
    const clip = clipboard;
    let res = { made: [] as number[], next: cursorBeat };
    store.edit(`Paste ${clip.notes.length} notes at bar ${Math.floor(cursorBeat / 4) + 1}`, (d) => {
      res = pasteNotes(d as Song, bi, track.id, clip, cursorBeat);
    });
    setSel(new Set(res.made));
    setRange({ from: 0, to: 0 });
    setCursorBeat(res.next);
    say('Pasted. The cursor moved to the end, so Ctrl+V again repeats it.');
  };
  const transpose = (semis: number) => {
    if (!transposeAll && drums)
      return say('Drum tracks are never transposed. Pick a pitched track, or use Transpose All.');
    const amount = `${semis > 0 ? '+' : ''}${semis}`;
    store.edit(transposeAll ? `Transpose All ${amount}` : `Transpose ${track.name} ${amount}`, (d) =>
      transposeNotes(d as Song, bi, transposeAll ? null : track.id, semis),
    );
  };
  const setFtk = (label: string, fn: (x: Song['forceToKey']) => void) => {
    let moved = 0;
    store.edit(label, (d) => {
      fn(d.forceToKey);
      moved = applyForceToKey(d as Song);
    });
    if (moved)
      say(
        `${moved} ${moved === 1 ? 'note' : 'notes'} moved into the key (dashed outline). Ctrl+Z undoes it.`,
      );
  };
  const placeChords = () => {
    const start = nextChordBeat(block, track.id);
    if (start >= 64) return say('This Pattern is full (16 bars): make a new Pattern for more chords.');
    let r = { placed: [] as string[], unknown: [] as string[] };
    store.edit(`Place chords on ${track.name}`, (d) => {
      r = placeChordsAt(d as Song, bi, track.id, chordText, chordBeats, start);
    });
    if (!r.placed.length) return say('No chords to place. Type chords like F-Dm-Am7-Asus4-.');
    say(
      `Placed ${r.placed.length} ${r.placed.length === 1 ? 'chord' : 'chords'} on ${track.name}${r.unknown.length ? ` (${r.unknown.length} unknown skipped, shown in orange).` : '.'}`,
    );
    centreOn(64);
    (document.activeElement as HTMLElement | null)?.blur();
  };
  const addChord = (name: string) => {
    let t = chordText.trimEnd();
    if (t && !t.endsWith('-')) t += '-';
    setChordText(`${t}${name}-`);
  };
  const removeLastChord = () => {
    const p = splitChords(chordText);
    p.pop();
    setChordText(p.length ? `${p.join('-')}-` : '');
  };
  const a = arpOf(track);
  const setArp = <K extends keyof ArpSettings>(k: K, v: ArpSettings[K], label: string) =>
    store.edit(`${label} on ${track.name}`, (d) => {
      const x = d.tracks[ti]!;
      x.arp = { ...arpOf(x), [k]: v };
    });
  const stepArp = (which: number, dd: number) => {
    if (which === 0) {
      const m = (a.mode + dd + ARP_MODES.length) % ARP_MODES.length;
      setArp('mode', m, `Arp mode ${ARP_MODES[m]}`);
    } else if (which === 1) {
      const r = Math.max(0, Math.min(ARP_RATES.length - 1, a.rate + dd));
      setArp('rate', r, `Arp rate ${ARP_RATES[r]}`);
    } else if (which === 2) {
      const o = Math.max(1, Math.min(4, a.octaves + dd));
      setArp('octaves', o, `Arp octaves ${o}`);
    } else {
      const gt = Math.max(10, Math.min(100, a.gate + dd * 10));
      setArp('gate', gt, `Arp gate ${gt}%`);
    }
  };
  const stepGroove = (what: 'swing' | 'human', dd: number) => {
    const v = Math.max(0, Math.min(100, track.groove[what] + dd));
    store.edit(`Set ${track.name} ${what === 'swing' ? 'swing' : 'Human Feel'} ${v}%`, (d) => {
      d.tracks[ti]!.groove[what] = v;
    });
  };
  const setBars = (bars: number) => {
    bars = Math.max(1, Math.min(MAX_PATTERN_BARS, bars));
    const now = Math.ceil(blockBeats / 4 - 1e-6);
    if (bars === now) return;
    store.edit(`Set ${block.name} to ${bars} ${bars === 1 ? 'bar' : 'bars'}`, (d) =>
      setPatternBars(d as Song, bi, bars),
    );
    say(`${block.name} is now ${bars} ${bars === 1 ? 'bar' : 'bars'} long.`);
  };
  const addTrack = (el: Element) => {
    const n = song.tracks.length + 1;
    let id = '';
    store.edit(`Add Track ${n}`, (d) => {
      id = uniqueId(
        't',
        d.tracks.map((t) => t.id),
      );
      d.tracks.push(
        makeTrack(id, `Track ${n}`, CHORD_COLOURS[n % 8]!, { type: 'gm', id: 'gm', program: 1 }, true),
      );
    });
    setPianoTrack(id);
    void el;
    openSoundPicker(id);
  };
  const trackMenu = (el: Element) =>
    openMenu(
      el,
      song.tracks.map((t): MenuItem => {
        const count = block.parts.find((p) => p.trackId === t.id)?.notes.length ?? 0;
        return {
          label: `${t.name}${isDrumTrack(t) ? '  (drums)' : ''}${count ? `  - ${count} notes` : ''}`,
          checked: t.id === track.id,
          action: () => setPianoTrack(t.id),
        };
      }),
    );

  useScreenActions(
    {
      copy: sel.size ? () => void copySel() : undefined,
      paste: clipboard ? paste : undefined,
      duplicate: sel.size ? duplicateSel : undefined,
      delete: sel.size ? () => void deleteSelected() : undefined,
      quantize: grid ? () => void quantizeCmd() : undefined,
      selectAll,
    },
    [sel, notes, grid, snap, strength, track.id, bi, cursorBeat, range],
  );
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)) return;
      if (document.querySelector('.sp-back, .pl-menu')) return;
      const k = e.key.toLowerCase(),
        ctrl = e.ctrlKey || e.metaKey;
      if (e.altKey && !ctrl && /^[1-8]$/.test(e.key) && !panel) {
        e.preventDefault();
        return setView(Number(e.key) - 1);
      }
      if (e.altKey && !ctrl && k === 'r') {
        e.preventDefault();
        return randomVelCmd();
      }
      if (!ctrl && !e.altKey && !e.shiftKey) {
        const t = TOOLS.find((x) => x[2] === k);
        if (t) return setTool(t[0]);
      }
      if (k === 'delete' || k === 'backspace') {
        if (sel.size) {
          e.preventDefault();
          deleteSelected();
        }
        return;
      }
      if (e.key === 'Escape') {
        setSel(new Set());
        setRange({ from: 0, to: 0 });
        return;
      }
      const cmd: Record<string, () => unknown> = {
        a: selectAll,
        q: quantizeCmd,
        d: duplicateSel,
        b: duplicateSel,
        c: copySel,
        x: cutSel,
        v: paste,
      };
      if (ctrl && cmd[k]) {
        e.preventDefault();
        cmd[k]!();
        return;
      }
      if (sel.size && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && (e.shiftKey || ctrl)) {
        e.preventDefault();
        const dd = (e.key === 'ArrowUp' ? 1 : -1) * (ctrl ? 12 : 1);
        editNotes(`Transpose ${dd > 0 ? '+' : ''}${dd}`, (ns) =>
          sel.forEach((i) => {
            const n = ns[i];
            if (n) n.pitch = Math.max(0, Math.min(127, n.pitch + dd));
          }),
        );
        return;
      }
      if (sel.size && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !ctrl) {
        e.preventDefault();
        const dd = (e.key === 'ArrowRight' ? 1 : -1) * (grid || 0.25);
        editNotes('Nudge notes', (ns) =>
          sel.forEach((i) => {
            const n = ns[i];
            if (n) n.start = Math.max(0, Math.min(blockBeats - n.length, n.start + dd));
          }),
        );
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ---------- WHAT CHORD NEXT? chips after the last chord on the lane ----------
  const lane = [...(block.chords ?? [])].sort((x, y) => x.start - y.start);
  const lastChord = lane[lane.length - 1];
  const addNextChord = (name: string) => {
    if (drums) return say('Pick a pitched track for chords.');
    const start = lastChord ? lastChord.start + lastChord.length : nextChordBeat(block, track.id);
    if (start >= 64) return say('This Pattern is full (16 bars): make a new Pattern for more chords.');
    store.edit(`Add ${name} after ${lastChord?.name ?? 'the start'}`, (d) => {
      placeChordsAt(d as Song, bi, track.id, name, chordBeats, start);
    });
    say(`${name} added after ${lastChord?.name}. NEXT? offers what could follow it.`);
  };
  let nextChips: ReactNode = null;
  if (lastChord && lastChord.start + lastChord.length < 64 - 1e-6) {
    const picks = nextChords(song.notebook.key, lastChord.name);
    const chipsW = 70 + picks.length * 66;
    const nameEnd = xForBeat(lastChord.start) + 16 + lastChord.name.length * 11; // keep the last chord's name readable
    const x = Math.max(
      na.x + 2,
      nameEnd,
      Math.min(na.x + na.w - chipsW - 4, xForBeat(lastChord.start + lastChord.length) + 4),
    );
    nextChips = (
      <div
        className="pgr-next"
        style={{ left: x, top: RULER + 3, height: LANE - 6 }}
        role="group"
        aria-label="What chord next?"
      >
        <span>NEXT?</span>
        {picks.map((c) => (
          <button
            key={c}
            onClick={() => addNextChord(c)}
            data-hint={`WHAT CHORD NEXT? ${c} often follows ${lastChord.name} in ${keyName(song.notebook.key)}. Tap to add it.`}
          >
            {c}
          </button>
        ))}
      </div>
    );
  }

  // ---------- render ----------
  const f = song.forceToKey;
  const lockRoot = f.useSongKey ? song.notebook.key.root : f.root;
  const chordTones = f.scale === 'chordTones';
  const chips = splitChords(chordText).map((t) => ({ t, c: parseChord(t) }));
  const bars = Math.ceil(blockBeats / 4 - 1e-6);
  const firstBar = Math.floor(scrollBeat / 4 + 1e-6) + 1,
    lastBar = Math.min(bars, Math.ceil((scrollBeat + beatsVisible) / 4 - 1e-6));
  const tTotal = transposeTotal(song, bi, transposeAll ? null : track.id);
  const keyHint =
    f.scale === 'chordTones'
      ? 'Only notes of the chord playing at that moment are allowed (green lanes). Turn on 2nd, 6th or 7th to allow those too.'
      : f.scale === 'chromatic'
        ? `${NOTE_NAMES[lockRoot]} Chromatic: every note allowed (default).`
        : `${NOTE_NAMES[lockRoot]} ${SCALES.find((x) => x[0] === f.scale)?.[1]}: out-of-key rows are shaded; notes move to the nearest note in key (dashed outline = moved, Ctrl+Z undoes).`;
  const foldBtn = (i: number) => (
    <ChromeButton
      className={`pgr-fold${folded(i) ? ' on' : ''}`}
      on={folded(i)}
      onClick={() => setFolds(folds ^ (1 << i))}
      data-hint={`Tap to fold or open ${FOLDS[i]}. Folded sections give the grid more room.`}
    >
      {folded(i) ? '▸' : '▾'} {FOLDS[i]}
    </ChromeButton>
  );
  const stepper = (
    name: string,
    value: string | number,
    down: () => void,
    up: () => void,
    label?: string,
    w?: number,
  ) => (
    <span className="bg-stepper">
      <ChromeButton className="small" aria-label={`${name} down`} onClick={down}>
        {minus}
      </ChromeButton>
      <span style={{ width: w }} className="pgr-lcdw">
        <Lcd label={label} value={value} size={16} />
      </span>
      <ChromeButton className="small" aria-label={`${name} up`} onClick={up}>
        +
      </ChromeButton>
    </span>
  );

  return (
    <div className={`pgr${touch ? ' touch' : ''}${panel ? ' panel' : ''}`}>
      {!panel && (
        <div className="bg-top">
          {!screenFolds.top && (
            <div className="bg-views" role="radiogroup" aria-label="View">
              {PIANO_VIEWS.map((v, i) => (
                <ChromeButton
                  key={v}
                  className="view"
                  on={view === i}
                  onClick={() => setView(i)}
                  data-hint={`VIEW ${i + 1}: ${v} (Alt+${i + 1}).`}
                >
                  {i + 1} {v}
                </ChromeButton>
              ))}
            </div>
          )}
          <FoldButtons
            f={screenFolds}
            top="everything above the notes (the views, INSTRUMENT, SHOWING, ZOOM, the EDIT to ARP rows; Alt+1 to Alt+8 still switch views)"
            bottom="everything below the notes (+ TRACK, RANDOMIZE VELOCITY, CHORD MODE, GHOSTS)"
          />
        </div>
      )}

      {/* header: INSTRUMENT, the track's volume / E / M / S / ⋯, then SHOWING, ZOOM, ROWS, LENGTH */}
      {!panel && !screenFolds.top && (
        <div className="pgr-head">
          <button
            className="pl-lcd bg-lcd lcd-btn pgr-inst"
            onClick={(e) => trackMenu(e.currentTarget)}
            aria-label="Instrument"
            data-hint="The track you are drawing on. Tap to pick another track."
          >
            <span className="pl-lcd-l">INSTRUMENT ▾</span>
            <span className="pl-lcd-v" style={{ fontSize: 17 }}>
              {track.name} · {instrumentLabel(track.instrument, manifest)}
            </span>
          </button>
          <span className="pgr-tbtns" style={{ '--btn': '28px', '--btnw': '22px' } as CSSProperties}>
            <VolKnob t={track} size={34} say={say} />
            <TrackButtons t={track} bypass={song.console.fxBypassAll === true} say={say} />
          </span>
          <span className="pgr-right">
            <span className="bg-stepper" data-hint="Show the bars before / the next bars.">
              <ChromeButton
                className="small"
                aria-label="Previous bars"
                disabled={scrollBeat <= 1e-6}
                onClick={() => setScrollBeat(Math.max(0, scrollBeat - beatsVisible))}
              >
                ◀
              </ChromeButton>
              <Lcd
                label="SHOWING"
                size={16}
                value={`${firstBar >= lastBar ? `BAR ${firstBar}` : `BARS ${firstBar}-${lastBar}`} / ${bars}`}
              />
              <ChromeButton
                className="small"
                aria-label="Next bars"
                disabled={scrollBeat + beatsVisible >= blockBeats - 1e-6}
                onClick={() => setScrollBeat(Math.min(blockBeats - beatsVisible, scrollBeat + beatsVisible))}
              >
                ▶
              </ChromeButton>
            </span>
            <span
              className="bg-stepper"
              data-hint={withKey(
                'ZOOM out: more bars across the screen (up to 16); Shift+wheel makes the notes bigger or smaller.',
                'zoomWheel',
              )}
            >
              <ChromeButton
                className="small"
                aria-label="More bars across"
                disabled={gridZoom >= ZOOM_BARS.length - 1 || beatsVisible >= blockBeats - 1e-6}
                onClick={() => setGridZoomPref(gridZoom + 1)}
              >
                {minus}
              </ChromeButton>
              <Lcd label="ZOOM" size={16} value={barsText(beatsVisible / 4)} />
              <ChromeButton
                className="small"
                aria-label="Fewer bars across"
                disabled={gridZoom <= 0}
                onClick={() => setGridZoomPref(gridZoom - 1)}
              >
                +
              </ChromeButton>
            </span>
            <span
              className="bg-stepper"
              data-hint="ROWS: smaller rows show more notes; bigger rows are easier to hit with a finger."
            >
              <ChromeButton
                className="small"
                aria-label="Smaller rows"
                disabled={rowSize <= 0}
                onClick={() => setRowSize(rowSize - 1)}
              >
                {minus}
              </ChromeButton>
              <Lcd label="ROWS" size={16} value={`${rowH} px`} />
              <ChromeButton
                className="small"
                aria-label="Bigger rows"
                disabled={rowSize >= ROW_SIZES.length - 1}
                onClick={() => setRowSize(rowSize + 1)}
              >
                +
              </ChromeButton>
            </span>
            <span className="bg-stepper">
              <ChromeButton
                className="small"
                aria-label="Pattern one bar shorter"
                disabled={bars <= 1}
                onClick={() => setBars(bars - 1)}
              >
                {minus}
              </ChromeButton>
              <button
                className="pl-lcd bg-lcd lcd-btn"
                aria-label="Pattern length"
                data-hint="Pattern length in bars. Tap to pick 1 to 16 bars."
                onClick={(e) =>
                  openMenu(
                    e.currentTarget,
                    [1, 2, 3, 4, 6, 8, 12, 16].map((b) => ({
                      label: `${b} ${b === 1 ? 'BAR' : 'BARS'}`,
                      checked: b === bars,
                      action: () => setBars(b),
                    })),
                  )
                }
              >
                <span className="pl-lcd-l">LENGTH ▾</span>
                <span className="pl-lcd-v" style={{ fontSize: 16 }}>
                  {barsText(bars)}
                </span>
              </button>
              <ChromeButton
                className="small"
                aria-label="Pattern one bar longer"
                disabled={bars >= MAX_PATTERN_BARS}
                onClick={() => setBars(bars + 1)}
              >
                +
              </ChromeButton>
            </span>
          </span>
        </div>
      )}

      {/* the sections; folded ones line up side by side in one row (John 2026-12-12) */}
      {!screenFolds.top && (
        <div className="pgr-secs">
          {/* EDIT: tools | SNAP | QUANTIZE + strength | SWING | HUMAN FEEL */}
          {showEdit && (
            <div className={`pgr-sec${folded(0) ? ' folded' : ''}`}>
              {foldBtn(0)}
              {!folded(0) && (
                <>
                  <span className="pgr-grp" role="radiogroup" aria-label="Tool">
                    {TOOLS.map(([t, label, , hint]) => (
                      <ChromeButton key={t} on={tool === t} onClick={() => setTool(t)} data-hint={hint}>
                        {label}
                      </ChromeButton>
                    ))}
                  </span>
                  <button
                    className="pl-lcd bg-lcd lcd-btn pgr-snap"
                    aria-label="Snap"
                    data-hint="SNAP: where notes land (Off, Bar, Beat, 1/4, 1/8, 1/16 and triplets; triplet lines are teal)."
                    onClick={(e) =>
                      openMenu(
                        e.currentTarget,
                        SNAP_VALUES.map((s) => ({ label: s, checked: s === snap, action: () => setSnap(s) })),
                      )
                    }
                  >
                    <span className="pl-lcd-l">SNAP ▾</span>
                    <span className="pl-lcd-v" style={{ fontSize: 16 }}>
                      {snap}
                    </span>
                  </button>
                  <ChromeButton
                    className="go"
                    onClick={() => void quantizeCmd()}
                    data-hint={withKey(
                      'QUANTIZE: snap the selected notes (or all) to the grid, by the strength.',
                      'quantize',
                    )}
                  >
                    QUANTIZE
                  </ChromeButton>
                  {stepper(
                    'Quantize strength',
                    `${strength}%`,
                    () => setStrength(Math.max(10, strength - 10)),
                    () => setStrength(Math.min(100, strength + 10)),
                  )}
                  <ToggleChip
                    label="Swing"
                    tone="feel"
                    on={track.groove.swingOn}
                    hint="SWING: delays every second 16th for a laid-back groove (same as BEAT GRID)."
                    onToggle={() =>
                      store.edit(`Turn ${track.name} swing ${track.groove.swingOn ? 'off' : 'on'}`, (d) => {
                        d.tracks[ti]!.groove.swingOn = !d.tracks[ti]!.groove.swingOn;
                      })
                    }
                  />
                  {stepper(
                    'Swing',
                    `${track.groove.swing}%`,
                    () => stepGroove('swing', -5),
                    () => stepGroove('swing', 5),
                  )}
                  <ToggleChip
                    label="Human Feel"
                    tone="feel"
                    on={track.groove.humanOn}
                    hint="HUMAN FEEL: small random timing and velocity changes, like a real player."
                    onToggle={() =>
                      store.edit(
                        `Turn ${track.name} Human Feel ${track.groove.humanOn ? 'off' : 'on'}`,
                        (d) => {
                          d.tracks[ti]!.groove.humanOn = !d.tracks[ti]!.groove.humanOn;
                        },
                      )
                    }
                  />
                  {stepper(
                    'Human Feel',
                    `${track.groove.human}%`,
                    () => stepGroove('human', -5),
                    () => stepGroove('human', 5),
                  )}
                </>
              )}
            </div>
          )}

          {/* KEY: ROOT | scales | also allow | NOTES KEY */}
          {showKey && (
            <div
              className={`pgr-sec${folded(2) ? ' folded' : ''}`}
              data-hint={
                keyHint + (f.useSongKey ? ' Root from the NOTES key.' : '') + ' Drums are never forced.'
              }
            >
              {foldBtn(2)}
              {!folded(2) && (
                <>
                  <button
                    className="pl-lcd bg-lcd lcd-btn"
                    aria-label="Force to Key root"
                    data-hint="FORCE TO KEY root note. Notes move to the nearest note of this key and scale."
                    onClick={(e) =>
                      openMenu(
                        e.currentTarget,
                        NOTE_NAMES.map((n, i) => ({
                          label: n,
                          checked: i === lockRoot,
                          action: () =>
                            setFtk(`Force to Key root ${n}`, (x) => {
                              x.root = i;
                              x.useSongKey = false;
                            }),
                        })),
                      )
                    }
                  >
                    <span className="pl-lcd-l">ROOT ▾</span>
                    <span className="pl-lcd-v" style={{ fontSize: 16 }}>
                      {NOTE_NAMES[lockRoot]}
                    </span>
                  </button>
                  <span className="pgr-grp" role="radiogroup" aria-label="Force to Key scale">
                    {SCALES.map(([v, l]) => (
                      <ChromeButton
                        key={v}
                        on={f.scale === v}
                        onClick={() => setFtk(`Force to Key ${l}`, (x) => void (x.scale = v))}
                      >
                        {l}
                      </ChromeButton>
                    ))}
                  </span>
                  {chordTones && (
                    <span className="pgr-grp">
                      {(['allow2', 'allow6', 'allow7'] as const).map((k, i) => (
                        <ChromeButton
                          key={k}
                          on={f[k]}
                          data-hint={`Chord Tones: also allow the ${['2nd', '6th', '7th'][i]}.`}
                          onClick={() =>
                            setFtk(`Allow ${['2nd', '6th', '7th'][i]}`, (x) => void (x[k] = !x[k]))
                          }
                        >
                          {['2nd', '6th', '7th'][i]}
                        </ChromeButton>
                      ))}
                    </span>
                  )}
                  <ChromeButton
                    on={f.useSongKey}
                    data-hint={`Use the song key from NOTES (${keyName(song.notebook.key)}) as the root.`}
                    onClick={() =>
                      setFtk('Force to Key follows the NOTES key', (x) => void (x.useSongKey = true))
                    }
                  >
                    NOTES KEY
                  </ChromeButton>
                </>
              )}
            </div>
          )}

          {/* CHORDS: type them | each chord | PLACE, then the parsed chips */}
          {showChords && (
            <div className={`pgr-sec chords${folded(3) ? ' folded' : ''}`}>
              {foldBtn(3)}
              {!folded(3) && (
                <>
                  <input
                    className="input pgr-chordin"
                    value={chordText}
                    placeholder="e.g. F-Dm-Am7-Asus4-"
                    aria-label="Chords to place"
                    data-hint="Type chords like F-Dm-Am7-Asus4- (separate with - space , or |). Enter places them."
                    onChange={(e) => setChordText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') placeChords();
                      if (e.key === 'Escape') e.currentTarget.blur();
                    }}
                  />
                  <span className="pgr-grp" role="radiogroup" aria-label="Each chord">
                    {CHORD_EACH.map(([b, l]) => (
                      <ChromeButton
                        key={b}
                        on={chordBeats === b}
                        onClick={() => setChordBeats(b)}
                        data-hint="Each chord lasts this long."
                      >
                        {l}
                      </ChromeButton>
                    ))}
                  </span>
                  <ChromeButton
                    className="go"
                    onClick={placeChords}
                    data-hint="PLACE: write the chords' notes onto this track and their names onto the chord lane."
                  >
                    PLACE CHORDS
                  </ChromeButton>
                </>
              )}
            </div>
          )}
          {showChords && !folded(3) && chips.length > 0 && (
            <div className="pgr-chips">
              {chips.map(({ t, c }, i) => (
                <span key={i} className={`pgr-chip${c ? '' : ' bad'}`}>
                  {c ? `${t} = ${c.pitches.map((p) => NOTE_NAMES[p % 12]).join(' ')}` : `${t} ?`}
                </span>
              ))}
            </div>
          )}
          {showBuilder && !folded(3) && (
            <>
              <div className="pgr-sec">
                <span className="pgr-label">BUILD CHORD</span>
                <span className="pgr-grp">
                  {NOTE_NAMES.map((n, i) => (
                    <ChromeButton
                      key={n}
                      className="small"
                      on={builderRoot === i}
                      onClick={() => setBuilderRoot(i)}
                      data-hint={`Chord builder: root ${n}.`}
                    >
                      {n}
                    </ChromeButton>
                  ))}
                </span>
              </div>
              <div className="pgr-sec">
                <span className="pgr-label" />
                <span className="pgr-grp">
                  {B_TYPES.map((t) => (
                    <ChromeButton
                      key={t || 'maj'}
                      className="small"
                      onClick={() => addChord(NOTE_NAMES[builderRoot] + t)}
                      data-hint="Add this chord to the list."
                    >
                      {t || 'maj'}
                    </ChromeButton>
                  ))}
                  <ChromeButton
                    className="small"
                    onClick={() => addChord(NOTE_NAMES[builderRoot]!)}
                    data-hint="Add the root as a major chord."
                  >
                    ADD
                  </ChromeButton>
                  <ChromeButton
                    className="small"
                    aria-label="Remove the last chord"
                    onClick={removeLastChord}
                    data-hint="Remove the last chord."
                  >
                    ⌫
                  </ChromeButton>
                </span>
              </div>
            </>
          )}

          {/* TRANSPOSE: track / all | Oct− −1 +1 Oct+ | amount | Reset */}
          {showTranspose && (
            <div
              className={`pgr-sec${folded(4) ? ' folded' : ''}`}
              data-hint={
                transposeAll
                  ? 'Transpose All moves every pitched track in this Pattern together. Drum kits and drum tracks are skipped automatically.'
                  : `Moves only ${track.name}. Drum kits and drum tracks are never transposed. Chord names follow.`
              }
            >
              {foldBtn(4)}
              {!folded(4) && (
                <>
                  <span className="pgr-grp" role="radiogroup" aria-label="Transpose what">
                    <ChromeButton on={!transposeAll} onClick={() => setTransposeAll(false)}>
                      Transpose · Track
                    </ChromeButton>
                    <ChromeButton on={transposeAll} onClick={() => setTransposeAll(true)}>
                      Transpose All
                    </ChromeButton>
                  </span>
                  <span className="pgr-grp">
                    {(
                      [
                        [-12, `Oct ${minus}`],
                        [-1, `${minus}1`],
                        [1, '+1'],
                        [12, 'Oct +'],
                      ] as const
                    ).map(([dd, l]) => (
                      <ChromeButton key={dd} onClick={() => transpose(dd)}>
                        {l}
                      </ChromeButton>
                    ))}
                  </span>
                  <Lcd label="TRANSPOSE" value={signedSemis(tTotal)} size={16} />
                  <ChromeButton
                    className="small"
                    data-hint="Back to the original pitch."
                    onClick={() =>
                      store.edit(
                        transposeAll ? 'Reset Transpose All' : `Reset transpose of ${track.name}`,
                        (d) => resetTranspose(d as Song, bi, transposeAll ? null : track.id),
                      )
                    }
                  >
                    Reset
                  </ChromeButton>
                </>
              )}
            </div>
          )}

          {/* ARP */}
          {showArp && (
            <div className={`pgr-sec${folded(5) ? ' folded' : ''}`}>
              {foldBtn(5)}
              {!folded(5) && (
                <>
                  <ToggleChip
                    label="Arp"
                    tone="feel"
                    on={a.on}
                    hint="ARP: held notes and chords play as a pattern (pitched tracks only)."
                    onToggle={() => setArp('on', !a.on, a.on ? 'Arp off' : 'Arp on')}
                  />
                  {stepper(
                    'Arp mode',
                    ARP_MODES[a.mode]!,
                    () => stepArp(0, -1),
                    () => stepArp(0, 1),
                    'MODE',
                  )}
                  {stepper(
                    'Arp rate',
                    ARP_RATES[a.rate]!,
                    () => stepArp(1, -1),
                    () => stepArp(1, 1),
                    'RATE',
                  )}
                  {stepper(
                    'Arp octaves',
                    a.octaves,
                    () => stepArp(2, -1),
                    () => stepArp(2, 1),
                    'OCTAVES',
                  )}
                  {stepper(
                    'Arp gate',
                    `${a.gate}%`,
                    () => stepArp(3, -1),
                    () => stepArp(3, 1),
                    'GATE',
                  )}
                  <ToggleChip
                    label="Latch"
                    tone="feel"
                    on={a.latch}
                    hint="LATCH: a chord keeps playing until the next chord."
                    onToggle={() => setArp('latch', !a.latch, a.latch ? 'Arp latch off' : 'Arp latch on')}
                  />
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* the note grid */}
      <div className="pgr-box" ref={boxRef} style={{ height: size.h }}>
        <div className="pgr-posrow" style={{ height: SB }}>
          <div
            className="bg-posbar"
            style={{ marginLeft: KEYS, width: na.w }}
            data-hint="Slide left and right through the Pattern."
            onPointerDown={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              const go = (x: number) =>
                setScrollBeat(
                  Math.max(
                    0,
                    Math.min(
                      blockBeats - beatsVisible,
                      ((x - r.left) / r.width) * blockBeats - beatsVisible / 2,
                    ),
                  ),
                );
              go(e.clientX);
              e.currentTarget.setPointerCapture(e.pointerId);
              e.currentTarget.onpointermove = (m) => go(m.clientX);
              e.currentTarget.onpointerup = (u) =>
                void ((u.currentTarget as HTMLElement).onpointermove = null);
            }}
          >
            <span
              className="pill"
              style={{
                left: `${(scrollBeat / blockBeats) * 100}%`,
                width: `${(beatsVisible / blockBeats) * 100}%`,
              }}
            />
            <span className="cur" style={{ left: `${(cursorBeat / blockBeats) * 100}%` }} />
            <span className="play" style={{ display: 'none' }} />
          </div>
        </div>
        <div className="pgr-canvaswrap">
          <canvas
            ref={canvasRef}
            className={`pgr-canvas tool-${tool}`}
            data-testid="notes"
            data-notes={notes.length}
            data-sel={sel.size}
            data-chords={(block.chords ?? []).map((c) => c.name).join(' ')}
            data-top={topPitch}
            data-ppb={ppb.toFixed(3)}
            data-scroll={scrollBeat}
            data-rowh={rowH}
            data-nay={na.y}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            onContextMenu={(e) => e.preventDefault()}
            data-hint={withKey(
              'DRAW: tap an empty spot to add a note, tap a note to delete it, drag a note to move it (all selected notes move together), drag either end to stretch it. Ctrl+tap selects, Shift+drag copies, right-drag erases a row.',
              'draw',
            )}
          />
          <div className="pgr-play" ref={playRef} style={{ top: na.y, height: na.h }} />
          {showLane && nextChips}
          <VBar top={na.y} height={na.h} rowsVisible={rowsVisible} topPitch={topPitch} setTop={setTopPitch} />
        </div>
      </div>
      {!panel && !screenFolds.bottom && (
        <div className="pgr-bottom">
          <ChromeButton
            onClick={(e) => addTrack(e.currentTarget)}
            data-hint="Add a track (it starts as a piano: pick its sound) and draw on it."
          >
            + TRACK
          </ChromeButton>
          <ChromeButton
            onClick={randomVelCmd}
            data-hint={withKey(
              'RANDOMIZE VELOCITY: the selected notes (or all) get slightly different velocities, once, so they sound less robotic.',
              'randomVel',
            )}
          >
            RANDOMIZE VELOCITY
          </ChromeButton>
          <ToggleChip
            label="CHORD MODE"
            on={chordMode}
            hint="CHORD MODE: tap, move, stretch or delete the notes that start together as one chord."
            onToggle={() => {
              setChordMode(!chordMode);
              say(
                chordMode
                  ? 'CHORD MODE off: notes one at a time.'
                  : 'CHORD MODE on: the notes that start together act as one chord.',
              );
            }}
          />
          <ToggleChip
            label="GHOSTS"
            on={showGhosts}
            hint="GHOSTS: the other tracks' notes in this Pattern, grey and read only."
            onToggle={() => setShowGhosts(!showGhosts)}
          />
          {drums && (
            <span className="hint">
              {track.name} plays drums: notes here play its drum sounds. Force to Key and Transpose leave
              drums alone.
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/** The vertical scroll bar beside the notes: 128 keys, the thumb is what shows. */
function VBar({
  top,
  height,
  rowsVisible,
  topPitch,
  setTop,
}: {
  top: number;
  height: number;
  rowsVisible: number;
  topPitch: number;
  setTop: (p: number) => void;
}) {
  const th = Math.max(24, (height * rowsVisible) / 128);
  const y = ((127 - topPitch) / Math.max(1, 128 - rowsVisible)) * (height - th);
  const set = (clientY: number, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const k = r.height / height;
    const frac = Math.max(0, Math.min(1, ((clientY - r.top) / k - th / 2) / Math.max(1, height - th)));
    setTop(Math.round(127 - frac * (128 - rowsVisible)));
  };
  return (
    <div
      className="pgr-vbar"
      style={{ top, height, width: SB }}
      aria-label="Scroll the keys"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        set(e.clientY, e.currentTarget);
        e.currentTarget.onpointermove = (m) => set(m.clientY, m.currentTarget as HTMLElement);
        e.currentTarget.onpointerup = (u) => void ((u.currentTarget as HTMLElement).onpointermove = null);
      }}
    >
      <span style={{ top: Math.max(0, y), height: th }} />
    </div>
  );
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.roundRect(x, y, Math.max(0, w), Math.max(0, h), Math.min(r, w / 2, h / 2));
}
/** A colour lighter (k > 1) or darker (k < 1). */
function shade(hex: string, k: number) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return hex;
  const c = [m[1], m[2], m[3]].map((x) => parseInt(x!, 16));
  const out =
    k >= 1 ? c.map((v) => Math.round(v + (255 - v) * (k - 1) * 0.6)) : c.map((v) => Math.round(v * k));
  return `rgb(${out.map((v) => Math.max(0, Math.min(255, v))).join(',')})`;
}
