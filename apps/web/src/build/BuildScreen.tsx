import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { ChromeButton, ToggleChip } from '@padlab/ui-kit';
import type { Block, Song, Step } from '@padlab/model';
import type { Manifest } from '@padlab/soundlib';
import { stepNoteFor } from '@padlab/engine';
import { store, useSong } from '../state';
import { ensureEngine, getEngine } from '../transport';
import { library } from '../sounds';
import { instrumentLabel } from '../instruments';
import { useScreenActions } from '../actions';
import { Inspector } from './Inspector';

export type PadColors = 'track' | 'random' | 'velocity';
type GridSize = 'overview' | 'standard' | 'big' | 'perform';
const GRID: Record<GridSize, { cols: number; rows: number; label: string }> = {
  overview: { cols: 32, rows: 8, label: 'OVERVIEW 32×8' },
  standard: { cols: 16, rows: 8, label: 'STANDARD 16×8' },
  big: { cols: 8, rows: 6, label: 'BIG 8×6' },
  perform: { cols: 4, rows: 4, label: 'PERFORM 4×4' },
};

const VEL_KEY = 'padlab.velPreset';
const readVel = () => { try { return Number(localStorage.getItem(VEL_KEY)) || 100; } catch { return 100; } };

/** Finds the part for a track in a Block draft, creating it if asked. */
function partOf(b: Block, trackId: string) {
  let p = b.parts.find((x) => x.trackId === trackId);
  if (!p) { p = { trackId, steps: [], notes: [] }; b.parts.push(p); }
  return p;
}

/** A stable "random" colour per pad (the Random pad-colour mode). */
function randomColor(trackId: string, i: number) {
  let h = 2166136261;
  for (const c of trackId + ':' + i) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return `hsl(${(h >>> 0) % 360} 85% 58%)`;
}

