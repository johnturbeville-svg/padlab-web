import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChromeButton, HeartButton } from '@padlab/ui-kit';
import type { Manifest } from '@padlab/soundlib';
import { stepNoteFor } from '@padlab/engine';
import { store } from '../state';
import { ensureEngine, getEngine } from '../transport';
import { library } from '../sounds';
import { choiceKey, instrumentChoices, instrumentFromChoice, instrumentLabel } from '../instruments';
import { setHeart, useHearts } from '../library/hearts';

export interface SoundAction {
  label: string;
  disabled?: boolean;
  run: () => void;
}

let show: ((o: { trackId: string; actions: SoundAction[] } | null) => void) | null = null;

/** The sound menu for a track (Windows SoundPicker): every sound, hearted ones first, a search box. */
export function openSoundPicker(trackId: string, actions: SoundAction[] = []) {
  show?.({ trackId, actions });
}

/** "Track 3" is a name PADLAB gave: choosing a sound names the track after it. */
const autoName = (name: string) => /^Track \d+$/.test(name);

export function SoundPickerHost() {
  const [open, setOpen] = useState<{ trackId: string; actions: SoundAction[] } | null>(null);
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [q, setQ] = useState('');
  const hearts = useHearts();
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    show = (o) => {
      setQ('');
      setOpen(o);
    };
    void library.loadManifest().then(setManifest);
    return () => {
      show = null;
    };
  }, []);
  useEffect(() => {
    if (!open) return;
    search.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(null);
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [open]);
  const track = open ? store.get().tracks.find((t) => t.id === open.trackId) : undefined;
  const groups = useMemo(() => {
    if (!track) return [];
    const all = instrumentChoices(manifest, !!track.kitId);
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const match = (label: string, group: string) => words.every((w) => `${label} ${group}`.toLowerCase().includes(w));
    const hearted = all.flatMap((g) => g.options.filter((o) => hearts.has(o.key) && match(o.label, g.group)));
    const out = all
      .map((g) => ({ group: g.group, options: g.options.filter((o) => match(o.label, g.group)) }))
      .filter((g) => g.options.length);
    return hearted.length ? [{ group: '♥ HEARTED', options: hearted }, ...out] : out;
  }, [track, manifest, q, hearts]);
  if (!open || !track) return null;
  const now = choiceKey(track.instrument);

  const choose = (key: string, label: string) => {
    const ti = store.get().tracks.findIndex((t) => t.id === track.id);
    if (ti < 0) return;
    const { instrument, pitched } = instrumentFromChoice(key, track);
    store.edit(`Load ${label} on ${track.name}`, (d) => {
      const t = d.tracks[ti]!;
      t.instrument = instrument;
      t.pitched = pitched;
      if (t.originalInstrument) delete t.originalInstrument; // the user chose a new sound
      if (autoName(t.name)) t.name = label;
    });
    setOpen(null);
    // hear it once the engine has the new sound
    setTimeout(() => {
      if (getEngine()?.status().playing) return;
      const t = store.get().tracks[ti];
      if (t) void ensureEngine().then((e) => e.noteOn(ti, stepNoteFor(t), 0.8)).catch(() => {});
    }, 350);
  };

  return createPortal(
    <div className="sp-back" onPointerDown={(e) => e.target === e.currentTarget && setOpen(null)}>
      <div className="sp" role="dialog" aria-label={`Sound for ${track.name}`}>
        <header>
          <h2>SOUND · {track.name.toUpperCase()}</h2>
          <span className="sp-now">Now: {instrumentLabel(track.instrument, manifest)}</span>
          <ChromeButton onClick={() => setOpen(null)} aria-label="Close">
            ✕
          </ChromeButton>
        </header>
        <input
          ref={search}
          className="input sp-q"
          placeholder="Search sounds (piano, strings, 808…)"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Search sounds"
        />
        {track.originalInstrument && (
          <p className="hint">On Windows this track plays the VST3 “{track.originalInstrument.id}”. Choosing a sound here replaces it.</p>
        )}
        <div className="sp-list">
          {groups.map((g) => (
            <section key={g.group}>
              <h3>{g.group}</h3>
              {g.options.map((o) => (
                <div key={`${g.group}|${o.key}`} className={`sp-item${o.key === now ? ' on' : ''}`}>
                  <button onClick={() => choose(o.key, o.label)} aria-pressed={o.key === now}>
                    {o.key === now ? '✓ ' : ''}
                    {o.label}
                  </button>
                  <HeartButton on={hearts.has(o.key)} what={o.label} onToggle={() => setHeart(o.key, !hearts.has(o.key), o.label)} />
                </div>
              ))}
            </section>
          ))}
          {!groups.length && <p className="hint">No sound matches “{q}”.</p>}
        </div>
        {open.actions.length > 0 && (
          <footer>
            {open.actions.map((a) => (
              <ChromeButton
                key={a.label}
                disabled={a.disabled}
                onClick={() => {
                  setOpen(null);
                  a.run();
                }}
              >
                {a.label}
              </ChromeButton>
            ))}
          </footer>
        )}
      </div>
    </div>,
    document.body,
  );
}
