import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChromeButton, HeartButton } from '@padlab/ui-kit';
import type { Manifest } from '@padlab/soundlib';
import { stepNoteFor } from '@padlab/engine';
import { store } from '../state';
import { ensureEngine, getEngine } from '../transport';
import { library, readySound } from '../sounds';
import {
  applyChoice,
  choiceKey,
  instrumentChoices,
  instrumentFromChoice,
  instrumentLabel,
} from '../instruments';
import { setHeart, useHearts } from '../library/hearts';
import { preview, stopPreview } from '../library/preview';
import { rememberStandIn } from '../vault/importMap';
import { regroup, type Song } from '@padlab/model';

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

export function SoundPickerHost() {
  const [open, setOpen] = useState<{ trackId: string; actions: SoundAction[] } | null>(null);
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [q, setQ] = useState('');
  // Windows C16: a tap auditions a sound, APPLY (or a double-tap) puts it on the track
  const [pending, setPending] = useState<{ key: string; label: string } | null>(null);
  const hearts = useHearts();
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    show = (o) => {
      setQ('');
      setPending(null);
      stopPreview();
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
        stopPreview();
        setOpen(null);
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [open]);
  const track = open ? store.get().tracks.find((t) => t.id === open.trackId) : undefined;
  const groups = useMemo(() => {
    if (!track) return [];
    const all = instrumentChoices(manifest, !!track.kitId, track.kitPiece);
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const match = (label: string, group: string) =>
      words.every((w) => `${label} ${group}`.toLowerCase().includes(w));
    const hearted = all.flatMap((g) => g.options.filter((o) => hearts.has(o.key) && match(o.label, g.group)));
    const out = all
      .map((g) => ({ group: g.group, options: g.options.filter((o) => match(o.label, g.group)) }))
      .filter((g) => g.options.length);
    return hearted.length ? [{ group: '♥ HEARTED', options: hearted }, ...out] : out;
  }, [track, manifest, q, hearts]);
  if (!open || !track) return null;
  const now = choiceKey(track.instrument);

  const choose = async (key: string, label: string) => {
    const { instrument } = instrumentFromChoice(key, track);
    await readySound(instrument); // the track changes sound once the new one can play
    const ti = store.get().tracks.findIndex((t) => t.id === track.id);
    if (ti < 0) return;
    store.edit(`Load ${label} on ${track.name}`, (d) => {
      const t = d.tracks[ti]!;
      const rename = !t.userNamed && t.kitPiece === undefined; // names follow the sound (yours and kit pieces stay)
      applyChoice(t, key, manifest);
      if (t.originalInstrument) delete t.originalInstrument; // the user chose a new sound
      if (rename) t.name = label;
      regroup(d as Song); // its family's place and colour, same undo step
    });
    rememberStandIn(track.importSource, instrument); // the next import of that instrument gets this sound
    stopPreview();
    setPending(null);
    setOpen(null);
    // hear it once the engine has the new sound
    setTimeout(() => {
      if (getEngine()?.status().playing) return;
      const i = store.get().tracks.findIndex((t) => t.id === track.id);
      const t = store.get().tracks[i];
      if (t)
        void ensureEngine()
          .then((e) => e.noteOn(i, stepNoteFor(t), 0.8))
          .catch(() => {});
    }, 350);
  };

  return createPortal(
    <div
      className="sp-back"
      onPointerDown={(e) => {
        if (e.target !== e.currentTarget) return;
        stopPreview();
        setOpen(null);
      }}
    >
      <div className="sp" role="dialog" aria-label={`Sound for ${track.name}`}>
        <header>
          <h2>SOUND · {track.name.toUpperCase()}</h2>
          <span className="sp-now">Now: {instrumentLabel(track.instrument, manifest)}</span>
          <ChromeButton
            onClick={() => {
              stopPreview();
              setOpen(null);
            }}
            aria-label="Close"
          >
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
          <p className="hint">
            On Windows this track plays the VST3 “{track.originalInstrument.id}”. Choosing a sound here
            replaces it.
          </p>
        )}
        <div className="sp-list">
          {groups.map((g) => (
            <section key={g.group}>
              <h3>{g.group}</h3>
              {g.options.map((o) => (
                <div key={`${g.group}|${o.key}`} className={`sp-item${o.key === now ? ' on' : ''}`}>
                  <button
                    className={pending?.key === o.key ? 'hearing' : ''}
                    onClick={() => {
                      setPending({ key: o.key, label: o.label });
                      void preview(o.key).catch(() => undefined);
                    }}
                    onDoubleClick={() => void choose(o.key, o.label)}
                    aria-pressed={o.key === now}
                    data-hint={`${o.label}: tap to hear it, then APPLY (or double-tap) to use it.`}
                  >
                    {o.key === now ? '✓ ' : pending?.key === o.key ? '▶ ' : ''}
                    {o.label}
                  </button>
                  <HeartButton
                    on={hearts.has(o.key)}
                    what={o.label}
                    onToggle={() => setHeart(o.key, !hearts.has(o.key), o.label)}
                  />
                </div>
              ))}
            </section>
          ))}
          {!groups.length && <p className="hint">No sound matches “{q}”.</p>}
        </div>
        <div className="sp-apply">
          <span className="sp-hear">
            {pending ? `▶ Hearing: ${pending.label}` : 'Tap a sound to hear it on this track.'}
          </span>
          <ChromeButton
            className="go"
            disabled={!pending}
            onClick={() => pending && void choose(pending.key, pending.label)}
          >
            APPLY
          </ChromeButton>
          <ChromeButton
            onClick={() => {
              stopPreview();
              setOpen(null);
            }}
          >
            CANCEL
          </ChromeButton>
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
