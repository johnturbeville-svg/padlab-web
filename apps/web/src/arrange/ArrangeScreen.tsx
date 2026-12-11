import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { ChromeButton, ChromeKnob, GlossPanel, ToggleChip } from '@padlab/ui-kit';
import {
  barBeats,
  blockBars,
  clearRange,
  clipIndexAt,
  copyBlock,
  moveSection,
  placeBlock,
  revoiceBlock,
  sliceClip,
  songLength,
  uniqueId,
  makeTrack,
  type ArrangeClip,
  type Song,
} from '@padlab/model';
import type { Manifest } from '@padlab/soundlib';
import { projectFiles, store, useSong } from '../state';
import { ensureEngine, getEngine } from '../transport';
import { library } from '../sounds';
import { choiceKey, instrumentChoices, instrumentLabel } from '../instruments';
import { useScreenActions } from '../actions';

type Tool = 'draw' | 'select' | 'erase' | 'slice';
const SECTION_NAMES = ['Intro', 'Verse', 'Pre-Chorus', 'Chorus', 'Bridge', 'Breakdown', 'Drop', 'Outro'];
const SECTION_COLORS = [
  '#7CE0FF',
  '#3AA0FF',
  '#8B6CFF',
  '#FF5FA2',
  '#FFB020',
  '#22D3A6',
  '#FF6A3D',
  '#C4C8CE',
];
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
const AUTO_PARAMS = [
  ['fader', 'Volume'],
  ['pan', 'Pan'],
  ['lowCut', 'Low cut'],
  ['highCut', 'High cut'],
] as const;
const NAME_W = 150;

/** Peaks of an audio file for waveform drawing (computed once per file). */
const peakCache = new Map<string, { peaks: Float32Array; secs: number }>();
async function peaksOf(path: string): Promise<{ peaks: Float32Array; secs: number } | null> {
  if (peakCache.has(path)) return peakCache.get(path)!;
  const bytes = projectFiles.get(path);
  if (!bytes) return null;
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
  peakCache.set(path, out);
  return out;
}

