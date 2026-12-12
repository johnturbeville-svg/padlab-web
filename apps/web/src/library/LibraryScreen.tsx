import { useEffect, useMemo, useRef, useState } from 'react';
import { ChromeButton, GlossPanel, HeartButton, useHint, withKey } from '@padlab/ui-kit';
import {
  CATEGORY_LABEL,
  ensureConsole,
  makeTrack,
  searchCatalog,
  setKit,
  uniqueId,
  type CatalogCategory,
  type CatalogItem,
  type Insert,
  type Song,
} from '@padlab/model';
import { EFFECTS, presetKnobs, type EffectId } from '@padlab/engine';
import type { Manifest } from '@padlab/soundlib';
import { store, useSong, projectFiles } from '../state';
import { library, useLibraryProgress } from '../sounds';
import { chooseKitFiles, chooseKitFolder, forgetKitSamples, useKitSamples } from '../kitSamples';
import { instrumentFromChoice } from '../instruments';
import { buildCatalog, WEB_VRFX } from './catalog';
import { setHeart, useHearts } from './hearts';
import { preview, stopPreview } from './preview';
import { takeLibraryFocus } from './focus';

type Cat = CatalogCategory | 'all' | 'hearted';
const CATS: Cat[] = [
  'all',
  'hearted',
  'generators',
  'vrfx',
  'vstInstruments',
  'effects',
  'vstEffects',
  'kits',
  'samples',
];
const PAGE = 120;
const COLORS = ['#3AA0FF', '#22D3A6', '#B07CFF', '#FF5FA2', '#FFB020', '#7CE0FF', '#5B8CFF', '#8B6CFF'];

const isSound = (k: string) => /^(gm|sampler):/.test(k) || WEB_VRFX.has(k);
const isFx = (k: string) => k.startsWith('fx:') || k.startsWith('preset:');
const canPreview = (k: string) => isSound(k) || k.startsWith('kit:') || k.startsWith('sample:');

/** The library manifest (null until it loads, or if the library isn't built). */
export function useManifest(): Manifest | null {
  const [m, setM] = useState<Manifest | null>(null);
  useEffect(() => void library.loadManifest().then(setM), []);
  return m;
}

/** SOUNDS (W15) — from Library.dc.html: find any sound fast, preview it, heart it, add it. */
/** Kit Samples (Windows): John's own drum samples, picked once per browser and kept in PADLAB, play the GM kits. */
function KitSamplesBox({ say }: { say: (m: string) => void }) {
  const k = useKitSamples();
  const pick = useRef<HTMLInputElement>(null);
  const done = (n: string | null) =>
    n && say(`Kit Samples: “${n}” now plays instead of PADLAB’s own drums where it has a sound.`);
  const fail = (e: unknown) => say(e instanceof Error ? e.message : String(e));
  return (
    <div
      className="lib-kits"
      data-hint="Your own drum samples replace PADLAB’s built-in drums. Name them like “36 Kick Acoustic v1.wav” (v1 = softest) or “Kick_001.wav” (the lowest number plays); a “Kit 2 …” sub-folder is only for Kit 2. PADLAB keeps copies in this browser."
    >
      <span className="plate">KIT SAMPLES</span>
      <p className="hint" style={{ margin: 0 }} data-testid="kit-samples">
        {k.state === 'none'
          ? 'Off: PADLAB’s own kits play.'
          : k.state === 'reading'
            ? `Copying “${k.folder}”…`
            : k.state === 'error'
              ? (k.message ?? 'The samples could not be read.')
              : `“${k.folder}”: ${k.pieces} kit piece${k.pieces === 1 ? '' : 's'}${k.kits.some((n) => n > 0) ? ` (own folders for Kit ${k.kits.filter((n) => n > 0).join(', ')})` : ''}, kept in PADLAB. ${k.message ?? ''}`}
      </p>
      {'showDirectoryPicker' in window && (
        <ChromeButton onClick={() => void chooseKitFolder().then(done).catch(fail)}>
          CHOOSE FOLDER…
        </ChromeButton>
      )}
      <ChromeButton onClick={() => pick.current?.click()}>CHOOSE FILES…</ChromeButton>
      <input
        ref={pick}
        type="file"
        multiple
        accept="audio/*,.wav,.ogg,.flac,.mp3,.aif,.aiff"
        hidden
        data-testid="kit-files"
        onChange={(e) => {
          const list = [...(e.target.files ?? [])];
          e.target.value = '';
          void chooseKitFiles(list).then(done).catch(fail);
        }}
      />
      {k.state !== 'none' && (
        <ChromeButton
          onClick={() =>
            void forgetKitSamples().then(() => say('Kit Samples off: PADLAB’s own kits play again.'))
          }
        >
          FORGET SAMPLES
        </ChromeButton>
      )}
    </div>
  );
}

