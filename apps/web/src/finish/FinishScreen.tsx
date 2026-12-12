import { useEffect, useState } from 'react';
import { ChromeButton, GlossPanel, LcdReadout } from '@padlab/ui-kit';
import {
  ROLE_LABEL,
  STYLES,
  TARGETS,
  applyAutoMix,
  resetAutoMix,
  roleOf,
  styleByName,
  type FinishState,
  type Song,
} from '@padlab/model';
import { store, useSong } from '../state';
import { ensureEngine, getEngine, getListen, setListen, useEngineStatus } from '../transport';
import { matchLoudness } from '../render';

const CHAIN: [keyof NonNullable<FinishState['chain']>, string, string][] = [
  ['eq', 'Tone EQ', 'Broad tonal balance for the style'],
  ['multi', 'Multiband', 'Three bands: tames a boomy low end and harsh highs on their own'],
  ['comp', 'Glue Compressor', 'Gently binds the mix together'],
  ['sat', 'Warmth', 'Subtle tape-style saturation'],
  ['width', 'Stereo Width', 'Widens highs, keeps bass in mono'],
  ['clip', 'Soft Clip', 'Rounds off peaks before the limiter: louder without crunch'],
  ['lim', 'Limiter', 'Hits the loudness target safely'],
];
/** FINISH listening checks (Windows): heard live only, never in EXPORT. */
const CHECKS: [number, string, string][] = [
  [
    1,
    'MONO CHECK',
    'Hear the mix in mono, as on a club system or a phone: anything that vanishes is out of phase.',
  ],
  [
    2,
    'SMALL SPEAKER',
    'Hear it through a phone-sized speaker: is the bass line still there? Are the vocals clear?',
  ],
  [4, 'MIX ONLY', 'Hear the mix without the FINISH chain, to judge what mastering adds.'],
];
const fmt = (v: number | undefined, unit: string) =>
  v === undefined || !Number.isFinite(v) ? '—' : `${v.toFixed(1)} ${unit}`;