export function BuildScreen({ blockIndex, touch }: { blockIndex: number; touch: boolean }) {
  const song = useSong((s) => s);
  const block = song.blocks[blockIndex] ?? song.blocks[0]!;
  const bi = song.blocks.indexOf(block);
  const [selTrack, setSelTrack] = useState(song.tracks[0]!.id);
  const [page, setPage] = useState(0);
  const [mode, setMode] = useState<'toggle' | 'edit'>('toggle');
  const [selStep, setSelStep] = useState<{ t: string; i: number } | null>(null);
  const [colors, setColors] = useState<PadColors>('track');
  const [grid, setGrid] = useState<GridSize>('standard');
  const [velPreset, setVelPresetState] = useState(readVel);
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [padPx, setPadPx] = useState(52);
  // BEAT GRID's footer controls live in the app footer (one footer, as in the mockups).
  const [footSlot, setFootSlot] = useState<HTMLElement | null>(null);
  useEffect(() => setFootSlot(document.getElementById('screen-foot')), []);

  useEffect(() => { void library.loadManifest().then(setManifest); }, []);
  const setVelPreset = (v: number) => { setVelPresetState(v); try { localStorage.setItem(VEL_KEY, String(v)); } catch { /* private mode */ } };

  const size = touch ? GRID[grid] : GRID.standard;
  const cols = Math.min(size.cols, block.lengthSteps);
  const pages = Math.max(1, Math.ceil(block.lengthSteps / cols));
  const pg = Math.min(page, pages - 1);
  const track = song.tracks.find((t) => t.id === selTrack) ?? song.tracks[0]!;

  // Pads fill the space: as wide as the columns allow, and short enough that `size.rows` tracks fit on screen
  // (8 at 1280×720 — the Dell at 150 %). The grid box itself is sized to the space left above the footers.
  const [boxH, setBoxH] = useState<number | undefined>(undefined);
  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const strip = touch && grid === 'perform' ? 0 : 236;
    const fit = () => {
      const zoom = Number(document.body.style.zoom || 1);
      const below = (document.querySelector('.foot')?.getBoundingClientRect().height ?? 120) + 20;
      const availVisual = window.innerHeight - el.getBoundingClientRect().top - below;
      const h = Math.max(200, availVisual / zoom);
      setBoxH(h);
      if (touch && grid === 'perform') {   // finger pads: 4×4, as big as the space allows
        const fpRows = Math.ceil(Math.min(16, song.tracks.length) / 4);
        setPadPx(Math.max(60, Math.floor(Math.min((el.clientWidth - 24 - 3 * 8) / 4, (h - 24 - (fpRows - 1) * 8) / fpRows))));
        return;
      }
      const byWidth = Math.floor((el.clientWidth - 24 - strip - cols * 3) / cols);
      const kitRows = song.kits.length * 44;
      const byHeight = Math.floor((h - 24 - 40 - kitRows) / size.rows) - 3;
      setPadPx(Math.max(44, Math.min(touch ? 140 : 72, byWidth, byHeight)));
    };
    fit();
    const ro = new ResizeObserver(fit); ro.observe(el);
    const foot = document.querySelector('.foot'); if (foot) ro.observe(foot);   // the footer grows when BEAT GRID's controls join it
    window.addEventListener('resize', fit);
    return () => { ro.disconnect(); window.removeEventListener('resize', fit); };
  }, [cols, touch, grid, size.rows, song.kits.length, song.tracks.length]);

  // Playhead: read the engine every frame and light the current column without re-rendering React.
  useEffect(() => {
    let raf = 0, last = -1;
    const tick = () => {
      const st = getEngine()?.status();
      let col = -1;
      if (st?.playing && st.mode === 'block' && Math.round(st.songTick) >= 0) {
        const step = Math.floor(st.songTick / (960 / block.stepsPerBeat)) % block.lengthSteps;
        if (Math.floor(step / cols) === pg) col = step % cols;
      }
      if (col !== last && gridRef.current) {
        gridRef.current.querySelectorAll('.pl-pad.ph').forEach((e) => e.classList.remove('ph'));
        if (col >= 0) gridRef.current.querySelectorAll(`.pl-pad[data-c="${col}"]`).forEach((e) => e.classList.add('ph'));
        last = col;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [block.stepsPerBeat, block.lengthSteps, cols, pg]);

  // ---------- pad painting: tap, or drag across pads; one undo step per gesture ----------
  const paint = useRef<{ on: boolean; seen: Set<string> } | null>(null);
  const preview = (trackId: string, vel: number) => {
    if (getEngine()?.status().playing) return;
    const t = store.get().tracks.find((x) => x.id === trackId)!;
    void ensureEngine().then((e) => e.noteOn(store.get().tracks.indexOf(t), stepNoteFor(t), vel / 127)).catch(() => {});
  };
  const applyPad = (trackId: string, i: number) => {
    const p = paint.current!;
    const key = `${trackId}:${i}`;
    if (p.seen.has(key)) return;
    p.seen.add(key);
    store.edit('pad', (d) => {
      const part = partOf(d.blocks[bi]!, trackId);
      const at = part.steps.findIndex((s) => s.i === i);
      if (p.on && at < 0) part.steps.push({ i, vel: velPreset, chance: 100, ratchet: 1, nudgeMs: 0 });
      if (!p.on && at >= 0) part.steps.splice(at, 1);
    });
    if (p.on) preview(trackId, velPreset);
  };
  const padFrom = (el: Element | null) => {
    const pad = el?.closest('.pl-pad[data-t]') as HTMLElement | null;
    return pad ? { t: pad.dataset.t!, i: Number(pad.dataset.i) } : null;
  };
  const onDown = (e: React.PointerEvent) => {
    const hit = padFrom(e.target as Element);
    if (!hit) return;
    e.preventDefault();
    const t = song.tracks.find((x) => x.id === hit.t)!;
    const lit = !!block.parts.find((p) => p.trackId === hit.t)?.steps.some((s) => s.i === hit.i);
    setSelTrack(hit.t);
    if (mode === 'edit') {
      if (!lit) {
        store.edit(`Add ${t.name} hit on step ${hit.i + 1}`, (d) => {
          partOf(d.blocks[bi]!, hit.t).steps.push({ i: hit.i, vel: velPreset, chance: 100, ratchet: 1, nudgeMs: 0 });
        });
      }
      setSelStep(hit);
      preview(hit.t, velPreset);
      return;
    }
    store.begin(`${lit ? 'Remove' : 'Add'} ${t.name} hits`);
    paint.current = { on: !lit, seen: new Set() };
    applyPad(hit.t, hit.i);
  };
  const onMove = (e: React.PointerEvent) => {
    if (!paint.current) return;
    const hit = padFrom(document.elementFromPoint(e.clientX, e.clientY));
    if (hit) applyPad(hit.t, hit.i);
  };
  const onUp = () => { if (paint.current) { paint.current = null; store.commit(); } };
  useEffect(() => { window.addEventListener('pointerup', onUp); return () => window.removeEventListener('pointerup', onUp); });

  // ---------- Touch Mode action bar ----------
  const clip = useRef<Step[] | null>(null);
  useScreenActions({
    copy: () => { clip.current = structuredClone(block.parts.find((p) => p.trackId === track.id)?.steps ?? []); },
    paste: clip.current ? () => store.edit(`Paste hits onto ${track.name}`, (d) => {
      const part = partOf(d.blocks[bi]!, track.id);
      part.steps = structuredClone(clip.current!).filter((s) => s.i < d.blocks[bi]!.lengthSteps);
    }) : undefined,
    duplicate: block.lengthSteps < 64 ? () => store.edit(`Duplicate ${block.name} to ${(block.lengthSteps * 2) / 16} bars`, (d) => {
      const b = d.blocks[bi]!;
      for (const p of b.parts) {
        p.steps = [...p.steps, ...p.steps.map((s) => ({ ...s, i: s.i + b.lengthSteps }))];
        const beats = b.lengthSteps / b.stepsPerBeat;
        p.notes = [...p.notes, ...p.notes.map((n) => ({ ...n, start: n.start + beats }))];
      }
      b.lengthSteps *= 2;
    }) : undefined,
    delete: () => store.edit(selStep ? `Delete step ${selStep.i + 1}` : `Clear ${track.name} in ${block.name}`, (d) => {
      const part = partOf(d.blocks[bi]!, selStep?.t ?? track.id);
      part.steps = selStep ? part.steps.filter((s) => s.i !== selStep.i) : [];
    }),
  }, [block, track, selStep, bi]);

  // ---------- rows (kit pieces fold under their kit header) ----------
  const rows: Array<{ kind: 'kit'; kitId: string } | { kind: 'track'; id: string }> = [];
  const seenKits = new Set<string>();
  for (const t of song.tracks) {
    if (t.kitId && !seenKits.has(t.kitId)) { seenKits.add(t.kitId); rows.push({ kind: 'kit', kitId: t.kitId }); }
    const kit = t.kitId ? song.kits.find((k) => k.id === t.kitId) : undefined;
    if (!kit?.folded) rows.push({ kind: 'track', id: t.id });
  }
  const anySolo = song.tracks.some((t) => t.solo);
  const mutes = song.tracks.filter((t) => t.mute).length;
  const bypass = song.console.fxBypassAll === true;
  const perform = touch && grid === 'perform';

  const footer = (
<div className="build-foot">
          <ChromeButton onClick={() => wrapRef.current?.scrollBy({ top: -(padPx + 3) * 2, behavior: 'smooth' })} aria-label="Scroll tracks up">▲</ChromeButton>
          <ChromeButton onClick={() => wrapRef.current?.scrollBy({ top: (padPx + 3) * 2, behavior: 'smooth' })} aria-label="Scroll tracks down">▼</ChromeButton>
          <ChromeButton onClick={() => setColors(colors === 'track' ? 'random' : colors === 'random' ? 'velocity' : 'track')}
            data-hint="Pad colours: the track's colour, random colours, or brightness by velocity.">COLORS: {colors.toUpperCase()}</ChromeButton>
          <ChromeButton disabled={!mutes} onClick={() => store.edit('Clear all mutes', (d) => d.tracks.forEach((t) => { t.mute = false; }))}
            data-hint="Unmute every track (Ctrl+Alt+M).">CLEAR ALL MUTES{mutes ? ` (${mutes})` : ''}</ChromeButton>
          <ChromeButton disabled={!anySolo} onClick={() => store.edit('Clear solos', (d) => d.tracks.forEach((t) => { t.solo = false; }))}>CLEAR SOLOS</ChromeButton>
          <ToggleChip label={bypass ? 'ALL FX DISABLED' : 'DISABLE ALL FX'} showState={false} tone="hc" on={bypass}
            hint="Turns every effect off to compare (Ctrl+Alt+B). Sends stay as they are."
            onToggle={() => store.edit(bypass ? 'Turn effects back on' : 'Disable all FX', (d) => { d.console.fxBypassAll = !bypass; })} />
        </div>
  );

  return (
    <div className={`build${touch ? ' touch' : ''}${padPx < 58 ? ' compact' : ''}`}>
      <div className="build-main">
        <div className="toolbar">
          <label className="grp">
            <span className="lab">PATTERN</span>
            <input className="input" value={block.name} aria-label="Pattern name"
              onChange={(e) => store.edit(`Rename Pattern to ${e.target.value}`, (d) => { d.blocks[bi]!.name = e.target.value; })} />
          </label>
          {!perform && (<>
          <span className="grp">
            <span className="lab">LENGTH</span>
            {[16, 32, 64].map((n) => (
              <ChromeButton key={n} on={block.lengthSteps === n} onClick={() => { store.edit(`Set ${block.name} to ${n / 16} bar${n > 16 ? 's' : ''}`, (d) => { d.blocks[bi]!.lengthSteps = n; }); setPage(0); }}>
                {n / 16} BAR{n > 16 ? 'S' : ''}
              </ChromeButton>
            ))}
          </span>
          {pages > 1 && (
            <span className="grp">
              <span className="lab">STEPS</span>
              {Array.from({ length: pages }, (_, p) => (
                <ChromeButton key={p} on={p === pg} onClick={() => setPage(p)}>{p * cols + 1}–{p * cols + cols}</ChromeButton>
              ))}
            </span>
          )}
          <span className="grp">
            <span className="lab">PADS</span>
            <ChromeButton on={mode === 'toggle'} onClick={() => { setMode('toggle'); setSelStep(null); }} data-hint="Tap or drag across pads to add or remove hits.">ADD / REMOVE</ChromeButton>
            <ChromeButton on={mode === 'edit'} onClick={() => setMode('edit')} data-hint="Tap a pad to shape that hit: velocity, chance, ratchet and nudge.">EDIT A STEP</ChromeButton>
          </span>
          </>)}
          {touch && (
            <span className="grp">
              <span className="lab">GRID</span>
              {(Object.keys(GRID) as GridSize[]).map((g) => <ChromeButton key={g} on={grid === g} onClick={() => { setGrid(g); setPage(0); }}>{GRID[g].label}</ChromeButton>)}
            </span>
          )}
          {touch && (
            <span className="grp">
              <span className="lab">NEW HITS</span>
              {[64, 100, 127].map((v) => <ChromeButton key={v} on={velPreset === v} onClick={() => setVelPreset(v)}>{v}</ChromeButton>)}
            </span>
          )}
        </div>

        {touch && !perform && footer}
        <div className="gridwrap" ref={wrapRef} style={{ height: boxH, maxHeight: 'none' }}>
          {perform ? (
            <PerformPads tracks={song.tracks} size={padPx} velocity={velPreset} />
          ) : (
          <div className="pgrid" ref={gridRef} onPointerDown={onDown} onPointerMove={onMove}
            style={{ '--pad': `${padPx}px`, '--cols': cols } as CSSProperties}
            data-hint="Tap a pad to add a hit; drag across pads to paint several. Space plays.">
            <div className={`prow head${perform ? ' perform' : ''}`}>
              {!perform && <div className="strip-h">TRACKS</div>}
              {Array.from({ length: cols }, (_, c) => <div key={c} className={(pg * cols + c) % 4 === 0 ? 'beat' : ''}>{pg * cols + c + 1}</div>)}
            </div>
            {rows.map((r) => {
              if (r.kind === 'kit') {
                const kit = song.kits.find((k) => k.id === r.kitId);
                if (perform) return null;
                return (
                  <div key={r.kitId} className="kithead">
                    <ChromeButton onClick={() => store.edit(`${kit?.folded ? 'Unfold' : 'Fold'} ${kit?.name ?? 'kit'}`, (d) => { const k = d.kits.find((x) => x.id === r.kitId); if (k) k.folded = !k.folded; })}
                      aria-label={kit?.folded ? 'Show kit pieces' : 'Hide kit pieces'}>{kit?.folded ? '▸' : '▾'}</ChromeButton>
                    <span>{(() => { const first = song.tracks.find((x) => x.kitId === r.kitId); return first ? instrumentLabel(first.instrument, manifest) : kit?.name ?? 'Kit'; })()}</span>
                    <span className="badge kit">KIT</span>
                  </div>
                );
              }
              const t = song.tracks.find((x) => x.id === r.id)!;
              const part = block.parts.find((p) => p.trackId === t.id);
              const silenced = anySolo ? !t.solo : t.mute;
              return (
                <div key={t.id} className={`prow${perform ? ' perform' : ''}${silenced ? ' silenced' : ''}`}>
                  {!perform && <TrackStrip song={song} t={t} manifest={manifest} selected={t.id === track.id} bypass={bypass} onSelect={() => setSelTrack(t.id)} />}
                  {Array.from({ length: cols }, (_, c) => {
                    const i = pg * cols + c;
                    const st = part?.steps.find((s) => s.i === i);
                    const color = colors === 'random' ? randomColor(t.id, i) : t.color;
                    const shown = st && colors === 'velocity' ? `color-mix(in srgb, ${color} ${Math.round(20 + (st.vel / 127) * 80)}%, #000)` : color;
                    const sel = selStep?.t === t.id && selStep.i === i;
                    return (
                      <div key={c} role="button" aria-pressed={!!st} aria-label={`${t.name} step ${i + 1}`} data-t={t.id} data-i={i} data-c={c}
                        className={`pl-pad${Math.floor(i / 4) % 2 ? ' alt' : ''}${st ? ' lit' : ''}${sel ? ' sel' : ''}`} style={{ '--c': shown } as CSSProperties}>
                        {st && (st.ratchet > 1 || st.chance < 100) && <span className="rt">{st.ratchet > 1 ? `×${st.ratchet}` : ''}{st.chance < 100 ? ` ${st.chance}%` : ''}</span>}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
          )}
        </div>

        {/* Footer controls: in the app footer on desktop; under the toolbar in Touch Mode (its footer holds the action bar). */}
        {!touch && footSlot && createPortal(footer, footSlot)}
      </div>

      <Inspector song={song} block={block} blockIndex={bi} track={track} selStep={mode === 'edit' ? selStep : null}
        velPreset={velPreset} setVelPreset={setVelPreset} manifest={manifest} />
    </div>
  );
}

function TrackStrip({ song, t, manifest, selected, bypass, onSelect }: {
  song: Song; t: Song['tracks'][number]; manifest: Manifest | null; selected: boolean; bypass: boolean; onSelect: () => void;
}) {
  const feel = t.groove.swingOn || t.groove.humanOn;
  return (
    <div className={`tstrip${selected ? ' sel' : ''}`} onClick={onSelect} data-hint={`Select ${t.name}.`}>
      <span className="chip" style={{ background: t.color }} />
      <div className="tinfo">
        <div className="nm">{t.name}</div>
        <div className="in">{instrumentLabel(t.instrument, manifest)}</div>
        <div className="bd">
          {t.kitId && <span className="badge kit">KIT</span>}
          {t.quickEq.lowCutOn && !bypass && <span className="badge lc">LC</span>}
          {t.quickEq.highCutOn && !bypass && <span className="badge hc">HC</span>}
          {feel && <span className="badge feel">FEEL</span>}
          {t.originalInstrument && <span className="badge vst" title="VST3 on Windows; a built-in sound here">VST3</span>}
        </div>
      </div>
      <div className="ms" onClick={(e) => e.stopPropagation()}>
        <ToggleChip label="M" showState={false} tone="mute" on={t.mute} hint={`Mute ${t.name}`} ariaLabel={`Mute ${t.name}`}
          onToggle={() => store.edit(`${t.mute ? 'Unmute' : 'Mute'} ${t.name}`, (d) => { const x = d.tracks.find((y) => y.id === t.id)!; x.mute = !x.mute; })} />
        <ToggleChip label="S" showState={false} tone="solo" on={t.solo} hint={`Solo ${t.name}`} ariaLabel={`Solo ${t.name}`}
          onToggle={() => store.edit(`${t.solo ? 'Unsolo' : 'Solo'} ${t.name}`, (d) => { const x = d.tracks.find((y) => y.id === t.id)!; x.solo = !x.solo; })} />
      </div>
      <span className="sr">{song.tracks.indexOf(t) + 1}</span>
    </div>
  );
}

/** Perform 4×4: big finger pads that play each track's sound live (recording comes later). */
function PerformPads({ tracks, size, velocity }: { tracks: Song['tracks']; size: number; velocity: number }) {
  const play = (i: number, on: boolean) => {
    const t = tracks[i];
    if (!t) return;
    void ensureEngine().then((e) => (on ? e.noteOn(i, stepNoteFor(t), velocity / 127) : e.noteOff(i, stepNoteFor(t)))).catch(() => {});
  };
  return (
    <div className="perform-pads" style={{ '--fp': `${size}px` } as CSSProperties} data-hint="Finger pads: tap to play each track's sound.">
      {tracks.slice(0, 16).map((t, i) => (
        <button key={t.id} className="fpad" style={{ '--c': t.color } as CSSProperties} aria-label={`Play ${t.name}`}
          onPointerDown={(e) => { e.currentTarget.classList.add('down'); play(i, true); }}
          onPointerUp={(e) => { e.currentTarget.classList.remove('down'); play(i, false); }}
          onPointerLeave={(e) => { if (e.currentTarget.classList.contains('down')) { e.currentTarget.classList.remove('down'); play(i, false); } }}>
          <span>{t.name}</span>
        </button>
      ))}
    </div>
  );
}