export function LibraryScreen() {
  const { say } = useHint();
  const manifest = useManifest();
  const song = useSong((s) => s);
  const hearts = useHearts();
  const progress = useLibraryProgress();
  const focus = useRef(takeLibraryFocus());
  const [cat, setCat] = useState<Cat>('all');
  const [query, setQuery] = useState(focus.current?.query ?? '');
  const [selKey, setSelKey] = useState<string | null>(focus.current?.key ?? null);
  const [limit, setLimit] = useState(PAGE);
  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const [target, setTarget] = useState(song.tracks.find((t) => t.pitched)?.id ?? song.tracks[0]?.id ?? '');
  const audioCount = song.arrange.clips.filter((c) => c.audio).length;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const audio = useMemo(() => [...projectFiles.keys()].filter((p) => p.startsWith('audio/')), [audioCount]);
  const all = useMemo(() => buildCatalog(manifest, song, audio), [manifest, song.tracks, audio]); // eslint-disable-line react-hooks/exhaustive-deps
  const counts = useMemo(() => {
    const c = Object.fromEntries(CATS.map((k) => [k, 0])) as Record<Cat, number>;
    for (const i of all) {
      c.all++;
      c[i.category]++;
      if (hearts.has(i.key)) c.hearted++;
    }
    return c;
  }, [all, hearts]);
  const inCat = useMemo(
    () => all.filter((i) => cat === 'all' || (cat === 'hearted' ? hearts.has(i.key) : i.category === cat)),
    [all, cat, hearts],
  );
  const results = useMemo(() => searchCatalog(inCat, query), [inCat, query]);
  const sel = all.find((i) => i.key === selKey) ?? null;
  const track = song.tracks.find((t) => t.id === target) ?? song.tracks[0]!;
  useEffect(() => () => stopPreview(), []);
  useEffect(() => setLimit(PAGE), [cat, query]);

  const play = (i: CatalogItem) => {
    if (playingKey === i.key) {
      stopPreview();
      setPlayingKey(null);
      return;
    }
    setPlayingKey(i.key);
    say(`Preview: ${i.name}${i.tag === 'RECORDED' ? ' (downloading the first time)' : ''}…`);
    void preview(i.key, () => setPlayingKey((k) => (k === i.key ? null : k))).catch(() => {
      setPlayingKey(null);
      say(`${i.name} could not be previewed.`);
    });
  };

  const newTrack = (i: CatalogItem) => {
    store.edit(`Add ${i.name} track`, (d) => {
      const id = uniqueId(
        't',
        d.tracks.map((t) => t.id),
      );
      const tmp = makeTrack(
        id,
        i.name.slice(0, 24),
        COLORS[d.tracks.length % COLORS.length]!,
        { type: 'gm', id: 'gm' },
        true,
      );
      const { instrument, pitched } = instrumentFromChoice(i.key, tmp);
      d.tracks.push({ ...tmp, instrument, pitched });
    });
    say(`Added a ${i.name} track. Find it at the bottom of BEAT GRID.`);
  };
  const putOn = (i: CatalogItem) => {
    store.edit(`Load ${i.name} on ${track.name}`, (d) => {
      const t = d.tracks.find((x) => x.id === track.id)!;
      const { instrument, pitched } = instrumentFromChoice(i.key, t);
      t.instrument = instrument;
      t.pitched = pitched;
      delete t.originalInstrument;
    });
    say(`${track.name} now plays ${i.name}.`);
  };
  const addFx = (i: CatalogItem, owner: string) => {
    const id = (i.parent ?? i.key.slice(3)) as EffectId;
    const def = EFFECTS[id];
    const preset = i.parent ? i.name : def.presets[0]![0];
    const where =
      owner === 'master' ? 'the master' : (song.tracks.find((t) => t.id === owner)?.name ?? owner);
    store.edit(`Add ${def.name} (${preset}) to ${where}`, (d) => {
      const ins: Insert = {
        type: def.vrfx ? 'vrfx' : 'stock',
        id,
        bypass: false,
        preset,
        params: presetKnobs(id, preset),
      };
      ensureConsole(d as Song);
      if (owner === 'master') d.console.master!.inserts.push(ins);
      else d.tracks.find((t) => t.id === owner)?.inserts.push(ins);
    });
    say(`Added ${def.name} “${preset}” to ${where}. Adjust it in MIXER.`);
  };

  return (
    <div className="library">
      <nav className="lib-cats" aria-label="Library categories">
        {CATS.map((c) => (
          <ChromeButton
            key={c}
            on={cat === c}
            onClick={() => setCat(c)}
            data-hint={`Show ${CATEGORY_LABEL[c]}.`}
          >
            <span>{CATEGORY_LABEL[c]}</span>
            <span className="lib-count">{counts[c]}</span>
          </ChromeButton>
        ))}
        <p className="hint" style={{ fontSize: 15 }}>
          VST plugins run in the Windows app. Their songs open here with built-in stand-ins.
        </p>
        <KitSamplesBox say={say} />
      </nav>

      <GlossPanel title={CATEGORY_LABEL[cat].toUpperCase()}>
        <input
          className="input lib-search"
          type="search"
          value={query}
          autoFocus
          placeholder="Search sounds, effects, presets… (try “bass”)"
          aria-label="Search the library"
          onChange={(e) => setQuery(e.target.value)}
          data-hint={withKey('Search as you type, here or from any screen.', 'commands')}
        />
        <div className="lib-list" role="list" aria-label="Library results">
          {results.slice(0, limit).map((i) => (
            <div
              key={i.key}
              role="listitem"
              className={`lib-row${selKey === i.key ? ' sel' : ''}`}
              onClick={() => setSelKey(i.key)}
            >
              {canPreview(i.key) ? (
                <ChromeButton
                  className="lib-play"
                  on={playingKey === i.key}
                  onClick={(e) => {
                    e.stopPropagation();
                    play(i);
                  }}
                  aria-label={`Preview ${i.name}`}
                >
                  {playingKey === i.key ? '■' : '▶'}
                </ChromeButton>
              ) : (
                <span className="lib-play none" />
              )}
              <span className={`lib-tag t-${i.tag.replace(/[^A-Z]/g, '').toLowerCase()}`}>{i.tag}</span>
              <span className="lib-name">
                <b>{i.name}</b>
                <span>{i.desc}</span>
              </span>
              <span onClick={(e) => e.stopPropagation()}>
                <HeartButton
                  on={hearts.has(i.key)}
                  what={i.name}
                  onToggle={() => setHeart(i.key, !hearts.has(i.key), i.name)}
                />
              </span>
              {(isSound(i.key) || isFx(i.key) || i.key.startsWith('kit:')) && (
                <ChromeButton
                  className="lib-add"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelKey(i.key);
                  }}
                  data-hint={`Add ${i.name}: choose where on the right.`}
                >
                  ADD
                </ChromeButton>
              )}
            </div>
          ))}
          {!results.length && (
            <p className="hint">
              {cat === 'hearted' && !query
                ? 'Nothing hearted yet. Tap ♡ on any sound, preset or sample to find it here.'
                : `Nothing matches “${query}”.`}
            </p>
          )}
          {results.length > limit && (
            <ChromeButton onClick={() => setLimit(limit + PAGE)}>
              SHOW MORE ({results.length - limit} more)
            </ChromeButton>
          )}
        </div>
        {!manifest && (
          <p className="hint warn">
            Recorded instruments appear here once the sound library is available (pnpm soundlib on a dev
            computer).
          </p>
        )}
        {progress.map((p) => (
          <p key={p.id} className={`hint${p.error ? ' warn' : ''}`}>
            {p.error ? `${p.name}: ${p.error}` : `Downloading ${p.name}…`}
          </p>
        ))}
      </GlossPanel>

      <GlossPanel title="DETAILS">
        {!sel ? (
          <p className="hint" style={{ marginTop: 0 }}>
            Tap a row to see its details and add it to your song.
          </p>
        ) : (
          <div className="lib-detail" data-testid="lib-detail">
            <div className="lib-dname">
              {sel.name}
              <HeartButton
                on={hearts.has(sel.key)}
                what={sel.name}
                onToggle={() => setHeart(sel.key, !hearts.has(sel.key), sel.name)}
              />
            </div>
            <p className="hint" style={{ marginTop: 4 }}>
              {sel.desc}
            </p>
            <dl className="lib-dl">
              <dt>TYPE</dt>
              <dd>{sel.tag}</dd>
              <dt>FORMAT</dt>
              <dd>{sel.format}</dd>
              {sel.presets !== undefined && (
                <>
                  <dt>PRESETS</dt>
                  <dd>{sel.presets}</dd>
                </>
              )}
              <dt>RUNS ON</dt>
              <dd>{sel.runsOn}</dd>
              {sel.license && (
                <>
                  <dt>LICENCE</dt>
                  <dd>{sel.license}</dd>
                </>
              )}
              <dt>HEARTED</dt>
              <dd>{hearts.has(sel.key) ? 'Yes ♥' : 'No'}</dd>
            </dl>

            {isSound(sel.key) && (
              <div className="lib-actions">
                <ChromeButton
                  className="go"
                  onClick={() => newTrack(sel)}
                  data-hint="Add a new track that plays this sound."
                >
                  + NEW TRACK
                </ChromeButton>
                <TrackPick song={song} value={track.id} onChange={setTarget} />
                <ChromeButton
                  onClick={() => putOn(sel)}
                  data-hint={`Replace ${track.name}'s sound (its pads play it too).`}
                >
                  PUT ON {track.name.toUpperCase()}
                </ChromeButton>
              </div>
            )}
            {sel.key.startsWith('kit:') && (
              <div className="lib-actions">
                <ChromeButton
                  className="go"
                  onClick={() => {
                    store.edit(`Use ${sel.name}`, (d) => setKit(d as Song, Number(sel.key.slice(4))));
                    say(`The kit tracks now play ${sel.name}.`);
                  }}
                >
                  USE ON KIT TRACKS
                </ChromeButton>
              </div>
            )}
            {isFx(sel.key) && (
              <div className="lib-actions">
                <TrackPick song={song} value={track.id} onChange={setTarget} />
                <ChromeButton className="go" onClick={() => addFx(sel, track.id)}>
                  ADD TO {track.name.toUpperCase()}
                </ChromeButton>
                <ChromeButton onClick={() => addFx(sel, 'master')}>ADD TO MASTER</ChromeButton>
              </div>
            )}
            {sel.runsOn === 'Win11 only' && (
              <p className="hint">
                This runs in the Windows app. On the web it arrives with the VR.FX core build.
              </p>
            )}
            {sel.key.startsWith('sample:') && <p className="hint">Use it on an audio lane in SONG.</p>}
          </div>
        )}
      </GlossPanel>
    </div>
  );
}

function TrackPick({ song, value, onChange }: { song: Song; value: string; onChange: (id: string) => void }) {
  return (
    <select className="input" value={value} onChange={(e) => onChange(e.target.value)} aria-label="Track">
      {song.tracks.map((t) => (
        <option key={t.id} value={t.id}>
          {t.name}
        </option>
      ))}
    </select>
  );
}