/** FINISH (W09) — from MixMaster.dc.html: AutoMix in 20 styles, then the mastering chain to a loudness target. */
export function FinishScreen({ blockIndex }: { blockIndex: number }) {
  const song = useSong((s) => s);
  const st = useEngineStatus();
  const f = song.finish;
  const [style, setStyle] = useState(f.style ?? 'Pop');
  const [intensity, setIntensity] = useState(f.intensity ?? 70);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [, bump] = useState(0);
  const [checks, setChecks] = useState(0);
  // the checks are for listening here: they switch off when FINISH closes
  useEffect(() => () => getEngine()?.setMonitor(0), []);
  const toggleCheck = (bit: number) => {
    const next = checks ^ bit;
    setChecks(next);
    void ensureEngine()
      .then((e) => e.setMonitor(next))
      .catch(() => undefined);
  };
  const ab = getListen();
  const chain = f.chain ?? { eq: true, comp: true, sat: true, width: true, lim: true };
  const master = f.master ?? false;
  const target = f.target ?? styleByName(style).target;
  const locked = song.tracks.filter((t) => t.automixLocked).length;
  const editF = (label: string, fn: (x: FinishState) => void) => store.edit(label, (d) => fn(d.finish));

  const analyze = async () => {
    setErr('');
    setBusy('Starting…');
    try {
      const r = await matchLoudness(store.get(), blockIndex, setBusy);
      editF(`Match loudness to ${TARGETS[target].name}`, (x) => {
        x.gainDb = r.gainDb;
        x.matchDb = r.matchDb;
        x.master = true;
        x.target = target;
        x.measured = {
          lufs: Math.round(r.lufs * 10) / 10,
          truePeak: Math.round(r.truePeak * 10) / 10,
          at: new Date().toISOString(),
        };
      });
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
    setBusy('');
  };

  return (
    <div className="finish">
      <GlossPanel title="AUTOMIX">
        <div className="styles" role="radiogroup" aria-label="AutoMix style">
          {STYLES.map((s) => (
            <ChromeButton
              key={s.name}
              on={style === s.name}
              role="radio"
              aria-checked={style === s.name}
              onClick={() => setStyle(s.name)}
            >
              {s.name}
            </ChromeButton>
          ))}
        </div>
        <p className="style-desc">
          <b>{style.toUpperCase()}</b> · {styleByName(style).desc}
        </p>
        <div className="row" style={{ alignItems: 'center' }}>
          <span className="plate">INTENSITY</span>
          <ChromeButton onClick={() => setIntensity((v) => Math.max(0, v - 10))} aria-label="Less intensity">
            −
          </ChromeButton>
          <div className="intbar" aria-label={`Intensity ${intensity}%`}>
            <span style={{ width: `${intensity}%` }} />
            <b>{intensity}%</b>
          </div>
          <ChromeButton
            onClick={() => setIntensity((v) => Math.min(100, v + 10))}
            aria-label="More intensity"
          >
            +
          </ChromeButton>
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <ChromeButton
            className="go big"
            onClick={() => {
              store.edit(`AutoMix: ${style} at ${intensity}%`, (d) => {
                applyAutoMix(d as Song, style, intensity);
              });
              setListen('B');
            }}
            data-hint="One undo step. Locked tracks are left alone."
          >
            RUN AUTOMIX
          </ChromeButton>
          <ChromeButton
            disabled={!f.original}
            onClick={() => {
              store.edit('Reset mix', (d) => {
                resetAutoMix(d as Song);
              });
              setListen('B');
            }}
          >
            RESET MIX
          </ChromeButton>
          <span className="lcd-note" data-testid="mix-status">
            {f.applied ? `${f.applied} mix applied${locked ? ` · ${locked} locked` : ''}` : 'Not applied yet'}
          </span>
        </div>
        <div className="tracklocks">
          {song.tracks.map((t) => (
            <div key={t.id} className="tl-row2">
              <span className="chip" style={{ background: t.color }} />
              <span className="nm">{t.name}</span>
              <span className="rl">{ROLE_LABEL[roleOf(t)]}</span>
              <button
                className={`lockb${t.automixLocked ? ' on' : ''}`}
                aria-pressed={t.automixLocked}
                aria-label={`${t.automixLocked ? 'Unlock' : 'Lock'} ${t.name}`}
                onClick={() =>
                  store.edit(`${t.automixLocked ? 'Unlock' : 'Lock'} ${t.name} for AutoMix`, (d) => {
                    const x = d.tracks.find((y) => y.id === t.id)!;
                    x.automixLocked = !x.automixLocked;
                  })
                }
              >
                {t.automixLocked ? 'LOCKED' : 'Include'}
              </button>
            </div>
          ))}
        </div>
      </GlossPanel>

      <GlossPanel title="FINISH">
        <div className="row">
          <ChromeButton
            on={master}
            onClick={() =>
              editF(master ? 'Master off' : 'Master on', (x) => {
                x.master = !master;
              })
            }
          >
            {master ? 'MASTER ON' : 'MASTER OFF'}
          </ChromeButton>
          <span className="grp">
            <span className="lab">LISTEN</span>
            <ChromeButton
              on={ab === 'A'}
              disabled={!f.original}
              onClick={() => {
                setListen('A');
                bump((n) => n + 1);
              }}
              data-hint="The mix before AutoMix, unmastered, level-matched so louder doesn't win."
            >
              A · ORIGINAL
            </ChromeButton>
            <ChromeButton
              on={ab === 'B'}
              onClick={() => {
                setListen('B');
                bump((n) => n + 1);
              }}
            >
              B · MIXED + MASTERED
            </ChromeButton>
          </span>
        </div>
        <div className="row fin-checks">
          <span className="lab">CHECK</span>
          {CHECKS.map(([bit, name, hint]) => (
            <ChromeButton
              key={bit}
              on={(checks & bit) !== 0}
              onClick={() => toggleCheck(bit)}
              data-hint={hint}
            >
              {name}
            </ChromeButton>
          ))}
        </div>
        <div className="chain">
          {CHAIN.map(([k, name, desc]) => {
            const on = master && !!chain[k];
            return (
              <button
                key={k}
                className={`chain-i${on ? ' on' : ''}`}
                aria-pressed={on}
                disabled={!master}
                onClick={() =>
                  editF(`${name} ${chain[k] ? 'off' : 'on'}`, (x) => {
                    x.chain = { ...chain, [k]: !chain[k] };
                  })
                }
              >
                <span className="cn">{name}</span>
                <span className="cd">{desc}</span>
                <span className="tag">{on ? 'ON' : 'OFF'}</span>
              </button>
            );
          })}
        </div>
        <span className="plate">LOUDNESS TARGET</span>
        <div className="targets">
          {(Object.keys(TARGETS) as (keyof typeof TARGETS)[]).map((k) => (
            <ChromeButton
              key={k}
              on={target === k}
              onClick={() =>
                editF(`Target ${TARGETS[k].name}`, (x) => {
                  x.target = k;
                })
              }
            >
              {TARGETS[k].name} · {String(TARGETS[k].lufs).replace('-', '−')} LUFS
            </ChromeButton>
          ))}
        </div>
        <p className="hint">{TARGETS[target].note}</p>
        <div className="row">
          <ChromeButton
            className="go big"
            disabled={!!busy}
            onClick={() => void analyze()}
            data-testid="analyze"
            data-hint="Plays the whole song silently, faster than real time, and sets the level so it lands on the target."
          >
            {busy ? busy : 'ANALYZE & MATCH'}
          </ChromeButton>
        </div>
        {err && (
          <p className="hint warn" role="alert">
            {err}
          </p>
        )}
        <div className="row meters-row">
          <LcdReadout label="TARGET" value={`${String(TARGETS[target].lufs).replace('-', '−')} LUFS`} />
          <LcdReadout label="MEASURED" value={fmt(f.measured?.lufs, 'LUFS')} testId="measured-lufs" />
          <LcdReadout label="TRUE PEAK" value={fmt(f.measured?.truePeak, 'dBTP')} testId="measured-tp" />
          <LcdReadout
            label="GAIN"
            value={f.gainDb !== undefined ? `${f.gainDb > 0 ? '+' : ''}${f.gainDb.toFixed(1)} dB` : '—'}
          />
          <LcdReadout label="LIVE LUFS S" value={fmt(st?.lufsS, '')} />
        </div>
      </GlossPanel>
    </div>
  );
}
