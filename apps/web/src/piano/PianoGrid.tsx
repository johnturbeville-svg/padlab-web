import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChromeButton, ToggleChip } from '@padlab/ui-kit';
import {
  NOTE_NAMES,
  SNAP_VALUES,
  allowedPitchClasses,
  floorToGrid,
  forcePitch,
  isTriplet,
  noteName,
  parseChord,
  placeChords,
  quantizeTime,
  snapBeats,
  splitChords,
  transposeBlock,
  type Note,
  type SnapName,
  type Song,
} from '@padlab/model';
import { store, useSong } from '../state';
import { ensureEngine, getEngine } from '../transport';
import { useScreenActions } from '../actions';

const LO = 24,
  HI = 96; // C1 … C7
const RULER = 60,
  KEYS = 76,
  VEL_H = 84;
type Tool = 'draw' | 'select' | 'erase' | 'slice';
const TOOL_KEYS: Record<string, Tool> = { p: 'draw', e: 'select', d: 'erase', c: 'slice' };
const CHORD_TYPES = ['', 'm', '7', 'm7', 'maj7', 'sus2', 'sus4', 'dim', 'aug', 'add9', '6', '9'];
const isBlack = (p: number) => [1, 3, 6, 8, 10].includes(((p % 12) + 12) % 12);

interface Drag {
  mode: 'create' | 'move' | 'resize' | 'resizeL' | 'erase' | 'band' | 'vel';
  x0: number;
  y0: number;
  beat0: number;
  pitch0: number;
  orig: { i: number; start: number; pitch: number; length: number; vel: number }[];
  band?: { x1: number; y1: number };
  changed?: boolean;
  /** The note that was pressed (DRAW: a press without a drag deletes it, like a BEAT GRID pad). */
  hitIndex?: number;
  /** True once the pointer has moved far enough to count as a drag. */
  dragged?: boolean;
}

/** Which part of a note a point is over: its left edge, right edge or body (px within the note). */
function noteZone(xInNote: number, widthPx: number): 'left' | 'right' | 'body' {
  const edge = Math.max(6, Math.min(14, widthPx / 3));
  if (widthPx - xInNote <= edge) return 'right';
  if (xInNote <= edge && widthPx > 3 * 6) return 'left';
  return 'body';
}

