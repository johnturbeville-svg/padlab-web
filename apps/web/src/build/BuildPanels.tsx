import type { ReactNode } from 'react';
import { ChromeButton, ToggleChip } from '@padlab/ui-kit';
import {
  ARP_MODES,
  ARP_RATES,
  STEP_LIMITS,
  arpOf,
  humanFeelRange,
  nextHighCut,
  nextLowCut,
  type ArpSettings,
  type Block,
  type Song,
  type Step,
  type Track,
} from '@padlab/model';
import { store } from '../state';

const MINUS = '−';

/** An LCD (label over a big value), the Windows drawLcd. */
export function Lcd({ label, value, size = 20 }: { label?: string; value: ReactNode; size?: number }) {
  return (
    <div className="pl-lcd bg-lcd">
      {label && <span className="pl-lcd-l">{label}</span>}
      <span className="pl-lcd-v" style={{ fontSize: size }}>
        {value}
      </span>
    </div>
  );
}

/** [LCD] [−] [+] (STEP and ARP rows) or [−] [LCD] [+] (GROOVE, QUICK EQ, VELOCITY). */
function Stepper(props: {
  label?: string;
  value: ReactNode;
  size?: number;
  lcdFirst?: boolean;
  down: () => void;
  up: () => void;
  downHint?: string;
  upHint?: string;
  name: string;
}) {
  const dn = (
    <ChromeButton
      className="small"
      onClick={props.down}
      data-hint={props.downHint}
      aria-label={`${props.name} down`}
    >
      {MINUS}
    </ChromeButton>
  );
  const up = (
    <ChromeButton
      className="small"
      onClick={props.up}
      data-hint={props.upHint}
      aria-label={`${props.name} up`}
    >
      +
    </ChromeButton>
  );
  return (
    <div className="bg-step">
      {props.lcdFirst ? (
        <>
          <Lcd label={props.label} value={props.value} size={props.size} />
          {dn}
          {up}
        </>
      ) : (
        <>
          {dn}
          <Lcd label={props.label} value={props.value} size={props.size} />
          {up}
        </>
      )}
    </div>
  );
}

/** The five panels, in order; bit i of the folds mask folds panel i. */
export const PANEL_KEYS = ['step', 'groove', 'eq', 'vel', 'arp'] as const;
const SHORT = { step: 'STEP', groove: 'GROOVE', eq: 'QUICK EQ', vel: 'SET ALL', arp: 'ARP & FX' };

/** A panel whose title folds it away; a folded panel is just its ▸ button, so folded ones sit side by side. */
function Panel(p: {
  id: (typeof PANEL_KEYS)[number];
  title: string;
  folds: number;
  setFolds: (f: number) => void;
  children: ReactNode;
}) {
  const bit = 1 << PANEL_KEYS.indexOf(p.id),
    short = SHORT[p.id],
    toggle = () => p.setFolds(p.folds ^ bit);
  if (p.folds & bit)
    return (
      <ChromeButton
        className="bg-pfold"
        aria-expanded={false}
        onClick={toggle}
        data-hint={`Show the ${short} panel.`}
      >
        ▸ {short}
      </ChromeButton>
    );
  return (
    <section className="bg-panel" aria-label={p.title}>
      <h3>
        <button
          type="button"
          className="bg-ptitle"
          aria-expanded
          onClick={toggle}
          data-hint={`Fold the ${short} panel away for more pad room (tap ▸ ${short} to bring it back).`}
        >
          ▾ {p.title}
        </button>
      </h3>
      {p.children}
    </section>
  );
}

export interface PanelProps {
  song: Song;
  block: Block;
  bi: number;
  track: Track;
  step: number;
  view: number;
  folded: boolean;
  /** bit i folds PANEL_KEYS[i] */
  folds: number;
  setFolds: (f: number) => void;
  velPreset: number;
  setVelPreset: (v: number) => void;
  velScopeAll: boolean;
  setVelScopeAll: (v: boolean) => void;
  say: (msg: string) => void;
}

/** Which panels a view shows (Windows: views 1 FULL, 3 PADS + STEP, 4 GROOVE, 5 MIX). */
export function panelsFor(view: number, folded: boolean) {
  const on = (...vs: number[]) => !folded && vs.includes(view);
  return { step: on(0, 2), groove: on(0, 3), eq: on(0, 4), vel: on(0, 2), arp: on(0, 3) };
}

