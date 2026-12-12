import { useEffect, useRef, useState } from 'react';
import { ChromeButton } from '@padlab/ui-kit';
import {
  EUCLID_PRESETS,
  applyEuclid,
  euclid,
  makeFill,
  makeVariation,
  mutateDrums,
  type MutateAmount,
  type Song,
} from '@padlab/model';
import { store } from '../state';
import { openMenu } from '../menu';
import { Lcd } from './BuildPanels';

/** Euclid settings stay while the app is open, as on Windows. */
const settings = { hits: 4, steps: 16, rotate: 0 };
/** The MUTATE try on screen (its undo label: the next try or BACK undoes exactly that step). */
let mutation: { label: string } | null = null;
let tries = 0;

/** BEAT TOOLS (Windows BeatToolsPanel): Euclid rhythms for the selected track, and FILL / VARIATION Patterns. */
export function BeatTools(props: {
  song: Song;
  bi: number;
  trackId: string;
  velocity: number;
  touch: boolean;
  onClose: () => void;
  selectPattern: (bi: number) => void;
  say: (m: string) => void;
}) {
  const [s, setS] = useState({ ...settings });
  const [trying, setTrying] = useState(mutation !== null && store.nextUndoLabel() === mutation.label);
  const box = useRef<HTMLDivElement>(null);
  const set = (next: typeof s) => {
    next.hits = Math.max(0, Math.min(next.steps, next.hits));
    Object.assign(settings, next);
    setS({ ...next });
  };
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as Element;
      if (!box.current?.contains(t) && !t.closest('.pl-menu') && !t.closest('[data-beat-tools]'))
        props.onClose();
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && props.onClose();
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key);
    };
  });
  const tr = props.song.tracks.find((t) => t.id === props.trackId);
  const block = props.song.blocks[props.bi]!;
  const pat = euclid(s.hits, s.steps, s.rotate);
  const step = (k: 'hits' | 'steps' | 'rotate', d: number, lo: number, hi: number) =>
    set({ ...s, [k]: Math.max(lo, Math.min(hi, s[k] + d)) });
  const row = (
    label: string,
    k: 'hits' | 'steps' | 'rotate',
    lo: number,
    hi: number,
    text: string,
    hint: string,
  ) => (
    <div className="bt-cell" data-hint={hint}>
      <ChromeButton className="small" aria-label={`${label} down`} onClick={() => step(k, -1, lo, hi)}>
        −
      </ChromeButton>
      <Lcd label={label} value={text} size={22} />
      <ChromeButton className="small" aria-label={`${label} up`} onClick={() => step(k, 1, lo, hi)}>
        +
      </ChromeButton>
    </div>
  );
  return (
    <div className={`bt${props.touch ? ' touch' : ''}`} ref={box} role="dialog" aria-label="Beat tools">
      <h3>EUCLID{tr ? ` · ${tr.name}` : ''}</h3>
      <div className="bt-row">
        {row('HITS', 'hits', 0, s.steps, String(s.hits), 'HITS: how many hits the pattern has.')}
        {row(
          'STEPS',
          'steps',
          2,
          32,
          String(s.steps),
          'STEPS: how long the pattern is (16 = one bar of 1/16 pads). It repeats along the Pattern.',
        )}
        {row(
          'ROTATE',
          'rotate',
          -31,
          31,
          `${s.rotate > 0 ? '+' : ''}${s.rotate}`,
          'ROTATE: slides the pattern later (+) or earlier (-).',
        )}
      </div>
      <div className="bt-preview" aria-label={`Pattern preview: ${pat.map((x) => (x ? 'x' : '.')).join('')}`}>
        {pat.map((on, i) => (
          <i
            key={i}
            className={i % 4 === 0 ? 'q' : ''}
            style={{ background: on ? (tr?.color ?? 'var(--play)') : '#26282D' }}
          />
        ))}
      </div>
      <div className="bt-row2">
        <ChromeButton
          data-hint="Named rhythms from around the world: pick one, then APPLY."
          onClick={(e) =>
            openMenu(
              e.currentTarget,
              EUCLID_PRESETS.map((p) => ({
                label: `${p.name}  (${p.hits}/${p.steps}, ${p.what})`,
                action: () => set({ hits: p.hits, steps: p.steps, rotate: p.rotate }),
              })),
            )
          }
        >
          PRESETS ▾
        </ChromeButton>
        <ChromeButton
          className="go"
          data-hint="Replace this track's steps with the pattern, along the whole Pattern."
          disabled={!tr}
          onClick={() => {
            if (!tr) return;
            store.edit(`Euclid ${s.hits}/${s.steps} on ${tr.name}`, (d) =>
              applyEuclid(d as Song, props.bi, tr.id, s.hits, s.steps, s.rotate, props.velocity),
            );
            props.say(`Euclid ${s.hits}/${s.steps} on ${tr.name} (Ctrl+Z undoes it).`);
          }}
        >
          APPLY TO {tr ? tr.name.toUpperCase() : 'TRACK'}
        </ChromeButton>
      </div>
      <h4>NEW PATTERN FROM “{block.name.toUpperCase()}”</h4>
      <div className="bt-row2 half">
        <ChromeButton
          data-hint="FILL: a new Pattern just after this one, with a drum fill in its last bar and a crash on its first step."
          onClick={() => {
            let nb = -1;
            store.edit(`Fill from ${block.name}`, (d) => {
              nb = makeFill(d as Song, props.bi);
            });
            props.selectPattern(nb);
            props.say(
              `New Pattern “${store.get().blocks[nb]?.name}”: a fill in its last bar. Place it in SONG before a new section.`,
            );
            props.onClose();
          }}
        >
          FILL
        </ChromeButton>
        <ChromeButton
          data-hint="VARIATION: a new Pattern just after this one, with small drum changes (hat accents, ghost notes, a kick moved)."
          onClick={() => {
            let nb = -1;
            store.edit(`Variation of ${block.name}`, (d) => {
              nb = makeVariation(d as Song, props.bi, d.blocks.length);
            });
            props.selectPattern(nb);
            props.say(
              `New Pattern “${store.get().blocks[nb]?.name}”: small changes to the drums. Press VARIATION again for another one.`,
            );
            props.onClose();
          }}
        >
          VARIATION
        </ChromeButton>
      </div>
      <h4>MUTATE “{block.name.toUpperCase()}”</h4>
      <div className="bt-row2 mutate">
        {(['subtle', 'medium', 'wild'] as MutateAmount[]).map((amount) => (
          <ChromeButton
            key={amount}
            data-hint={`MUTATE ${amount.toUpperCase()}: try a ${amount === 'subtle' ? 'small' : amount === 'medium' ? 'bigger' : 'bold'} change to this Pattern's drums. Press again for another try; KEEP keeps it, BACK puts it back.`}
            onClick={() => {
              if (mutation && store.nextUndoLabel() === mutation.label) store.undo(); // one try at a time
              tries++;
              const label = `Mutate ${block.name} (${amount}) try ${tries}`;
              store.edit(label, (d) =>
                mutateDrums(d as Song, props.bi, amount, (Date.now() % 100000) + tries),
              );
              mutation = { label };
              setTrying(true);
              props.say(
                `${amount.toUpperCase()} try ${tries} on ${block.name}: KEEP it, BACK to undo, or press again for another.`,
              );
            }}
          >
            {amount.toUpperCase()}
          </ChromeButton>
        ))}
        <ChromeButton
          className="go"
          disabled={!trying}
          onClick={() => {
            mutation = null;
            setTrying(false);
            props.say(`Kept. ${block.name} has its new drums (Ctrl+Z still undoes it).`);
          }}
        >
          KEEP
        </ChromeButton>
        <ChromeButton
          disabled={!trying}
          onClick={() => {
            if (mutation && store.nextUndoLabel() === mutation.label) store.undo();
            mutation = null;
            setTrying(false);
            props.say(`Back to ${block.name} as it was.`);
          }}
        >
          BACK
        </ChromeButton>
      </div>
    </div>
  );
}