export function PianoGrid({ blockIndex, touch }: { blockIndex: number; touch: boolean }) {
  const song = useSong((s) => s);
  const block = song.blocks[blockIndex] ?? song.blocks[0]!;
  const bi = song.blocks.indexOf(block);
  const pitched = song.tracks.filter((t) => t.pitched);
  const [trackId, setTrackId] = useState(
    () => (pitched.find((t) => /piano/i.test(t.name)) ?? pitched[0])?.id ?? song.tracks[0]!.id,
  );
  const track = song.tracks.find((t) => t.id === trackId) ?? pitched[0] ?? song.tracks[0]!;
  const ti = song.tracks.indexOf(track);
  const part = block.parts.find((p) => p.trackId === track.id);
  const notes = useMemo(() => part?.notes ?? [], [part]);

  const [tool, setTool] = useState<Tool>('draw');
  const [snap, setSnap] = useState<SnapName>('1/16');
  const [strength, setStrength] = useState(100);
  const [zoom, setZoom] = useState(1);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [newLen, setNewLen] = useState(0.25);
  const [newVel, setNewVel] = useState(100);
  const [allPitched, setAllPitched] = useState(false);
  const [offset, setOffset] = useState(0); // semitones transposed this session (RESET undoes them)
  const [chordText, setChordText] = useState('');
  const [chordBeats, setChordBeats] = useState(4);
  const [chordBar, setChordBar] = useState(1);
  const [bRoot, setBRoot] = useState('C');
  const [bType, setBType] = useState('');
  // On shorter screens the three lower toolbars share one row, picked with NOTES / KEY / CHORDS.
  const [panel, setPanel] = useState<'notes' | 'key' | 'chords'>('chords');
  const [tall, setTall] = useState(() => window.innerHeight >= 1000);
  useEffect(() => {
    const r = () => setTall(window.innerHeight >= 1000);
    window.addEventListener('resize', r);
    return () => window.removeEventListener('resize', r);
  }, []);
  const show = (p: 'notes' | 'key' | 'chords') => tall || panel === p;

  const rowH = touch ? 32 : 24;
  const ppb = 96 * zoom * (touch ? 1.25 : 1);
  const beats = block.lengthSteps / block.stepsPerBeat;
  const W = Math.round(beats * ppb),
    H = (HI - LO + 1) * rowH;
  const grid = snapBeats(snap, song.transport.timeSig);
  const gridOrStep = grid || 1 / 16;
  const f = song.forceToKey;

  const keysRef = useRef<HTMLCanvasElement>(null),
    rulerRef = useRef<HTMLCanvasElement>(null);
  const notesRef = useRef<HTMLCanvasElement>(null),
    velRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null),
    playRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [band, setBand] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

  useEffect(() => setSel(new Set()), [trackId, bi]);

  // ---------- drawing ----------
  const draw = useCallback(() => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const prep = (cv: HTMLCanvasElement | null, w: number, h: number) => {
      if (!cv) return null;
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      cv.style.width = `${w}px`;
      cv.style.height = `${h}px`;
      const c = cv.getContext('2d')!;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      return c;
    };
    // Keyboard
    let c = prep(keysRef.current, KEYS, H);
    if (c)
      for (let p = HI; p >= LO; p--) {
        const y = (HI - p) * rowH;
        c.fillStyle = isBlack(p) ? '#15161A' : '#E9EBEE';
        c.fillRect(0, y, KEYS, rowH);
        c.fillStyle = '#6E737B';
        c.fillRect(0, y + rowH - 1, KEYS, 1);
        c.fillStyle = isBlack(p) ? '#C4C8CE' : '#111214';
        c.font = `${p % 12 === 0 ? 800 : 700} 14px Inter, sans-serif`;
        c.textBaseline = 'middle';
        c.fillText(noteName(p), 8, y + rowH / 2 + 1);
      }
    // Ruler + chord lane
    c = prep(rulerRef.current, W, RULER);
    if (c) {
      c.fillStyle = '#0A0B0D';
      c.fillRect(0, 0, W, RULER);
      const bar = song.transport.timeSig[0] * (4 / song.transport.timeSig[1]);
      for (let bt = 0; bt <= beats + 1e-9; bt += 1) {
        const x = bt * ppb,
          isBar = Math.abs(bt % bar) < 1e-9;
        c.fillStyle = isBar ? '#8A8F98' : '#3A3D44';
        c.fillRect(x, isBar ? 0 : 16, 1, isBar ? 28 : 12);
        if (isBar && bt < beats) {
          c.fillStyle = '#fff';
          c.font = '800 15px Inter, sans-serif';
          c.textBaseline = 'top';
          c.fillText(String(bt / bar + 1), x + 6, 5);
        }
      }
      c.fillStyle = '#071009';
      c.fillRect(0, 30, W, 28);
      for (const ch of block.chords ?? []) {
        const x = ch.start * ppb,
          w = ch.length * ppb;
        c.fillStyle = '#0F2A1B';
        c.fillRect(x + 1, 31, w - 2, 26);
        c.strokeStyle = '#2F5A3F';
        c.strokeRect(x + 1.5, 31.5, w - 3, 25);
        c.fillStyle = '#7CFFB2';
        c.font = '800 15px Inter, sans-serif';
        c.textBaseline = 'middle';
        c.fillText(ch.name, x + 8, 44);
      }
    }
    // Grid, key shading, notes
    c = prep(notesRef.current, W, H);
    if (c) {
      for (let p = HI; p >= LO; p--) {
        c.fillStyle = isBlack(p) ? '#0C0D10' : '#16181C';
        c.fillRect(0, (HI - p) * rowH, W, rowH);
      }
      // Out-of-key rows are hatched, per chord when Force to Key follows chord tones.
      const spans: [number, number][] =
        f.scale === 'chordTones' && (block.chords ?? []).length
          ? (() => {
              const s: [number, number][] = [];
              let last = 0;
              for (const ch of [...block.chords!].sort((a, b) => a.start - b.start)) {
                if (ch.start > last) s.push([last, ch.start]);
                s.push([ch.start, ch.start + ch.length]);
                last = Math.max(last, ch.start + ch.length);
              }
              if (last < beats) s.push([last, beats]);
              return s;
            })()
          : [[0, beats]];
      if (track.pitched)
        for (const [s0, s1] of spans) {
          const allowed = allowedPitchClasses(song, block, s0 + 1e-3);
          if (allowed.size >= 12) continue;
          for (let p = HI; p >= LO; p--) {
            const y = (HI - p) * rowH;
            if (allowed.has(((p % 12) + 12) % 12)) {
              if (f.scale === 'chordTones') {
                c.fillStyle = 'rgba(124,255,178,.07)';
                c.fillRect(s0 * ppb, y, (s1 - s0) * ppb, rowH);
              }
              continue;
            }
            c.save();
            c.beginPath();
            c.rect(s0 * ppb, y, (s1 - s0) * ppb, rowH);
            c.clip();
            c.strokeStyle = 'rgba(255,95,162,.18)';
            c.lineWidth = 2;
            for (let x = s0 * ppb - rowH; x < s1 * ppb; x += 10) {
              c.beginPath();
              c.moveTo(x, y + rowH);
              c.lineTo(x + rowH, y);
              c.stroke();
            }
            c.restore();
          }
        }
      for (let p = HI; p >= LO; p--) {
        c.fillStyle = p % 12 === 0 ? '#3A3D44' : '#1F2024';
        c.fillRect(0, (HI - p + 1) * rowH - 1, W, 1);
      }
      if (grid && grid < 1)
        for (let x = 0; x < beats - 1e-9; x += grid) {
          c.fillStyle = isTriplet(snap) ? 'rgba(47,214,200,.5)' : '#25272C';
          c.fillRect(Math.round(x * ppb), 0, 1, H);
        }
      const bar = song.transport.timeSig[0];
      for (let bt = 0; bt <= beats + 1e-9; bt++) {
        c.fillStyle = bt % bar === 0 ? '#8A8F98' : '#3A3D44';
        c.fillRect(bt * ppb, 0, bt % bar === 0 ? 2 : 1, H);
      }
      // Ghost notes from the other pitched tracks
      for (const p of block.parts) {
        if (p.trackId === track.id || !song.tracks.find((t) => t.id === p.trackId)?.pitched) continue;
        for (const n of p.notes) {
          c.fillStyle = 'rgba(196,200,206,.18)';
          c.fillRect(n.start * ppb + 1, (HI - n.pitch) * rowH + 3, n.length * ppb - 2, rowH - 6);
        }
      }
      notes.forEach((n, i) => {
        const x = n.start * ppb,
          y = (HI - n.pitch) * rowH + 1,
          w = Math.max(6, n.length * ppb - 1),
          h = rowH - 2;
        c!.globalAlpha = 0.45 + 0.55 * (n.vel / 127);
        c!.fillStyle = track.color;
        c!.fillRect(x, y, w, h);
        c!.globalAlpha = 1;
        const gl = c!.createLinearGradient(0, y, 0, y + h);
        gl.addColorStop(0, 'rgba(255,255,255,.5)');
        gl.addColorStop(0.44, 'rgba(255,255,255,.1)');
        gl.addColorStop(0.56, 'rgba(255,255,255,0)');
        c!.fillStyle = gl;
        c!.fillRect(x, y, w, h);
        const s = sel.has(i);
        c!.lineWidth = s ? 3 : 1;
        c!.strokeStyle = s ? '#fff' : 'rgba(0,0,0,.7)';
        if (n.forced) c!.setLineDash([5, 3]);
        c!.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
        c!.setLineDash([]);
        if (w > 40) {
          c!.fillStyle = 'rgba(5,5,6,.82)';
          c!.fillRect(x + 3, y + 3, 36, h - 6);
          c!.fillStyle = '#fff';
          c!.font = '800 13px Inter, sans-serif';
          c!.textBaseline = 'middle';
          c!.fillText(noteName(n.pitch), x + 5, y + h / 2 + 1);
        }
      });
    }
    // Velocity lane
    c = prep(velRef.current, W, VEL_H);
    if (c) {
      c.fillStyle = '#0A0B0D';
      c.fillRect(0, 0, W, VEL_H);
      c.fillStyle = '#1F2024';
      c.fillRect(0, VEL_H / 2, W, 1);
      notes.forEach((n, i) => {
        const x = n.start * ppb,
          h = (n.vel / 127) * (VEL_H - 8);
        c!.fillStyle = sel.has(i) ? '#fff' : track.color;
        c!.fillRect(x + 1, VEL_H - h, Math.max(4, Math.min(10, n.length * ppb - 2)), h);
        c!.beginPath();
        c!.arc(x + 4, VEL_H - h, 4, 0, Math.PI * 2);
        c!.fill();
      });
    }
  }, [H, W, beats, block, f.scale, grid, notes, ppb, rowH, sel, snap, song, track]);
  useLayoutEffect(draw, [draw]);

  // The grid fills the space between the toolbars and the footer (so the velocity lane is always visible).
  const [boxH, setBoxH] = useState<number>();
  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const fit = () => {
      const zoomF = Number(document.body.style.zoom || 1);
      const foot = document.querySelector('.foot')?.getBoundingClientRect().height ?? 120;
      setBoxH(Math.max(280, (window.innerHeight - el.getBoundingClientRect().top - foot - 16) / zoomF));
    };
    fit();
    const ro = new ResizeObserver(fit);
    const foot = document.querySelector('.foot');
    if (foot) ro.observe(foot);
    const bars = el.parentElement;
    if (bars) ro.observe(bars);
    window.addEventListener('resize', fit);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, [touch, panel, tall]);

  // Scroll to the notes (or middle C) when the track changes.
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const mid = notes.length ? notes.reduce((a, n) => a + n.pitch, 0) / notes.length : 60;
    wrap.scrollTop = Math.max(0, (HI - mid) * rowH - wrap.clientHeight / 2);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackId, rowH]);

  // Playhead from the audio clock.
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const st = getEngine()?.status(),
        pl = playRef.current;
      if (pl) {
        if (st?.playing && st.mode === 'block' && st.songTick >= 0) {
          pl.style.display = 'block';
          pl.style.left = `${(st.songTick / 960) * ppb}px`;
        } else pl.style.display = 'none';
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [ppb]);

  // ---------- helpers ----------
  const hear = (pitch: number, vel = newVel) => {
    if (getEngine()?.status().playing) return;
    void ensureEngine()
      .then((e) => {
        e.noteOn(ti, pitch, vel / 127);
        window.setTimeout(() => e.noteOff(ti, pitch), 300);
      })
      .catch(() => {});
  };
  const point = (e: React.PointerEvent, cv: HTMLCanvasElement) => {
    const r = cv.getBoundingClientRect();
    const x = (e.clientX - r.left) * (parseFloat(cv.style.width) / r.width),
      y = (e.clientY - r.top) * (parseFloat(cv.style.height) / r.height);
    return {
      x,
      y,
      beat: Math.max(0, Math.min(beats, x / ppb)),
      pitch: Math.max(LO, Math.min(HI, HI - Math.floor(y / rowH))),
    };
  };
  const hit = (beat: number, pitch: number) => {
    for (let i = notes.length - 1; i >= 0; i--) {
      const n = notes[i]!;
      if (n.pitch === pitch && beat >= n.start && beat <= n.start + n.length) return i;
    }
    return -1;
  };
  /** Force to Key for drawing and moving (never drums — this screen only edits pitched tracks). */
  const force = (pitch: number, beat: number) =>
    track.pitched ? forcePitch(song, block, pitch, beat) : pitch;
  const editNotes = (label: string, fn: (ns: Note[]) => void) =>
    store.edit(label, (d) => {
      const b = d.blocks[bi]!;
      let p = b.parts.find((x) => x.trackId === track.id);
      if (!p) {
        p = { trackId: track.id, steps: [], notes: [] };
        b.parts.push(p);
      }
      fn(p.notes as Note[]);
    });

  // ---------- pointer: note area ----------
  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!track.pitched) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = point(e, e.currentTarget),
      i = hit(pt.beat, pt.pitch);
    const snapOf = (k: number) => ({
      i: k,
      start: notes[k]!.start,
      pitch: notes[k]!.pitch,
      length: notes[k]!.length,
      vel: notes[k]!.vel,
    });
    const base = { x0: pt.x, y0: pt.y, beat0: pt.beat, pitch0: pt.pitch };
    if (tool === 'erase') {
      store.begin('Erase notes');
      drag.current = { mode: 'erase', ...base, orig: [] };
      if (i >= 0) {
        editNotes('Erase notes', (ns) => ns.splice(i, 1));
        setSel(new Set());
      }
      return;
    }
    if (tool === 'slice') {
      if (i < 0) return;
      const n = notes[i]!,
        at = floorToGrid(pt.beat, gridOrStep);
      if (at <= n.start + 1e-6 || at >= n.start + n.length - 1e-6) return;
      editNotes(`Slice ${noteName(n.pitch)}`, (ns) => {
        const m = ns[i]!;
        const rest = m.start + m.length - at;
        m.length = at - m.start;
        ns.push({ ...m, start: at, length: rest });
      });
      setSel(new Set());
      return;
    }
    if (i >= 0) {
      let s = sel;
      if (tool === 'select' && (e.shiftKey || e.ctrlKey)) {
        s = new Set(sel);
        if (s.has(i)) s.delete(i);
        else s.add(i);
      } else if (!sel.has(i)) s = new Set([i]);
      setSel(s);
      const n = notes[i]!;
      // Either edge stretches the note (the left edge moves its start too); the body moves it.
      // Every selected note changes together, so a whole selection moves or stretches as one.
      const zone = noteZone(pt.x - n.start * ppb, n.length * ppb);
      const mode = zone === 'right' ? 'resize' : zone === 'left' ? 'resizeL' : 'move';
      store.begin(
        mode === 'move'
          ? `Move ${s.size > 1 ? `${s.size} notes` : noteName(n.pitch)}`
          : `Change ${s.size > 1 ? 'note lengths' : `${noteName(n.pitch)} length`}`,
      );
      drag.current = {
        mode,
        ...base,
        orig: [...s].filter((k) => notes[k]).map(snapOf),
        hitIndex: i,
        dragged: false,
      };
      hear(n.pitch, n.vel);
      return;
    }
    if (tool === 'select') {
      // rubber band
      drag.current = { mode: 'band', ...base, orig: [], band: { x1: pt.x, y1: pt.y } };
      if (!e.shiftKey) setSel(new Set());
      return;
    }
    // Draw a new note at the grid line before the pointer, forced to the key.
    const start = Math.min(floorToGrid(pt.beat, gridOrStep), beats - gridOrStep);
    const pitch = force(pt.pitch, start);
    const len = Math.min(newLen, beats - start);
    store.begin(`Draw ${noteName(pitch)}`);
    editNotes(`Draw ${noteName(pitch)}`, (ns) =>
      ns.push({ pitch, start, length: len, vel: newVel, ...(pitch !== pt.pitch ? { forced: true } : {}) }),
    );
    const k = notes.length;
    setSel(new Set([k]));
    drag.current = { mode: 'create', ...base, orig: [{ i: k, start, pitch, length: len, vel: newVel }] };
    hear(pitch);
  };
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d) return;
    const pt = point(e, e.currentTarget);
    if (d.mode === 'erase') {
      const i = hit(pt.beat, pt.pitch);
      if (i >= 0) editNotes('Erase notes', (ns) => ns.splice(i, 1));
      return;
    }
    if (d.mode === 'band') {
      const x = Math.min(d.x0, pt.x),
        y = Math.min(d.y0, pt.y),
        w = Math.abs(pt.x - d.x0),
        h = Math.abs(pt.y - d.y0);
      setBand({ x, y, w, h });
      const b0 = x / ppb,
        b1 = (x + w) / ppb,
        p0 = HI - Math.floor((y + h) / rowH),
        p1 = HI - Math.floor(y / rowH);
      setSel(
        new Set(
          notes.flatMap((n, i) =>
            n.start < b1 && n.start + n.length > b0 && n.pitch >= p0 && n.pitch <= p1 ? [i] : [],
          ),
        ),
      );
      return;
    }
    if (!d.dragged && Math.hypot(pt.x - d.x0, pt.y - d.y0) > 4) d.dragged = true;
    if (d.mode === 'create') {
      editNotes('length', (ns) =>
        d.orig.forEach((o) => {
          const n = ns[o.i];
          if (!n) return;
          const end = Math.max(o.start + gridOrStep, quantizeTime(pt.beat, gridOrStep));
          n.length = Math.min(beats - o.start, Math.max(gridOrStep, end - o.start));
        }),
      );
      return;
    }
    if (!d.dragged) return;
    // Snap the change, not the position: notes keep their own offsets from the grid.
    const dB = quantizeTime(pt.beat - d.beat0, gridOrStep);
    if (d.mode === 'resize') {
      editNotes('length', (ns) =>
        d.orig.forEach((o) => {
          const n = ns[o.i];
          if (n) n.length = Math.min(beats - o.start, Math.max(gridOrStep, o.length + dB));
        }),
      );
      return;
    }
    if (d.mode === 'resizeL') {
      editNotes('start', (ns) =>
        d.orig.forEach((o) => {
          const n = ns[o.i];
          if (!n) return;
          const end = o.start + o.length;
          const start = Math.max(0, Math.min(end - gridOrStep, o.start + dB));
          n.start = start;
          n.length = end - start;
        }),
      );
      return;
    }
    if (d.mode === 'move') {
      // The selection moves as one block: limit the move so no note leaves the Pattern or the keyboard.
      const minStart = Math.min(...d.orig.map((o) => o.start)),
        maxEnd = Math.max(...d.orig.map((o) => o.start + o.length)),
        minP = Math.min(...d.orig.map((o) => o.pitch)),
        maxP = Math.max(...d.orig.map((o) => o.pitch));
      const db = Math.max(-minStart, Math.min(beats - maxEnd, dB));
      const dP = Math.max(LO - minP, Math.min(HI - maxP, pt.pitch - d.pitch0));
      editNotes('move', (ns) =>
        d.orig.forEach((o) => {
          const n = ns[o.i];
          if (!n) return;
          const start = o.start + db;
          const raw = o.pitch + dP,
            p = d.orig.length > 1 ? raw : force(raw, start);
          n.start = start;
          n.pitch = p;
          if (p !== raw) n.forced = true;
          else if (d.orig.length === 1) delete n.forced;
        }),
      );
    }
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    setBand(null);
    if (!d) return;
    // DRAW: tapping a note again (no drag) deletes it, the same as tapping a lit BEAT GRID pad.
    if (
      tool === 'draw' &&
      d.mode !== 'create' &&
      d.mode !== 'erase' &&
      d.mode !== 'band' &&
      d.mode !== 'vel' &&
      !d.dragged &&
      d.hitIndex !== undefined
    ) {
      const k = d.hitIndex;
      const gone = notes[k];
      editNotes(gone ? `Delete ${noteName(gone.pitch)}` : 'Delete note', (ns) => void ns.splice(k, 1));
      setSel(new Set());
      store.commit();
      return;
    }
    if (d.mode === 'create' || d.mode === 'resize' || d.mode === 'resizeL') {
      const n = store.get().blocks[bi]?.parts.find((p) => p.trackId === track.id)?.notes[d.orig[0]?.i ?? -1];
      if (n) setNewLen(n.length);
    }
    if (d.mode !== 'band') store.commit();
  };

  // ---------- pointer: velocity lane ----------
  const onVelDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = point(e, e.currentTarget);
    let i = -1,
      best = 12;
    notes.forEach((n, k) => {
      const dx = Math.abs(n.start * ppb + 4 - pt.x);
      if (dx < best) {
        best = dx;
        i = k;
      }
    });
    if (i < 0) return;
    const targets = sel.has(i) ? [...sel] : [i];
    store.begin('Change velocity');
    drag.current = {
      mode: 'vel',
      x0: pt.x,
      y0: pt.y,
      beat0: 0,
      pitch0: 0,
      orig: targets.map((k) => ({ i: k, start: 0, pitch: 0, length: 0, vel: notes[k]!.vel })),
    };
    onVelMove(e);
  };
  const onVelMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d || d.mode !== 'vel') return;
    const pt = point(e, e.currentTarget);
    const v = Math.max(1, Math.min(127, Math.round((1 - (pt.y - 4) / (VEL_H - 8)) * 127)));
    const first = d.orig[0]!;
    const delta = v - first.vel;
    editNotes('Change velocity', (ns) =>
      d.orig.forEach((o) => {
        const n = ns[o.i];
        if (n) n.vel = Math.max(1, Math.min(127, o.vel + delta));
      }),
    );
  };

  // ---------- commands ----------
  const scopeIdx = sel.size ? sel : new Set(notes.map((_, i) => i));
  const quantize = () => {
    if (!grid) return;
    editNotes(`Quantize to ${snap}${strength < 100 ? ` at ${strength}%` : ''}`, (ns) =>
      ns.forEach((n, i) => {
        if (scopeIdx.has(i))
          n.start = Math.min(beats - n.length, Math.max(0, quantizeTime(n.start, grid, strength / 100)));
      }),
    );
  };
  const transpose = (semis: number) => {
    store.edit(
      `Transpose ${semis > 0 ? '+' : ''}${semis}${allPitched ? ' (all pitched tracks)' : ` (${track.name})`}`,
      (d) => {
        transposeBlock(
          d as Song,
          d.blocks[bi]!,
          semis,
          allPitched ? 'allPitched' : { trackId: track.id },
          sel.size ? sel : undefined,
        );
      },
    );
    setOffset((o) => o + semis);
  };
  const del = () => {
    if (!sel.size) return;
    editNotes(`Delete ${sel.size} note${sel.size > 1 ? 's' : ''}`, (ns) => {
      for (const i of [...sel].sort((a, b) => b - a)) ns.splice(i, 1);
    });
    setSel(new Set());
  };
  const selectAll = () => setSel(new Set(notes.map((_, i) => i)));
  const place = () => {
    let r: ReturnType<typeof placeChords> | null = null;
    store.edit(`Place chords on ${track.name}`, (d) => {
      r = placeChords(
        d as Song,
        bi,
        track.id,
        chordText,
        chordBeats,
        (chordBar - 1) * song.transport.timeSig[0],
        newVel,
      );
    });
    setSel(new Set());
    return r;
  };
  const clip = useRef<Note[] | null>(null);

  useScreenActions(
    {
      copy: sel.size
        ? () => {
            clip.current = [...sel].map((i) => ({ ...notes[i]! }));
          }
        : undefined,
      paste: clip.current
        ? () =>
            editNotes('Paste notes', (ns) => {
              const first = Math.min(...clip.current!.map((n) => n.start)),
                end = Math.max(...notes.map((n) => n.start + n.length), 0);
              for (const n of clip.current!) {
                const start = n.start - first + floorToGrid(end, gridOrStep);
                if (start < beats) ns.push({ ...n, start, length: Math.min(n.length, beats - start) });
              }
            })
        : undefined,
      duplicate: sel.size
        ? () =>
            editNotes('Duplicate notes', (ns) => {
              const picked = [...sel].map((i) => ns[i]!);
              const s0 = Math.min(...picked.map((n) => n.start)),
                s1 = Math.max(...picked.map((n) => n.start + n.length));
              for (const n of picked)
                if (n.start + (s1 - s0) < beats) ns.push({ ...n, start: n.start + (s1 - s0) });
            })
        : undefined,
      delete: sel.size ? del : undefined,
      quantize: grid ? quantize : undefined,
      selectAll,
    },
    [sel, notes, grid, snap, strength, track.id, bi],
  );

  // Keyboard shortcuts on this screen.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)) return;
      const k = e.key.toLowerCase(),
        ctrl = e.ctrlKey || e.metaKey;
      if (!ctrl && !e.altKey && TOOL_KEYS[k]) {
        setTool(TOOL_KEYS[k]!);
        return;
      }
      if (k === 'delete' || k === 'backspace') {
        e.preventDefault();
        del();
        return;
      }
      if (ctrl && k === 'a') {
        e.preventDefault();
        selectAll();
        return;
      }
      if (ctrl && k === 'q') {
        e.preventDefault();
        quantize();
        return;
      }
      if (sel.size && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && (e.shiftKey || ctrl)) {
        e.preventDefault();
        const d = (e.key === 'ArrowUp' ? 1 : -1) * (ctrl ? 12 : 1);
        editNotes(`Transpose ${d > 0 ? '+' : ''}${d}`, (ns) =>
          sel.forEach((i) => {
            const n = ns[i];
            if (n) n.pitch = Math.max(0, Math.min(127, n.pitch + d));
          }),
        );
      }
      if (sel.size && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault();
        const d = (e.key === 'ArrowRight' ? 1 : -1) * gridOrStep;
        editNotes('Nudge notes', (ns) =>
          sel.forEach((i) => {
            const n = ns[i];
            if (n) n.start = Math.max(0, Math.min(beats - n.length, n.start + d));
          }),
        );
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const chips = splitChords(chordText).map((t) => ({ t, c: parseChord(t) }));
  const songKey = song.notebook.key;
  const editFtk = (label: string, fn: (x: Song['forceToKey']) => void) =>
    store.edit(label, (d) => fn(d.forceToKey));
  const sel1 = sel.size === 1 ? notes[[...sel][0]!] : undefined;

  return (
    <div className="piano">
      <div className="toolbar">
        <label className="grp">
          <span className="lab">TRACK</span>
          <select
            className="input"
            value={track.id}
            onChange={(e) => setTrackId(e.target.value)}
            aria-label="Track"
          >
            {pitched.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <span className="grp">
          {tall && <span className="lab">TOOL</span>}
          {(['draw', 'select', 'erase', 'slice'] as Tool[]).map((t) => (
            <ChromeButton
              key={t}
              on={tool === t}
              onClick={() => setTool(t)}
              data-hint={`${t.toUpperCase()} tool (${Object.entries(TOOL_KEYS)
                .find(([, v]) => v === t)![0]
                .toUpperCase()})`}
            >
              {t.toUpperCase()}
              {tall
                ? ` (${Object.entries(TOOL_KEYS)
                    .find(([, v]) => v === t)![0]
                    .toUpperCase()})`
                : ''}
            </ChromeButton>
          ))}
        </span>
        <label className="grp">
          <span className="lab">SNAP</span>
          <select
            className="input"
            value={snap}
            onChange={(e) => {
              const s = e.target.value as SnapName;
              setSnap(s);
              setNewLen(Math.max(snapBeats(s, song.transport.timeSig) || 0.25, 1 / 16));
            }}
            aria-label="Snap"
          >
            {SNAP_VALUES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        {!tall && (
          <span className="grp panel-pick">
            <span className="lab">SHOW</span>
            {(
              [
                ['notes', 'NOTES'],
                ['key', 'KEY'],
                ['chords', 'CHORDS'],
              ] as const
            ).map(([k, l]) => (
              <ChromeButton key={k} on={panel === k} onClick={() => setPanel(k)}>
                {l}
              </ChromeButton>
            ))}
          </span>
        )}
      </div>

      {show('notes') && (
        <div className="toolbar">
          <span className="grp">
            <span className="lab">QUANTIZE</span>
            {[50, 75, 100].map((v) => (
              <ChromeButton key={v} on={strength === v} onClick={() => setStrength(v)}>
                {v}%
              </ChromeButton>
            ))}
            <ChromeButton
              className="go"
              disabled={!grid || !notes.length}
              onClick={quantize}
              data-hint="Snap note starts to the grid (Ctrl+Q). Selected notes, or all."
            >
              QUANTIZE
            </ChromeButton>
          </span>
          <span className="grp">
            <span className="lab">ZOOM</span>
            <ChromeButton onClick={() => setZoom((z) => Math.max(0.4, z / 1.3))} aria-label="Zoom out">
              −
            </ChromeButton>
            <ChromeButton onClick={() => setZoom((z) => Math.min(3, z * 1.3))} aria-label="Zoom in">
              +
            </ChromeButton>
          </span>
          <ToggleChip
            label="SWING"
            tone="feel"
            on={track.groove.swingOn}
            onToggle={() =>
              store.edit(`Turn ${track.name} swing ${track.groove.swingOn ? 'off' : 'on'}`, (d) => {
                const g = d.tracks[ti]!.groove;
                g.swingOn = !g.swingOn;
              })
            }
          />
          <ToggleChip
            label="HUMAN FEEL"
            tone="feel"
            on={track.groove.humanOn}
            onToggle={() =>
              store.edit(`Turn ${track.name} Human Feel ${track.groove.humanOn ? 'off' : 'on'}`, (d) => {
                const g = d.tracks[ti]!.groove;
                g.humanOn = !g.humanOn;
              })
            }
          />
          <span className="grp">
            <span className="lab">VELOCITY {sel.size ? '(SELECTED)' : '(NEW NOTES)'}</span>
            <ChromeButton
              onClick={() =>
                sel.size
                  ? editNotes('Lower velocity', (ns) =>
                      sel.forEach((i) => {
                        const n = ns[i];
                        if (n) n.vel = Math.max(1, n.vel - 8);
                      }),
                    )
                  : setNewVel((v) => Math.max(1, v - 8))
              }
              aria-label="Velocity down"
            >
              −
            </ChromeButton>
            <span className="pl-lcd inline">
              <span className="pl-lcd-v">{sel1 ? sel1.vel : sel.size ? '…' : newVel}</span>
            </span>
            <ChromeButton
              onClick={() =>
                sel.size
                  ? editNotes('Raise velocity', (ns) =>
                      sel.forEach((i) => {
                        const n = ns[i];
                        if (n) n.vel = Math.min(127, n.vel + 8);
                      }),
                    )
                  : setNewVel((v) => Math.min(127, v + 8))
              }
              aria-label="Velocity up"
            >
              +
            </ChromeButton>
          </span>
          <span className="grp">
            <span className="lab">TRANSPOSE</span>
            {(
              [
                [-12, 'OCT −'],
                [-1, '−1'],
                [1, '+1'],
                [12, 'OCT +'],
              ] as const
            ).map(([d, l]) => (
              <ChromeButton key={d} onClick={() => transpose(d)}>
                {l}
              </ChromeButton>
            ))}
            <ChromeButton
              disabled={!offset}
              onClick={() => transpose(-offset)}
              data-hint="Undo this session's transposing in one step."
            >
              RESET{offset ? ` (${offset > 0 ? '+' : ''}${offset})` : ''}
            </ChromeButton>
            <ChromeButton on={!allPitched} onClick={() => setAllPitched(false)}>
              KEYS ONLY
            </ChromeButton>
            <ChromeButton
              on={allPitched}
              onClick={() => setAllPitched(true)}
              data-hint="Every pitched track in this Pattern moves; drums never do. Chord names follow."
            >
              ALL PITCHED
            </ChromeButton>
          </span>
          <ChromeButton disabled={!sel.size} onClick={del} data-hint="Delete selected notes (Delete).">
            DELETE
          </ChromeButton>
          <ChromeButton disabled={!notes.length} onClick={selectAll}>
            SELECT ALL
          </ChromeButton>
        </div>
      )}

      {show('key') && (
        <div className="toolbar">
          <span className="grp">
            <span className="lab">FORCE TO KEY</span>
            <select
              className="input"
              disabled={f.useSongKey}
              value={f.useSongKey ? songKey.root : f.root}
              aria-label="Force to Key root"
              onChange={(e) =>
                editFtk(`Force to Key root ${NOTE_NAMES[Number(e.target.value)]}`, (x) => {
                  x.root = Number(e.target.value);
                })
              }
            >
              {NOTE_NAMES.map((n, i) => (
                <option key={n} value={i}>
                  {n}
                </option>
              ))}
            </select>
            <select
              className="input"
              value={f.scale}
              aria-label="Force to Key scale"
              onChange={(e) =>
                editFtk(`Force to Key ${e.target.selectedOptions[0]?.textContent}`, (x) => {
                  x.scale = e.target.value as Song['forceToKey']['scale'];
                })
              }
            >
              {[
                ['chromatic', 'Chromatic'],
                ['major', 'Major'],
                ['minor', 'Minor'],
                ['pentMajor', 'Pentatonic Major'],
                ['pentMinor', 'Pentatonic Minor'],
                ['chordTones', 'Chord Tones'],
              ].map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
            <ToggleChip
              label="SONG KEY"
              on={f.useSongKey}
              hint={`Follow the NOTES key (${NOTE_NAMES[songKey.root]} ${songKey.scale}).`}
              onToggle={() =>
                editFtk(`Song key ${f.useSongKey ? 'off' : 'on'} for Force to Key`, (x) => {
                  x.useSongKey = !x.useSongKey;
                })
              }
            />
            {f.scale === 'chordTones' &&
              (['allow2', 'allow6', 'allow7'] as const).map((k, i) => (
                <ToggleChip
                  key={k}
                  label={['2ND', '6TH', '7TH'][i]!}
                  on={f[k]}
                  onToggle={() =>
                    editFtk(`Allow ${['2nd', '6th', '7th'][i]}`, (x) => {
                      x[k] = !x[k];
                    })
                  }
                />
              ))}
          </span>
        </div>
      )}

      {show('chords') && (
        <div className="toolbar">
          <label className="grp">
            <span className="lab">TYPE CHORDS</span>
            <input
              className="input chord-in"
              value={chordText}
              onChange={(e) => setChordText(e.target.value)}
              placeholder="F-Dm-Am7-Asus4-"
              aria-label="Chords to place"
              onKeyDown={(e) => {
                if (e.key === 'Enter') place();
              }}
            />
          </label>
          <span className="chips">
            {chips.map(({ t, c }, i) => (
              <span
                key={i}
                className={`chipc${c ? '' : ' bad'}`}
                title={c ? c.pitches.map(noteName).join(' ') : 'Unknown chord'}
              >
                {c ? c.name : t}
              </span>
            ))}
          </span>
          <span className="grp">
            <span className="lab">EACH</span>
            {(
              [
                [2, '½ BAR'],
                [4, '1 BAR'],
                [8, '2 BARS'],
              ] as const
            ).map(([b, l]) => (
              <ChromeButton key={b} on={chordBeats === b} onClick={() => setChordBeats(b)}>
                {l}
              </ChromeButton>
            ))}
          </span>
          <span className="grp">
            <span className="lab">START BAR</span>
            <ChromeButton onClick={() => setChordBar((x) => Math.max(1, x - 1))} aria-label="Start bar down">
              −
            </ChromeButton>
            <span className="pl-lcd inline">
              <span className="pl-lcd-v">{chordBar}</span>
            </span>
            <ChromeButton onClick={() => setChordBar((x) => Math.min(4, x + 1))} aria-label="Start bar up">
              +
            </ChromeButton>
          </span>
          <ChromeButton
            className="go"
            onClick={() => place()}
            data-hint={`Write these chords as notes on ${track.name} and into the chord lane.`}
          >
            PLACE
          </ChromeButton>
        </div>
      )}

      {touch && show('chords') && (
        <div className="toolbar chord-builder" aria-label="Chord builder">
          <span className="grp">
            <span className="lab">ROOT</span>
            {NOTE_NAMES.map((n) => (
              <ChromeButton key={n} on={bRoot === n} onClick={() => setBRoot(n)}>
                {n}
              </ChromeButton>
            ))}
          </span>
          <span className="grp">
            <span className="lab">TYPE</span>
            {CHORD_TYPES.map((t) => (
              <ChromeButton key={t || 'maj'} on={bType === t} onClick={() => setBType(t)}>
                {t || 'maj'}
              </ChromeButton>
            ))}
          </span>
          <ChromeButton
            className="go"
            onClick={() =>
              setChordText((x) => `${x.replace(/[-\s]*$/, '')}${x.trim() ? '-' : ''}${bRoot}${bType}-`)
            }
          >
            ADD {bRoot}
            {bType}
          </ChromeButton>
          <ChromeButton
            onClick={() =>
              setChordText((x) => {
                const p = splitChords(x);
                p.pop();
                return p.length ? p.join('-') + '-' : '';
              })
            }
            aria-label="Remove last chord"
          >
            ⌫
          </ChromeButton>
        </div>
      )}

      <div className="pg-wrap" ref={wrapRef} style={{ height: boxH }}>
        <div className="pg-grid" style={{ gridTemplateColumns: `${KEYS}px ${W}px` }}>
          <div className="pg-corner" style={{ height: RULER }}>
            BARS
            <br />
            CHORDS
          </div>
          <canvas className="pg-ruler" ref={rulerRef} />
          <canvas
            className="pg-keys"
            ref={keysRef}
            data-hint="Tap a key to hear it."
            onPointerDown={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              const y = (e.clientY - r.top) * (H / r.height);
              hear(HI - Math.floor(y / rowH));
            }}
          />
          <div className="pg-cell">
            <canvas
              className={`pg-notes tool-${tool}`}
              ref={notesRef}
              data-testid="notes"
              data-notes={notes.length}
              data-chords={(block.chords ?? []).map((c) => c.name).join(' ')}
              onPointerDown={onDown}
              onPointerMove={(e) => {
                onMove(e);
                if (drag.current || e.pointerType === 'touch') return;
                // Show what a press will do: stretch (either edge), move (note body) or draw.
                const pt = point(e, e.currentTarget),
                  k = hit(pt.beat, pt.pitch);
                let c = tool === 'erase' ? 'not-allowed' : tool === 'select' ? 'default' : 'crosshair';
                if (k >= 0 && (tool === 'draw' || tool === 'select')) {
                  const n = notes[k]!;
                  const z = noteZone(pt.x - n.start * ppb, n.length * ppb);
                  c = z === 'body' ? 'grab' : 'ew-resize';
                }
                e.currentTarget.style.cursor = c;
              }}
              onPointerUp={onUp}
              onPointerCancel={onUp}
              data-hint="DRAW: tap an empty spot to add a note, tap a note again to delete it. Drag a note to move it (all selected notes move together); drag either end to stretch it. Ctrl+A selects all."
            />
            {band && (
              <div className="pg-band" style={{ left: band.x, top: band.y, width: band.w, height: band.h }} />
            )}
            <div className="playline" ref={playRef} />
          </div>
          <div className="pg-corner vel">VEL</div>
          <canvas
            className="pg-vel"
            ref={velRef}
            onPointerDown={onVelDown}
            onPointerMove={onVelMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            data-hint="Velocity lane: drag a bar up or down. Dragging a selected note's bar changes all selected notes."
          />
        </div>
      </div>
      {!track.pitched && (
        <p className="hint warn">This track plays drums. Choose a pitched track to write notes.</p>
      )}
    </div>
  );
}