export function BuildPanels(p: PanelProps) {
  const show = panelsFor(p.view, p.folded);
  if (!Object.values(show).some(Boolean)) return null;
  const fold = { folds: p.folds, setFolds: p.setFolds };
  const t = p.track,
    ti = p.song.tracks.indexOf(t),
    name = t.name.toUpperCase();
  const st = p.block.parts.find((x) => x.trackId === t.id)?.steps.find((s) => s.i === p.step);
  const editTrack = (label: string, fn: (x: Track) => unknown) =>
    store.edit(label, (d) => {
      fn(d.tracks[ti]!);
    });

  const nudgeStep = (what: keyof typeof STEP_LIMITS, delta: number) => {
    if (!st) return p.say('Turn the step on first.');
    const [lo, hi] = STEP_LIMITS[what];
    const now = what === 'nudgeMs' ? st.nudgeMs || 0 : (st[what as keyof Step] as number);
    const v = Math.max(lo, Math.min(hi, now + delta));
    if (v === now) return;
    const words = { vel: 'velocity', chance: 'chance', ratchet: 'ratchet', nudgeMs: 'nudge' } as const;
    store.edit(`Set ${words[what]} ${v} on ${t.name} step ${p.step + 1}`, (d) => {
      const s = d.blocks[p.bi]!.parts.find((x) => x.trackId === t.id)?.steps.find((x) => x.i === p.step);
      if (s) s[what] = v;
    });
  };
  const g = t.groove,
    q = t.quickEq;
  const stepGroove = (what: 'swing' | 'human', d: number) => {
    const v = Math.max(0, Math.min(100, g[what] + d));
    if (v !== g[what])
      editTrack(
        `Set ${t.name} ${what === 'swing' ? 'swing' : 'Human Feel'} ${v}%`,
        (x) => (x.groove[what] = v),
      );
  };
  const a = arpOf(t);
  const setArp = <K extends keyof ArpSettings>(k: K, v: ArpSettings[K], label: string) =>
    editTrack(label, (x) => {
      x.arp = { ...arpOf(x), [k]: v };
    });
  const stepArp = (which: number, d: number) => {
    if (which === 0) {
      const m = (a.mode + d + ARP_MODES.length) % ARP_MODES.length;
      setArp('mode', m, `Arp mode ${ARP_MODES[m]}`);
    } else if (which === 1) {
      const r = Math.max(0, Math.min(ARP_RATES.length - 1, a.rate + d));
      setArp('rate', r, `Arp rate ${ARP_RATES[r]}`);
    } else if (which === 2) {
      const o = Math.max(1, Math.min(4, a.octaves + d));
      setArp('octaves', o, `Arp ${o} ${o === 1 ? 'octave' : 'octaves'}`);
    } else {
      const gt = Math.max(5, Math.min(100, a.gate + d * 5));
      setArp('gate', gt, `Arp gate ${gt}%`);
    }
  };
  const setPreset = (v: number) => p.setVelPreset(Math.max(1, Math.min(127, v)));
  const inserts = t.inserts.length;

  return (
    <div className="bg-panels">
      {show.step && (
        <Panel id="step" title={`STEP ${p.step + 1} · ${name}`} {...fold}>
          {(
            [
              [
                'VELOCITY',
                'vel',
                5,
                st ? String(st.vel) : 'OFF',
                'Selected step: softer.',
                'Selected step: harder.',
              ],
              [
                'CHANCE',
                'chance',
                10,
                st ? `${st.chance}%` : '-',
                'Selected step: plays less often.',
                'Selected step: plays more often.',
              ],
              [
                'RATCHET',
                'ratchet',
                1,
                st ? `${st.ratchet || 1}×` : '-',
                'Fewer repeats in the step.',
                'RATCHET: repeat the hit inside its step.',
              ],
              ['NUDGE', 'nudgeMs', 5, st ? `${st.nudgeMs || 0} ms` : '-', 'Nudge earlier.', 'Nudge later.'],
            ] as const
          ).map(([label, key, d, value, dh, uh]) => (
            <Stepper
              key={key}
              name={label}
              lcdFirst
              label={label}
              value={value}
              down={() => nudgeStep(key, -d)}
              up={() => nudgeStep(key, d)}
              downHint={dh}
              upHint={uh}
            />
          ))}
        </Panel>
      )}
      {show.groove && (
        <Panel id="groove" title={`GROOVE · ${name}`} {...fold}>
          <ToggleChip
            label="SWING"
            tone="feel"
            on={g.swingOn}
            hint="SWING: delays every second 16th for a laid-back groove (0% = straight)."
            onToggle={() =>
              editTrack(
                `Turn ${t.name} swing ${g.swingOn ? 'off' : 'on'}`,
                (x) => (x.groove.swingOn = !x.groove.swingOn),
              )
            }
          />
          <Stepper
            name="Swing"
            value={`${g.swing}%`}
            size={22}
            down={() => stepGroove('swing', -5)}
            up={() => stepGroove('swing', 5)}
          />
          <ToggleChip
            label="HUMAN FEEL"
            tone="feel"
            on={g.humanOn}
            hint="HUMAN FEEL: small random timing and velocity changes, like a real player."
            onToggle={() =>
              editTrack(
                `Turn ${t.name} Human Feel ${g.humanOn ? 'off' : 'on'}`,
                (x) => (x.groove.humanOn = !x.groove.humanOn),
              )
            }
          />
          <Stepper
            name="Human Feel"
            value={`${g.human}%`}
            size={22}
            down={() => stepGroove('human', -5)}
            up={() => stepGroove('human', 5)}
          />
          <p className="bg-note">Human Feel moves hits by {humanFeelRange(g.human)}.</p>
        </Panel>
      )}
      {show.eq && (
        <Panel id="eq" title={`QUICK EQ · ${name}`} {...fold}>
          <EqCurve low={q.lowCutOn ? q.lowCutHz : null} high={q.highCutOn ? q.highCutHz : null} />
          <ToggleChip
            label="LOW CUT"
            tone="solo"
            on={q.lowCutOn}
            hint="LOW CUT: removes rumble below the frequency (50-400 Hz)."
            onToggle={() =>
              editTrack(
                `Turn ${t.name} low cut ${q.lowCutOn ? 'off' : 'on'}`,
                (x) => (x.quickEq.lowCutOn = !x.quickEq.lowCutOn),
              )
            }
          />
          <Stepper
            name="Low cut"
            value={`${q.lowCutHz} Hz`}
            down={() =>
              editTrack(`Set ${t.name} low cut`, (x) => (x.quickEq.lowCutHz = nextLowCut(q.lowCutHz, -1)))
            }
            up={() =>
              editTrack(`Set ${t.name} low cut`, (x) => (x.quickEq.lowCutHz = nextLowCut(q.lowCutHz, 1)))
            }
          />
          <ToggleChip
            label="HIGH CUT"
            tone="hc"
            on={q.highCutOn}
            hint="HIGH CUT: removes brightness above the frequency (16k down to 2k)."
            onToggle={() =>
              editTrack(
                `Turn ${t.name} high cut ${q.highCutOn ? 'off' : 'on'}`,
                (x) => (x.quickEq.highCutOn = !x.quickEq.highCutOn),
              )
            }
          />
          <Stepper
            name="High cut"
            value={`${Math.round(q.highCutHz / 1000)} kHz`}
            down={() =>
              editTrack(`Set ${t.name} high cut`, (x) => (x.quickEq.highCutHz = nextHighCut(q.highCutHz, 1)))
            }
            up={() =>
              editTrack(`Set ${t.name} high cut`, (x) => (x.quickEq.highCutHz = nextHighCut(q.highCutHz, -1)))
            }
          />
        </Panel>
      )}
      {show.vel && (
        <Panel id="vel" title="SET ALL VELOCITIES" {...fold}>
          <Stepper
            name="Velocity preset"
            label="PRESET"
            value={p.velPreset}
            size={22}
            down={() => setPreset(p.velPreset - 5)}
            up={() => setPreset(p.velPreset + 5)}
            downHint="VELOCITY PRESET: new steps use this (1-127)."
            upHint="VELOCITY PRESET: new steps use this (1-127)."
          />
          <div className="bg-row3">
            {[64, 100, 127].map((v) => (
              <ChromeButton key={v} className="small" on={p.velPreset === v} onClick={() => setPreset(v)}>
                {v}
              </ChromeButton>
            ))}
          </div>
          <div className="bg-row2" role="radiogroup" aria-label="Apply to">
            <ChromeButton on={!p.velScopeAll} onClick={() => p.setVelScopeAll(false)}>
              THIS TRACK
            </ChromeButton>
            <ChromeButton on={p.velScopeAll} onClick={() => p.setVelScopeAll(true)}>
              ALL TRACKS
            </ChromeButton>
          </div>
          <ChromeButton
            className="go wide"
            data-hint="APPLY: set every step on this track (or all tracks) to the preset velocity."
            onClick={() => {
              store.edit(
                p.velScopeAll
                  ? `Set velocity ${p.velPreset} on all tracks`
                  : `Set velocity ${p.velPreset} on ${t.name}`,
                (d) =>
                  d.blocks[p.bi]!.parts.forEach((x) => {
                    if (p.velScopeAll || x.trackId === t.id) x.steps.forEach((s) => (s.vel = p.velPreset));
                  }),
              );
              p.say(`All ${p.velScopeAll ? "tracks'" : `${t.name}'s`} steps set to velocity ${p.velPreset}.`);
            }}
          >
            APPLY
          </ChromeButton>
        </Panel>
      )}
      {show.arp && (
        <Panel id="arp" title={`ARP & FX · ${name}`} {...fold}>
          <ToggleChip
            label="ARP"
            tone="feel"
            on={a.on}
            hint="ARP: held notes and chords play as a pattern (pitched tracks only)."
            onToggle={() => {
              if (!t.pitched) return p.say('The arpeggiator is for pitched tracks, not drums.');
              setArp('on', !a.on, a.on ? 'Arp off' : 'Arp on');
            }}
          />
          {(
            [
              ['MODE', ARP_MODES[a.mode], 'ARP MODE: Up, Down, Up-Down, Down-Up, Random, As Played, Chord.'],
              ['RATE', ARP_RATES[a.rate], 'ARP RATE: 1/4 to 1/32, and triplets.'],
              ['OCTAVES', String(a.octaves), 'ARP OCTAVES: play the pattern over 1 to 4 octaves.'],
              ['GATE', `${a.gate}%`, 'ARP GATE: how long each arp note sounds.'],
            ] as const
          ).map(([label, value, hint], k) => (
            <Stepper
              key={label}
              name={`Arp ${label.toLowerCase()}`}
              lcdFirst
              label={label}
              value={value}
              size={16}
              down={() => stepArp(k, -1)}
              up={() => stepArp(k, 1)}
              upHint={hint}
              downHint={hint}
            />
          ))}
          <ToggleChip
            label="LATCH"
            tone="feel"
            on={a.latch}
            hint="LATCH: each chord keeps playing until the next one."
            onToggle={() => setArp('latch', !a.latch, a.latch ? 'Arp latch off' : 'Arp latch on')}
          />
          <p className="bg-note">
            {t.pitched ? '' : 'Arp: pitched tracks only.  '}
            {inserts === 0
              ? 'No insert FX yet (MIXER).'
              : `${inserts} insert FX${p.song.console.fxBypassAll ? ' (ALL FX OFF)' : ''}`}
          </p>
        </Panel>
      )}
    </div>
  );
}

/** The Quick EQ curve: log frequency 20 Hz – 20 kHz, 24 dB tall (same maths as Windows). */
function EqCurve({ low, high }: { low: number | null; high: number | null }) {
  const pts: string[] = [];
  for (let i = 0; i <= 100; i++) {
    const f = 20 * Math.pow(1000, i / 100);
    let db = 0;
    if (low) {
      const r = f / low;
      db += 10 * Math.log10(Math.pow(r, 4) / (1 + Math.pow(r, 4)));
    }
    if (high) {
      const r = high / f;
      db += 10 * Math.log10(Math.pow(r, 4) / (1 + Math.pow(r, 4)));
    }
    pts.push(
      `${(6 + i * 1.88).toFixed(1)},${(8 + Math.max(0, Math.min(1, -db / 24)) * 0.9 * 44 + 2).toFixed(1)}`,
    );
  }
  return (
    <svg
      className="bg-eq"
      viewBox="0 0 200 60"
      role="img"
      aria-label="Quick EQ curve"
      preserveAspectRatio="none"
    >
      <rect width="200" height="60" rx="8" fill="var(--lcd-bg)" />
      <polyline
        fill="none"
        stroke="var(--lcd-value)"
        strokeWidth="3"
        points={pts.join(' ')}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
