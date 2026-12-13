/**
 * EDIT SOUND (Windows C17, double-click a track / track menu): knobs that change the track's sound itself.
 * Which knobs show depends on what plays it (Windows knobsFor): drum pieces get TUNE and DECAY; sampled instruments
 * TUNE, ATTACK, DECAY, SUSTAIN, RELEASE; the synth the same plus GLIDE. Every change is undoable and saved in the song.
 */
import { useEffect, useState } from 'react';
import { ChromeButton } from '@padlab/ui-kit';
import { stepNoteFor } from '@padlab/engine';
import { isDrumSound, type Track } from '@padlab/model';
import { store, useSong } from '../state';
import { ensureEngine } from '../transport';
import { library } from '../sounds';
import { MiniKnob } from '../console/parts';

type Key = 'tune' | 'attack' | 'decay' | 'sustain' | 'release' | 'glide';
interface Knob {
  k: Key;
  label: string;
  min: number;
  max: number;
  def: number;
  step: number;
  show: (v: number) => string;
  hint: string;
}
const secs = (v: number) => (v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(2)} s`);
const KNOBS: Record<Key, Knob> = {
  tune: {
    k: 'tune',
    label: 'TUNE',
    min: -24,
    max: 24,
    def: 0,
    step: 0.1,
    show: (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(Math.abs(v) % 1 ? 1 : 0)} st`,
    hint: 'Pitch in semitones (Shift for cents)',
  },
  attack: {
    k: 'attack',
    label: 'ATTACK',
    min: 0,
    max: 2,
    def: 0.005,
    step: 0.005,
    show: secs,
    hint: 'How fast each note fades in',
  },
  decay: {
    k: 'decay',
    label: 'DECAY',
    min: 0.1,
    max: 2,
    def: 1,
    step: 0.05,
    show: (v) => `${Math.round(v * 100)} %`,
    hint: 'How long each hit rings, against the sound’s own length',
  },
  sustain: {
    k: 'sustain',
    label: 'SUSTAIN',
    min: 0,
    max: 1,
    def: 1,
    step: 0.02,
    show: (v) => `${Math.round(v * 100)} %`,
    hint: 'The level a held note settles to',
  },
  release: {
    k: 'release',
    label: 'RELEASE',
    min: 0.01,
    max: 5,
    def: 0.3,
    step: 0.01,
    show: secs,
    hint: 'How long a note rings after you let go',
  },
  glide: {
    k: 'glide',
    label: 'GLIDE',
    min: 0,
    max: 1,
    def: 0,
    step: 0.01,
    show: secs,
    hint: 'Slides from one note to the next (one note at a time while on)',
  },
};

/** The knobs for what plays this track (Windows knobsFor), or null when it has its own device controls. */
export function knobsFor(t: Track): Knob[] | null {
  const i = t.instrument;
  if (i.type === 'vrfx' || i.type === 'audio' || i.type === 'vst3') return null;
  if (t.kitId || i.type === 'kit' || isDrumSound(i)) return [KNOBS.tune, KNOBS.decay];
  const sampled = !!library.forInstrument(i);
  const shape = [KNOBS.tune, KNOBS.attack, KNOBS.decay, KNOBS.sustain, KNOBS.release];
  return sampled ? shape : [...shape, KNOBS.glide];
}

let show: ((id: string | null) => void) | null = null;
export const openEditSound = (trackId: string) => show?.(trackId);

export function EditSoundHost() {
  const [id, setId] = useState<string | null>(null);
  const t = useSong((s) => s.tracks.find((x) => x.id === id));
  useEffect(() => {
    show = setId;
    return () => {
      show = null;
    };
  }, []);
  useEffect(() => {
    if (!id) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setId(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [id]);
  if (!id || !t) return null;
  const knobs = knobsFor(t);
  const set = (k: Key, v: number) =>
    store.edit(`${KNOBS[k].label.toLowerCase()} on ${t.name}`, (d) => {
      const x = d.tracks.find((y) => y.id === t.id);
      if (x) (x.sound ??= {})[k] = Math.round(v * 1000) / 1000;
    });
  const hear = () =>
    void ensureEngine()
      .then((e) =>
        e.noteOn(
          store.get().tracks.findIndex((x) => x.id === t.id),
          stepNoteFor(t),
          0.85,
        ),
      )
      .catch(() => undefined);
  const changed = !!t.sound && Object.keys(t.sound).length > 0;
  return (
    <div
      className="modal"
      role="dialog"
      aria-modal="true"
      aria-label={`Edit sound: ${t.name}`}
      onClick={(e) => e.target === e.currentTarget && setId(null)}
    >
      <div className="pl-gloss es">
        <h2 className="pl-gloss-title">EDIT SOUND · {t.name.toUpperCase()}</h2>
        {knobs ? (
          <div className="es-knobs">
            {knobs.map((kb) => {
              const v = t.sound?.[kb.k];
              return (
                <div key={kb.k} className={`es-k${v !== undefined ? ' changed' : ''}`}>
                  <MiniKnob
                    label={kb.label}
                    ariaLabel={`${kb.label} ${t.name}`}
                    value={v ?? kb.def}
                    min={kb.min}
                    max={kb.max}
                    def={kb.def}
                    step={kb.step}
                    undo={`${kb.label.toLowerCase()} on ${t.name}`}
                    show={kb.show}
                    hint={kb.hint}
                    onChange={(x) => set(kb.k, x)}
                  />
                  <b className="es-v">{v === undefined ? 'OWN' : kb.show(v)}</b>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="hint">
            {t.instrument.type === 'vrfx'
              ? 'VR.FX devices bring their own controls when their sound code (vrfx_core) is added.'
              : 'This track plays audio or a plugin stand-in: change its sound in the MIXER.'}
          </p>
        )}
        <p className="hint">
          Drag a knob up or down (Shift = fine), double-click it to go back. OWN = the sound as it comes.
        </p>
        <div className="row">
          <ChromeButton className="go" onClick={hear} data-hint="Play a note on this track.">
            ▶ HEAR
          </ChromeButton>
          <ChromeButton
            disabled={!changed}
            onClick={() =>
              store.edit(`Reset the sound of ${t.name}`, (d) => {
                const x = d.tracks.find((y) => y.id === t.id);
                if (x) delete x.sound;
              })
            }
          >
            RESET ALL
          </ChromeButton>
          <ChromeButton onClick={() => setId(null)}>CLOSE</ChromeButton>
        </div>
      </div>
    </div>
  );
}