export function ArrangeScreen({
  blockIndex,
  setBlockIndex,
  touch,
}: {
  blockIndex: number;
  setBlockIndex: (i: number) => void;
  touch: boolean;
}) {
  const song = useSong((s) => s);
  const block = song.blocks[Math.min(blockIndex, song.blocks.length - 1)]!;
  const [tool, setTool] = useState<Tool>('draw');
  const [sel, setSel] = useState<{ kind: 'clip' | 'section'; i: number } | null>(null);
  const [copyDrag, setCopyDrag] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [sectionName, setSectionName] = useState('Verse');
  const [revoice, setRevoice] = useState<Record<string, string> | null>(null);
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [, setPeaksTick] = useState(0);
  const [msg, setMsg] = useState('');
  const tlRef = useRef<HTMLDivElement>(null),
    playRef = useRef<HTMLDivElement>(null),
    fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    void library.loadManifest().then(setManifest);
  }, []);

  const barW = Math.round(64 * zoom * (touch ? 1.2 : 1));
  const bb = barBeats(song);
  const bars = Math.max(32, songLength(song) + 8);
  const W = bars * barW;
  const laneH = touch ? 76 : 64;
  const loop = song.transport.loop;

  // Waveforms: compute peaks for every audio file in use.
  useEffect(() => {
    for (const c of song.arrange.clips)
      if (c.audio && !peakCache.has(c.audio))
        void peaksOf(c.audio)
          .then(() => setPeaksTick((n) => n + 1))
          .catch(() => {});
  }, [song.arrange.clips]);

  // Playhead across all lanes, from the audio clock (song mode).
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const st = getEngine()?.status(),
        pl = playRef.current;
      if (pl) {
        if (st?.playing && st.mode === 'song') {
          pl.style.display = 'block';
          pl.style.left = `${NAME_W + (st.songTick / (bb * 960)) * barW}px`;
        } else pl.style.display = 'none';
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [barW, bb]);

  // ---------- timeline geometry ----------
  const [boxH, setBoxH] = useState<number>();
  useLayoutEffect(() => {
    const el = tlRef.current;
    if (!el) return;
    const fit = () => {
      const z = Number(document.body.style.zoom || 1),
        foot = document.querySelector('.foot')?.getBoundingClientRect().height ?? 120;
      setBoxH(Math.max(260, (window.innerHeight - el.getBoundingClientRect().top - foot - 40) / z));
    };
    fit();
    const ro = new ResizeObserver(fit);
    const f = document.querySelector('.foot');
    if (f) ro.observe(f);
    window.addEventListener('resize', fit);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, [touch]);

  const barAt = (e: React.PointerEvent | React.MouseEvent, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    return Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * (W / barW)));
  };
  const beatAt = (e: React.PointerEvent | React.MouseEvent, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    return Math.max(0, Math.round(((e.clientX - r.left) / r.width) * (W / barW) * bb * 4) / 4);
  };

  // ---------- drags: move clips (bar snap) and sections ----------
  const drag = useRef<{
    kind: 'clip' | 'section';
    i: number;
    bar0: number;
    start0: number;
    lane0?: string;
    moved: boolean;
  } | null>(null);

  const onLaneDown = (e: React.PointerEvent<HTMLDivElement>, laneId: string, type: 'block' | 'audio') => {
    const el = e.currentTarget,
      bar = barAt(e, el);
    const ci = clipIndexAt(song, laneId, bar);
    if (tool === 'erase') {
      if (ci >= 0) {
        store.edit('Remove clip', (d) => {
          d.arrange.clips.splice(ci, 1);
        });
        setSel(null);
      }
      return;
    }
    if (tool === 'slice') {
      if (ci >= 0)
        store.edit(`Slice clip at bar ${bar + 1}`, (d) => {
          sliceClip(d as Song, ci, bar);
        });
      return;
    }
    if (ci >= 0) {
      setSel({ kind: 'clip', i: ci });
      const c = song.arrange.clips[ci]!;
      if (c.blockId)
        setBlockIndex(
          Math.max(
            0,
            song.blocks.findIndex((b) => b.id === c.blockId),
          ),
        );
      el.setPointerCapture(e.pointerId);
      store.begin(copyDrag ? 'Copy clip' : 'Move clip');
      if (copyDrag)
        store.edit('Copy clip', (d) => {
          d.arrange.clips.push({ ...d.arrange.clips[ci]! });
        });
      drag.current = {
        kind: 'clip',
        i: copyDrag ? song.arrange.clips.length : ci,
        bar0: bar,
        start0: c.startBar,
        lane0: laneId,
        moved: false,
      };
      return;
    }
    if (tool === 'draw' && type === 'block') {
      let idx = -1;
      store.edit(`Place ${block.name} at bar ${bar + 1}`, (d) => {
        idx = placeBlock(d as Song, laneId, block.id, bar);
      });
      setSel({ kind: 'clip', i: idx });
      return;
    }
    setSel(null);
  };
  const onLaneMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.kind !== 'clip') return;
    const bar = barAt(e, e.currentTarget),
      start = Math.max(0, d.start0 + bar - d.bar0);
    // Moving between lanes of the same kind follows the pointer row.
    const row = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest(
      '[data-lane]',
    ) as HTMLElement | null;
    const laneId = row?.dataset.lane,
      type = row?.dataset.type;
    store.edit('Move clip', (s) => {
      const c = s.arrange.clips[d.i];
      if (!c) return;
      c.startBar = start;
      if (laneId && type === (c.audio ? 'audio' : 'block')) c.laneId = laneId;
    });
    d.moved = true;
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.kind === 'clip') {
      // Dropped on top of others: the moved clip wins its bars.
      const c = store.get().arrange.clips[d.i];
      if (c && d.moved)
        store.edit('Move clip', (s) => {
          const moved = s.arrange.clips.splice(d.i, 1)[0]!;
          clearRange(s as Song, moved.laneId, moved.startBar, moved.startBar + moved.lengthBars);
          s.arrange.clips.push(moved);
        });
      store.commit();
      if (c && d.moved) setSel({ kind: 'clip', i: store.get().arrange.clips.length - 1 });
    }
    if (d.kind === 'section') store.commit();
  };
  useEffect(() => {
    window.addEventListener('pointerup', onUp);
    return () => window.removeEventListener('pointerup', onUp);
  });

  const onSectionDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = e.currentTarget,
      bar = barAt(e, el);
    const si = song.arrange.sections.findIndex((s) => bar >= s.startBar && bar < s.startBar + s.lengthBars);
    if (tool === 'erase') {
      if (si >= 0)
        store.edit('Remove section', (d) => {
          d.arrange.sections.splice(si, 1);
        });
      return;
    }
    if (si >= 0) {
      setSel({ kind: 'section', i: si });
      el.setPointerCapture(e.pointerId);
      store.begin(
        copyDrag ? `Copy ${song.arrange.sections[si]!.name}` : `Move ${song.arrange.sections[si]!.name}`,
      );
      drag.current = {
        kind: 'section',
        i: si,
        bar0: bar,
        start0: song.arrange.sections[si]!.startBar,
        moved: false,
      };
      return;
    }
    if (tool === 'draw') {
      const color = SECTION_COLORS[SECTION_NAMES.indexOf(sectionName)] ?? '#C4C8CE';
      store.edit(`Add ${sectionName} section`, (d) => {
        d.arrange.sections.push({ name: sectionName, startBar: bar, lengthBars: 4, color });
        d.arrange.sections.sort((a, b) => a.startBar - b.startBar);
      });
    }
  };
  const onSectionMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.kind !== 'section') return;
    const bar = barAt(e, e.currentTarget),
      to = Math.max(0, d.start0 + bar - d.bar0);
    const cur = store.get().arrange.sections[d.i];
    if (!cur || cur.startBar === to) return;
    if (copyDrag && !d.moved) {
      // First step of a copy-drag: copy once, then keep moving the copy.
      store.edit('Copy section', (s) => {
        moveSection(s as Song, d.i, to, true);
      });
      d.i = store.get().arrange.sections.length - 1;
      d.moved = true;
      return;
    }
    store.edit('Move section', (s) => {
      moveSection(s as Song, d.i, to);
    });
    d.moved = true;
  };

  // ---------- automation lanes ----------
  const onAutoDown = (e: React.PointerEvent<SVGSVGElement>, ai: number) => {
    const el = e.currentTarget as unknown as HTMLElement,
      r = el.getBoundingClientRect();
    const beat = beatAt(e, el),
      v = Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / r.height));
    const pts = song.arrange.automation[ai]!.points;
    const near = pts.findIndex(([b]) => Math.abs((b - beat) / bb) * barW < 10);
    if (tool === 'erase') {
      if (near >= 0)
        store.edit('Remove automation point', (d) => {
          d.arrange.automation[ai]!.points.splice(near, 1);
        });
      return;
    }
    el.setPointerCapture(e.pointerId);
    store.begin('Change automation');
    let idx = near;
    if (idx < 0) {
      store.edit('Add automation point', (d) => {
        d.arrange.automation[ai]!.points.push([beat, v]);
        d.arrange.automation[ai]!.points.sort((a, b) => a[0] - b[0]);
      });
      idx = store.get().arrange.automation[ai]!.points.findIndex(([b, x]) => b === beat && x === v);
    }
    autoDrag.current = { ai, idx };
  };
  const autoDrag = useRef<{ ai: number; idx: number } | null>(null);
  const onAutoMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = autoDrag.current;
    if (!d) return;
    const el = e.currentTarget as unknown as HTMLElement,
      r = el.getBoundingClientRect();
    const beat = beatAt(e, el),
      v = Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / r.height));
    store.edit('Change automation', (s) => {
      const p = s.arrange.automation[d.ai]!.points[d.idx];
      if (p) {
        p[0] = beat;
        p[1] = v;
      }
    });
  };
  const onAutoUp = () => {
    if (autoDrag.current) {
      autoDrag.current = null;
      store.edit('Change automation', (s) =>
        s.arrange.automation.forEach((a) => a.points.sort((x, y) => x[0] - y[0])),
      );
      store.commit();
    }
  };

  // ---------- loop range: drag across the ruler ----------
  const loopDrag = useRef<number | null>(null);
  const onRulerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const bar = barAt(e, e.currentTarget);
    e.currentTarget.setPointerCapture(e.pointerId);
    loopDrag.current = bar;
    store.begin('Set loop range');
    store.edit('Set loop range', (d) => {
      d.transport.loop = { on: true, startBar: bar, endBar: bar + 1 };
    });
  };
  const onRulerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const a = loopDrag.current;
    if (a === null) return;
    const bar = barAt(e, e.currentTarget);
    store.edit('Set loop range', (d) => {
      d.transport.loop.startBar = Math.min(a, bar);
      d.transport.loop.endBar = Math.max(a, bar) + 1;
    });
  };
  const onRulerUp = () => {
    if (loopDrag.current !== null) {
      loopDrag.current = null;
      store.commit();
    }
  };

  // ---------- commands ----------
  const addLane = (type: 'block' | 'audio') =>
    store.edit(`Add ${type === 'audio' ? 'audio' : 'Pattern'} lane`, (d) => {
      const id = uniqueId(
        type === 'audio' ? 'A' : 'L',
        d.arrange.lanes.map((l) => l.id),
      );
      if (type === 'audio') {
        const tid = uniqueId(
          'a',
          d.tracks.map((t) => t.id),
        );
        const n = d.arrange.lanes.filter((l) => l.type === 'audio').length + 1;
        d.tracks.push(makeTrack(tid, `Audio ${n}`, '#C4C8CE', { type: 'audio', id: 'audio' }, false));
        d.arrange.lanes.push({ id, name: `Audio ${n}`, type: 'audio', trackId: tid });
      } else
        d.arrange.lanes.push({
          id,
          name: `Lane ${d.arrange.lanes.filter((l) => l.type === 'block').length + 1}`,
          type: 'block',
        });
    });

  const importAudio = async (files: FileList | File[], atBar?: number, laneId?: string) => {
    for (const file of Array.from(files)) {
      if (!/\.(wav|mp3|flac|aiff?|ogg|opus|m4a)$/i.test(file.name)) {
        setMsg(`${file.name}: not an audio file PADLAB can read.`);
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
        setMsg(`${file.name}: this browser can't decode it.`);
        continue;
      }
      const secs = info?.secs ?? 4,
        barSecs = (60 / song.transport.bpm) * bb;
      store.edit(`Import ${file.name}`, (d) => {
        let lane = laneId
          ? d.arrange.lanes.find((l) => l.id === laneId && l.type === 'audio')
          : d.arrange.lanes.find((l) => l.type === 'audio');
        if (!lane) {
          const tid = uniqueId(
              'a',
              d.tracks.map((t) => t.id),
            ),
            id = uniqueId(
              'A',
              d.arrange.lanes.map((l) => l.id),
            );
          d.tracks.push(
            makeTrack(tid, base.replace(/\.[^.]+$/, ''), '#C4C8CE', { type: 'audio', id: 'audio' }, false),
          );
          d.arrange.lanes.push({ id, name: base.replace(/\.[^.]+$/, ''), type: 'audio', trackId: tid });
          lane = d.arrange.lanes[d.arrange.lanes.length - 1]!;
        }
        const clip: ArrangeClip = {
          laneId: lane.id,
          audio: path,
          startBar: atBar ?? 0,
          lengthBars: Math.max(1, Math.ceil(secs / barSecs - 1e-6)),
          gainDb: 0,
        };
        clearRange(d as Song, lane.id, clip.startBar, clip.startBar + clip.lengthBars);
        d.arrange.clips.push(clip);
      });
      setMsg(`Imported ${file.name} (${secs.toFixed(1)} s).`);
      void ensureEngine();
    }
  };

  const selClip = sel?.kind === 'clip' ? song.arrange.clips[sel.i] : undefined;
  const editClip = (label: string, fn: (c: ArrangeClip) => void) =>
    store.edit(label, (d) => {
      const c = d.arrange.clips[sel!.i];
      if (c) fn(c);
    });

  useScreenActions(
    {
      duplicate: selClip
        ? () =>
            store.edit('Duplicate clip', (d) => {
              const c = d.arrange.clips[sel!.i]!;
              const copy = { ...c, startBar: c.startBar + c.lengthBars };
              clearRange(d as Song, copy.laneId, copy.startBar, copy.startBar + copy.lengthBars);
              d.arrange.clips.push(copy);
            })
        : undefined,
      delete: sel
        ? () => {
            store.edit(sel.kind === 'clip' ? 'Remove clip' : 'Remove section', (d) => {
              (sel.kind === 'clip' ? d.arrange.clips : d.arrange.sections).splice(sel.i, 1);
            });
            setSel(null);
          }
        : undefined,
    },
    [sel, selClip],
  );

  // ---------- render helpers ----------
  const partsSummary = (b: Song['blocks'][number]) => {
    const n = b.parts.filter((p) => p.steps.length || p.notes.length).length;
    return `${n} part${n === 1 ? '' : 's'} · ${blockBars(song, b)} bar${blockBars(song, b) > 1 ? 's' : ''}`;
  };
  const trackFor = (laneTrack?: string) => song.tracks.find((t) => t.id === laneTrack);
  const blockLanes = song.arrange.lanes.filter((l) => l.type === 'block');
  const audioLanes = song.arrange.lanes.filter((l) => l.type === 'audio');
  const len = songLength(song);

  return (
    <div className="arrange">
      <div className="arr-side">
        <GlossPanel title="PATTERNS">
          <div className="row" style={{ marginBottom: 10 }}>
            <ChromeButton
              onClick={() => {
                store.edit('New Pattern', (d) => {
                  const id = uniqueId(
                    'b',
                    d.blocks.map((b) => b.id),
                  );
                  d.blocks.push({
                    id,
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
              }}
            >
              + NEW
            </ChromeButton>
            <ChromeButton
              onClick={() => {
                store.edit(`Copy ${block.name}`, (d) => {
                  copyBlock(d as Song, block.id);
                });
                setBlockIndex(blockIndex + 1);
              }}
            >
              COPY
            </ChromeButton>
            <ChromeButton
              onClick={() => setRevoice({ ...block.voicing })}
              data-hint="Same notes, new sounds: makes a new Pattern."
            >
              RE-VOICE
            </ChromeButton>
            <ChromeButton
              disabled={song.blocks.length < 2}
              onClick={() => {
                store.edit(`Delete ${block.name}`, (d) => {
                  d.arrange.clips = d.arrange.clips.filter((c) => c.blockId !== block.id);
                  d.blocks = d.blocks.filter((b) => b.id !== block.id);
                });
                setBlockIndex(0);
                setSel(null);
              }}
            >
              DELETE
            </ChromeButton>
          </div>
          <div className="blist">
            {song.blocks.map((b, i) => (
              <button
                key={b.id}
                className={`bitem${b.id === block.id ? ' sel' : ''}`}
                onClick={() => setBlockIndex(i)}
                data-hint={`Select ${b.name}; DRAW places it on a lane.`}
              >
                <span className="sw" style={{ background: b.color }} />
                <span>
                  <span className="t">{b.name}</span>
                  <span className="s">
                    {partsSummary(b)}
                    {Object.keys(b.voicing ?? {}).length ? ' · re-voiced' : ''}
                  </span>
                </span>
              </button>
            ))}
          </div>
          <p className="hint">
            Pick a Pattern, then tap a lane with DRAW to place it. EDIT IN BEAT GRID: press F6.
          </p>
        </GlossPanel>
        {selClip && <ClipInspector clip={selClip} song={song} edit={editClip} />}
      </div>

      <div className="arr-main">
        <div className="toolbar">
          <span className="grp">
            <span className="lab">TOOL</span>
            {(['draw', 'select', 'erase', 'slice'] as Tool[]).map((t) => (
              <ChromeButton key={t} on={tool === t} onClick={() => setTool(t)}>
                {t.toUpperCase()}
              </ChromeButton>
            ))}
          </span>
          <ToggleChip
            label="DRAG COPIES"
            on={copyDrag}
            hint="When on, dragging a clip or section copies it instead of moving it."
            onToggle={() => setCopyDrag(!copyDrag)}
          />
          <span className="grp">
            <span className="lab">SECTION</span>
            <select
              className="input"
              value={sectionName}
              onChange={(e) => setSectionName(e.target.value)}
              aria-label="Section name"
            >
              {SECTION_NAMES.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </span>
          <ChromeButton onClick={() => addLane('block')}>+ PATTERN LANE</ChromeButton>
          <ChromeButton onClick={() => addLane('audio')}>+ AUDIO LANE</ChromeButton>
          <ChromeButton
            onClick={() => fileRef.current?.click()}
            data-hint="Import WAV, MP3, FLAC, AIFF or OGG — or drop files on the timeline."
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
              if (e.target.files) void importAudio(e.target.files);
              e.target.value = '';
            }}
          />
          <span className="grp">
            <span className="lab">AUTOMATION</span>
            <select
              className="input"
              value=""
              aria-label="Add automation lane"
              onChange={(e) => {
                if (!e.target.value) return;
                const target = e.target.value;
                if (!song.arrange.automation.some((a) => a.target === target))
                  store.edit(`Add automation: ${e.target.selectedOptions[0]?.textContent}`, (d) => {
                    d.arrange.automation.push({ target, points: [] });
                  });
              }}
            >
              <option value="">+ ADD LANE…</option>
              {song.tracks.map((t) =>
                AUTO_PARAMS.map(([p, l]) => (
                  <option key={`${t.id}.${p}`} value={`${t.id}.${p}`}>
                    {t.name} · {l}
                  </option>
                )),
              )}
            </select>
          </span>
          <ToggleChip
            label="LOOP"
            on={loop.on}
            hint="Loop the range dragged on the bar ruler."
            onToggle={() =>
              store.edit(`Loop ${loop.on ? 'off' : 'on'}`, (d) => {
                d.transport.loop.on = !d.transport.loop.on;
              })
            }
          />
          <ChromeButton
            className="go"
            onClick={() =>
              void ensureEngine().then((e) =>
                e.play({ mode: 'song', block: 0, startTick: loop.on ? loop.startBar * bb * 960 : 0 }),
              )
            }
          >
            ▶ PLAY SONG
          </ChromeButton>
          <span className="grp">
            <span className="lab">ZOOM</span>
            <ChromeButton onClick={() => setZoom((z) => Math.max(0.4, z / 1.25))} aria-label="Zoom out">
              −
            </ChromeButton>
            <ChromeButton onClick={() => setZoom((z) => Math.min(3, z * 1.25))} aria-label="Zoom in">
              +
            </ChromeButton>
          </span>
          <span className="pl-lcd inline">
            <span className="pl-lcd-l">SONG&nbsp;</span>
            <span className="pl-lcd-v" data-testid="song-bars">
              {len} BAR{len === 1 ? '' : 'S'}
            </span>
          </span>
        </div>

        {/* Mini-map: the whole song; tap to jump there */}
        <div
          className="minimap"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            tlRef.current?.scrollTo({ left: ((e.clientX - r.left) / r.width) * W - 200, behavior: 'smooth' });
          }}
          data-hint="Song overview: tap to jump the timeline there."
        >
          {song.arrange.clips.map((c, i) => {
            const b = song.blocks.find((x) => x.id === c.blockId);
            return (
              <span
                key={i}
                style={{
                  left: `${(c.startBar / bars) * 100}%`,
                  width: `${(c.lengthBars / bars) * 100}%`,
                  background: b?.color ?? '#C4C8CE',
                }}
              />
            );
          })}
        </div>

        <div
          className="arr-tl"
          ref={tlRef}
          style={{ height: boxH }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const row = (e.target as HTMLElement).closest('[data-lane]') as HTMLElement | null;
            const r = row?.getBoundingClientRect();
            const bar = r ? Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * (W / barW))) : 0;
            void importAudio(
              e.dataTransfer.files,
              bar,
              row?.dataset.type === 'audio' ? row.dataset.lane : undefined,
            );
          }}
        >
          <div
            className="tl-in"
            style={{ width: NAME_W + W, '--barW': `${barW}px`, '--laneH': `${laneH}px` } as CSSProperties}
          >
            <div className="playline" ref={playRef} />
            <div className="tl-row tl-ruler">
              <div className="tl-name">BAR</div>
              <div
                className="tl-bars ruler"
                style={{ width: W }}
                onPointerDown={onRulerDown}
                onPointerMove={onRulerMove}
                onPointerUp={onRulerUp}
                data-hint="Drag across the bar numbers to set the loop range."
              >
                {loop.on && (
                  <div
                    className="loopband"
                    style={{ left: loop.startBar * barW, width: (loop.endBar - loop.startBar) * barW }}
                  />
                )}
                {Array.from({ length: bars }, (_, i) => (
                  <div key={i} className={`tl-bar${i % 4 === 0 ? ' b4' : ''}`} style={{ left: i * barW }}>
                    {(i % 4 === 0 || barW >= 48) && <span>{i + 1}</span>}
                  </div>
                ))}
              </div>
            </div>
            <div className="tl-row">
              <div className="tl-name">SECTIONS</div>
              <div
                className="tl-bars sections"
                style={{ width: W }}
                onPointerDown={onSectionDown}
                onPointerMove={onSectionMove}
                data-hint="DRAW adds the chosen section (4 bars). Drag a section to move everything inside it; turn on DRAG COPIES to copy."
              >
                {song.arrange.sections.map((s, i) => (
                  <div
                    key={i}
                    className={`section${sel?.kind === 'section' && sel.i === i ? ' sel' : ''}`}
                    style={
                      {
                        left: s.startBar * barW + 1,
                        width: s.lengthBars * barW - 3,
                        '--c': s.color,
                      } as CSSProperties
                    }
                  >
                    <span>{s.name}</span>
                  </div>
                ))}
              </div>
            </div>
            {[...blockLanes, ...audioLanes].map((l) => (
              <div className="tl-row" key={l.id}>
                <div className="tl-name">{l.type === 'audio' ? `🎙 ${l.name}` : l.name}</div>
                <div
                  className="tl-bars"
                  data-lane={l.id}
                  data-type={l.type}
                  style={{ width: W, height: laneH }}
                  onPointerDown={(e) => onLaneDown(e, l.id, l.type)}
                  onPointerMove={onLaneMove}
                >
                  {Array.from({ length: bars }, (_, i) => (
                    <div key={i} className={`tl-bar${i % 4 === 0 ? ' b4' : ''}`} style={{ left: i * barW }} />
                  ))}
                  {song.arrange.clips.map((c, ci) => {
                    if (c.laneId !== l.id) return null;
                    const b = c.blockId ? song.blocks.find((x) => x.id === c.blockId) : undefined;
                    const isSel = sel?.kind === 'clip' && sel.i === ci;
                    return (
                      <div
                        key={ci}
                        className={`clip${isSel ? ' sel' : ''}${c.audio ? ' audio' : ''}`}
                        data-clip={ci}
                        style={
                          {
                            left: c.startBar * barW + 1,
                            width: c.lengthBars * barW - 3,
                            '--c': b?.color ?? trackFor(l.trackId)?.color ?? '#C4C8CE',
                          } as CSSProperties
                        }
                      >
                        {c.audio ? <Waveform path={c.audio} clip={c} song={song} /> : null}
                        <span>
                          {b?.name ?? c.audio?.replace(/^audio\//, '') ?? '?'}
                          {c.reverse ? ' ⟲' : ''}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
            {song.arrange.automation.map((a, ai) => {
              const [tid, param] = a.target.split('.');
              const t = song.tracks.find((x) => x.id === tid);
              const pts = a.points
                .map(([b, v]) => `${(b / bb) * barW},${(1 - v) * (laneH - 8) + 4}`)
                .join(' ');
              return (
                <div className="tl-row" key={a.target}>
                  <div className="tl-name auto">
                    {t?.name ?? tid}
                    <br />
                    <small>{AUTO_PARAMS.find(([p]) => p === param)?.[1]}</small>
                    <button
                      className="x"
                      aria-label="Remove automation lane"
                      onClick={() =>
                        store.edit('Remove automation lane', (d) => {
                          d.arrange.automation.splice(ai, 1);
                        })
                      }
                    >
                      ✕
                    </button>
                  </div>
                  <svg
                    className="tl-bars autolane"
                    width={W}
                    height={laneH}
                    onPointerDown={(e) => onAutoDown(e, ai)}
                    onPointerMove={onAutoMove}
                    onPointerUp={onAutoUp}
                    data-hint="Tap to add a point, drag to move it; ERASE removes points."
                  >
                    {a.points.length > 0 && (
                      <polyline
                        points={`0,${(1 - a.points[0]![1]) * (laneH - 8) + 4} ${pts} ${W},${(1 - a.points[a.points.length - 1]![1]) * (laneH - 8) + 4}`}
                        fill="none"
                        stroke="var(--lcd-value)"
                        strokeWidth="2.5"
                      />
                    )}
                    {a.points.map(([b, v], pi) => (
                      <circle
                        key={pi}
                        cx={(b / bb) * barW}
                        cy={(1 - v) * (laneH - 8) + 4}
                        r={touch ? 9 : 6}
                        fill="#fff"
                        stroke="#111"
                      />
                    ))}
                  </svg>
                </div>
              );
            })}
          </div>
        </div>

        {msg && <p className="hint">{msg}</p>}
      </div>

      {revoice && (
        <div className="modal" role="dialog" aria-modal="true" aria-label={`Re-voice ${block.name}`}>
          <GlossPanel title={`RE-VOICE · ${block.name}`}>
            <p className="hint" style={{ marginTop: 0 }}>
              Same notes and rhythm, new sounds. Tap a part to try the next sound, or pick one.
            </p>
            {block.parts
              .filter((p) => p.steps.length || p.notes.length)
              .map((p) => {
                const t = song.tracks.find((x) => x.id === p.trackId);
                if (!t) return null;
                const current = revoice[t.id] ?? choiceKey(t.instrument);
                const options = instrumentChoices(manifest, !!t.kitId).flatMap((g) => g.options);
                const cycle = () => {
                  const i = options.findIndex((o) => o.key === current);
                  setRevoice({ ...revoice, [t.id]: options[(i + 1) % options.length]!.key });
                };
                return (
                  <div className="row revoice-row" key={t.id}>
                    <ChromeButton onClick={cycle} data-hint="Try the next sound.">
                      {t.name}
                    </ChromeButton>
                    <select
                      className="input"
                      value={current}
                      onChange={(e) => setRevoice({ ...revoice, [t.id]: e.target.value })}
                      aria-label={`Sound for ${t.name}`}
                    >
                      {instrumentChoices(manifest, !!t.kitId).map((g) => (
                        <optgroup key={g.group} label={g.group}>
                          {g.options.map((o) => (
                            <option key={o.key} value={o.key}>
                              {o.label}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                    <span className="hint" style={{ margin: 0 }}>
                      was {instrumentLabel(t.instrument, manifest)}
                    </span>
                  </div>
                );
              })}
            <div className="row" style={{ marginTop: 12 }}>
              <ChromeButton
                className="go"
                onClick={() => {
                  const changed = Object.fromEntries(
                    Object.entries(revoice).filter(
                      ([tid, key]) => key !== choiceKey(song.tracks.find((t) => t.id === tid)!.instrument),
                    ),
                  );
                  store.edit(`Re-voice ${block.name}`, (d) => {
                    revoiceBlock(d as Song, block.id, changed);
                  });
                  setRevoice(null);
                  setBlockIndex(blockIndex + 1);
                }}
              >
                CREATE PATTERN
              </ChromeButton>
              <ChromeButton onClick={() => setRevoice(null)}>CANCEL</ChromeButton>
            </div>
          </GlossPanel>
        </div>
      )}
    </div>
  );
}

function Waveform({ path, clip, song }: { path: string; clip: ArrangeClip; song: Song }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const info = peakCache.get(path);
  useLayoutEffect(() => {
    const cv = ref.current;
    if (!cv || !info) return;
    const w = cv.clientWidth,
      h = cv.clientHeight,
      dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = w * dpr;
    cv.height = h * dpr;
    const c = cv.getContext('2d')!;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, h);
    const barSecs = (60 / song.transport.bpm) * barBeats(song),
      rate = clip.sourceBpm ? song.transport.bpm / clip.sourceBpm : 1;
    const secs = clip.lengthBars * barSecs * rate,
      from = clip.trimStart ?? 0;
    c.fillStyle = 'rgba(0,0,0,.7)';
    for (let x = 0; x < w; x++) {
      let t = from + (x / w) * secs;
      if (clip.reverse) t = info.secs - t;
      const i = Math.floor((t / info.secs) * info.peaks.length);
      const p = i >= 0 && i < info.peaks.length ? info.peaks[i]! : 0;
      const g = Math.pow(10, (clip.gainDb ?? 0) / 20);
      const hh = Math.min(1, p * g) * (h / 2 - 2);
      c.fillRect(x, h / 2 - hh, 1, hh * 2);
    }
  }, [info, clip, song.transport.bpm, song]);
  return <canvas ref={ref} className="wave" />;
}

function ClipInspector({
  clip,
  song,
  edit,
}: {
  clip: ArrangeClip;
  song: Song;
  edit: (label: string, fn: (c: ArrangeClip) => void) => void;
}) {
  const b = clip.blockId ? song.blocks.find((x) => x.id === clip.blockId) : undefined;
  return (
    <GlossPanel title={b ? `CLIP · ${b.name}` : `AUDIO CLIP · ${clip.audio?.replace(/^audio\//, '')}`}>
      <div className="row">
        <span className="plate">
          BAR {clip.startBar + 1} · {clip.lengthBars} BAR{clip.lengthBars > 1 ? 'S' : ''}
        </span>
        <ChromeButton
          onClick={() =>
            edit('Move clip left', (c) => {
              c.startBar = Math.max(0, c.startBar - 1);
            })
          }
          aria-label="Move left"
        >
          ◀
        </ChromeButton>
        <ChromeButton
          onClick={() =>
            edit('Move clip right', (c) => {
              c.startBar += 1;
            })
          }
          aria-label="Move right"
        >
          ▶
        </ChromeButton>
        <ChromeButton
          onClick={() =>
            edit('Shorten clip', (c) => {
              c.lengthBars = Math.max(1, c.lengthBars - 1);
            })
          }
        >
          SHORTER
        </ChromeButton>
        <ChromeButton
          onClick={() =>
            edit('Lengthen clip', (c) => {
              c.lengthBars += 1;
            })
          }
        >
          LONGER
        </ChromeButton>
      </div>
      {clip.audio && (
        <div className="knobs" style={{ marginTop: 10 }}>
          <ClipKnob
            label="GAIN"
            value={clip.gainDb ?? 0}
            min={-24}
            max={12}
            step={0.5}
            fmt={(v) => `${v > 0 ? '+' : ''}${v} dB`}
            undo="Clip gain"
            set={(c, v) => {
              c.gainDb = v;
            }}
            edit={edit}
          />
          <ClipKnob
            label="FADE IN"
            value={clip.fadeIn ?? 0}
            min={0}
            max={8}
            step={0.25}
            fmt={(v) => `${v} beats`}
            undo="Fade in"
            set={(c, v) => {
              c.fadeIn = v;
            }}
            edit={edit}
          />
          <ClipKnob
            label="FADE OUT"
            value={clip.fadeOut ?? 0}
            min={0}
            max={8}
            step={0.25}
            fmt={(v) => `${v} beats`}
            undo="Fade out"
            set={(c, v) => {
              c.fadeOut = v;
            }}
            edit={edit}
          />
          <ClipKnob
            label="TRIM START"
            value={clip.trimStart ?? 0}
            min={0}
            max={60}
            step={0.05}
            fmt={(v) => `${v.toFixed(2)} s`}
            undo="Trim start"
            set={(c, v) => {
              c.trimStart = v;
            }}
            edit={edit}
          />
          <div className="col">
            <ToggleChip
              label="REVERSE"
              on={!!clip.reverse}
              onToggle={() =>
                edit(clip.reverse ? 'Play forwards' : 'Reverse clip', (c) => {
                  c.reverse = !c.reverse;
                })
              }
            />
            <ToggleChip
              label="FIT TO TEMPO"
              on={!!clip.sourceBpm}
              hint="Plays the file at the song tempo. Enter the file's own tempo; speed and pitch change together."
              onToggle={() =>
                edit(clip.sourceBpm ? 'Fit to tempo off' : 'Fit to tempo on', (c) => {
                  if (c.sourceBpm) delete c.sourceBpm;
                  else c.sourceBpm = song.transport.bpm;
                })
              }
            />
          </div>
          {clip.sourceBpm !== undefined && (
            <ClipKnob
              label="FILE BPM"
              value={clip.sourceBpm}
              min={40}
              max={240}
              step={1}
              fmt={(v) => `${v}`}
              undo="File tempo"
              set={(c, v) => {
                c.sourceBpm = v;
              }}
              edit={edit}
            />
          )}
        </div>
      )}
    </GlossPanel>
  );
}

function ClipKnob({
  label,
  value,
  min,
  max,
  step,
  fmt,
  undo,
  set,
  edit,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  fmt: (v: number) => string;
  undo: string;
  set: (c: ArrangeClip, v: number) => void;
  edit: (label: string, fn: (c: ArrangeClip) => void) => void;
}) {
  return (
    <ChromeKnob
      label={label}
      value={value}
      min={min}
      max={max}
      step={step}
      format={fmt}
      onBegin={() => store.begin(undo)}
      onChange={(v) => edit(undo, (c) => set(c, v))}
      onCommit={() => store.commit()}
    />
  );
}
