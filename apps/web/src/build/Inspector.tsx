import { ChromeButton, ChromeKnob, GlossPanel, HeartButton, ToggleChip } from '@padlab/ui-kit';
import { noteName, type Block, type Song, type Track } from '@padlab/model';
import type { Manifest } from '@padlab/soundlib';
import { stepNoteFor } from '@padlab/engine';
import { store } from '../state';
import { choiceKey, instrumentChoices, instrumentFromChoice, instrumentLabel } from '../instruments';
import { setHeart, useHearts } from '../library/hearts';

const HIGH_CUTS = [16000, 12000, 10000, 8000, 6000, 5000, 4000, 3000, 2000];

interface Props {
  song: Song;
  block: Block;
  blockIndex: number;
  track: Track;
  selStep: { t: string; i: number } | null;
  velPreset: number;
  setVelPreset: (v: number) => void;
  manifest: Manifest | null;
}

/** Knob wired to the song: one undo step per drag or −/+ press. */
function SongKnob(props: { label: string; value: number; min: number; max: number; step?: number; format?: (v: number) => string; hint?: string; undo: string; set: (s: Song, v: number) => void }) {
  return (
    <ChromeKnob label={props.label} value={props.value} min={props.min} max={props.max} step={props.step} format={props.format} hint={props.hint}
      onBegin={() => store.begin(props.undo)}
      onChange={(v) => store.edit(props.undo, (d) => props.set(d as Song, v))}
      onCommit={() => store.commit()} />
  );
}

/** Two-pole high-pass × low-pass magnitude, for the little Quick EQ curve. */
function eqCurve(lowCut: number | null, highCut: number | null): string {
  const pts: string[] = [];
  for (let x = 0; x <= 200; x += 4) {
    const f = 20 * Math.pow(1000, x / 200);
    let g = 1;
    if (lowCut) g *= Math.pow(f / lowCut, 2) / Math.sqrt(1 + Math.pow(f / lowCut, 4));
    if (highCut) g *= 1 / Math.sqrt(1 + Math.pow(f / highCut, 4));
    const db = Math.max(-24, 20 * Math.log10(g));
    pts.push(`${x},${(4 - db * 2).toFixed(1)}`);
  }
  return pts.join(' ');
}

export function Inspector({ song, block, blockIndex, track, selStep, velPreset, setVelPreset, manifest }: Props) {
  const ti = song.tracks.indexOf(track);
  const step = selStep ? block.parts.find((p) => p.trackId === selStep.t)?.steps.find((s) => s.i === selStep.i) : undefined;
  const stepTrack = selStep ? song.tracks.find((t) => t.id === selStep.t) : undefined;
  const g = track.groove, q = track.quickEq;
  const editStep = (label: string, fn: (s: NonNullable<typeof step>) => void) =>
    store.edit(label, (d) => { const s = d.blocks[blockIndex]!.parts.find((p) => p.trackId === selStep!.t)?.steps.find((x) => x.i === selStep!.i); if (s) fn(s); });
  const editTrack = (d: Song) => d.tracks[ti]!;
  const hearts = useHearts();

  return (
    <aside className="inspector">
      <GlossPanel title="TRACK">
        <label className="field"><span>Name</span>
          <input className="input" value={track.name} onChange={(e) => store.edit(`Rename track to ${e.target.value}`, (d) => { editTrack(d as Song).name = e.target.value; })} />
        </label>
        <label className="field"><span>Sound</span>
          <span className="row" style={{ flexWrap: 'nowrap' }}>
          <select className="input" style={{ flex: 1, minWidth: 0 }} value={choiceKey(track.instrument)} aria-label="Sound"
            onChange={(e) => {
              const { instrument, pitched } = instrumentFromChoice(e.target.value, track);
              const label = e.target.selectedOptions[0]?.textContent ?? 'sound';
              store.edit(`Load ${label} on ${track.name}`, (d) => {
                const t = editTrack(d as Song);
                t.instrument = instrument; t.pitched = pitched;
                if (t.originalInstrument) delete t.originalInstrument;   // the user chose a new sound
              });
            }}>
            {instrumentChoices(manifest, !!track.kitId).map((g) => (
              <optgroup key={g.group} label={g.group}>{g.options.map((o) => <option key={o.key} value={o.key}>{hearts.has(o.key) ? '♥ ' : ''}{o.label}</option>)}</optgroup>
            ))}
          </select>
          <HeartButton on={hearts.has(choiceKey(track.instrument))} what={instrumentLabel(track.instrument, manifest)}
            onToggle={() => setHeart(choiceKey(track.instrument), !hearts.has(choiceKey(track.instrument)), instrumentLabel(track.instrument, manifest))} />
          </span>
        </label>
        {track.originalInstrument && <p className="hint">On Windows this track plays the VST3 “{track.originalInstrument.id}”. Choosing a sound here replaces it.</p>}
        <p className="hint">Pads play {noteName(stepNoteFor(track))}{track.kitId ? ' (this kit piece)' : ''}.</p>
      </GlossPanel>

      <GlossPanel title="STEP">
        {step && stepTrack ? (
          <>
            <p className="hint" style={{ marginTop: 0 }}>{stepTrack.name}, step {selStep!.i + 1}</p>
            <div className="knobs">
              <ChromeKnob label="VELOCITY" value={step.vel} min={1} max={127} onBegin={() => store.begin('Change step velocity')} onChange={(v) => editStep('Change step velocity', (s) => { s.vel = v; })} onCommit={() => store.commit()} />
              <ChromeKnob label="CHANCE" value={step.chance} min={0} max={100} step={5} format={(v) => `${v}%`} onBegin={() => store.begin('Change step chance')} onChange={(v) => editStep('Change step chance', (s) => { s.chance = v; })} onCommit={() => store.commit()} />
              <ChromeKnob label="NUDGE" value={step.nudgeMs} min={-50} max={50} format={(v) => `${v > 0 ? '+' : ''}${v} ms`} onBegin={() => store.begin('Nudge step')} onChange={(v) => editStep('Nudge step', (s) => { s.nudgeMs = v; })} onCommit={() => store.commit()} />
            </div>
            <div className="row" style={{ marginTop: 8 }}>
              <span className="plate">RATCHET</span>
              {[1, 2, 3, 4].map((n) => <ChromeButton key={n} on={step.ratchet === n} onClick={() => editStep(`Ratchet ×${n}`, (s) => { s.ratchet = n; })}>{n}×</ChromeButton>)}
            </div>
          </>
        ) : <p className="hint" style={{ marginTop: 0 }}>Choose EDIT A STEP, then tap a pad to shape that hit.</p>}
      </GlossPanel>

      <GlossPanel title={`GROOVE · ${track.name}`}>
        <div className="row" style={{ marginBottom: 8 }}>
          <ToggleChip label="SWING" tone="feel" on={g.swingOn} onToggle={() => store.edit(`Turn ${track.name} swing ${g.swingOn ? 'off' : 'on'}`, (d) => { const x = editTrack(d as Song).groove; x.swingOn = !x.swingOn; })} />
          <ToggleChip label="HUMAN FEEL" tone="feel" on={g.humanOn} onToggle={() => store.edit(`Turn ${track.name} Human Feel ${g.humanOn ? 'off' : 'on'}`, (d) => { const x = editTrack(d as Song).groove; x.humanOn = !x.humanOn; })} />
        </div>
        <div className="knobs">
          <SongKnob label="SWING" value={g.swing} min={0} max={100} format={(v) => `${v}%`} undo={`Set ${track.name} swing`} set={(d, v) => { d.tracks[ti]!.groove.swing = v; }} />
          <SongKnob label="HUMAN FEEL" value={g.human} min={0} max={100} format={(v) => `${v}%`} undo={`Set ${track.name} Human Feel`} set={(d, v) => { d.tracks[ti]!.groove.human = v; }} />
        </div>
        <p className="hint">Human Feel now: ±{Math.round(g.human * 0.2)} ms timing, ±{Math.round(g.human * 0.15 * 1.27)} velocity.</p>
      </GlossPanel>

      <GlossPanel title="QUICK EQ">
        <div className="row" style={{ marginBottom: 8 }}>
          <ToggleChip label="LOW CUT" tone="solo" on={q.lowCutOn} onToggle={() => store.edit(`Turn ${track.name} low cut ${q.lowCutOn ? 'off' : 'on'}`, (d) => { const x = editTrack(d as Song).quickEq; x.lowCutOn = !x.lowCutOn; })} />
          <ToggleChip label="HIGH CUT" tone="hc" on={q.highCutOn} onToggle={() => store.edit(`Turn ${track.name} high cut ${q.highCutOn ? 'off' : 'on'}`, (d) => { const x = editTrack(d as Song).quickEq; x.highCutOn = !x.highCutOn; })} />
        </div>
        <div className="knobs">
          <SongKnob label="LOW CUT" value={q.lowCutHz} min={50} max={400} step={25} format={(v) => `${v} Hz`} undo={`Set ${track.name} low cut`} set={(d, v) => { d.tracks[ti]!.quickEq.lowCutHz = v; }} />
          <SongKnob label="HIGH CUT" value={Math.max(0, HIGH_CUTS.indexOf(q.highCutHz))} min={0} max={HIGH_CUTS.length - 1} format={(v) => `${HIGH_CUTS[v]! / 1000} kHz`}
            undo={`Set ${track.name} high cut`} set={(d, v) => { d.tracks[ti]!.quickEq.highCutHz = HIGH_CUTS[v]!; }} />
        </div>
        <svg className="eqcurve" viewBox="0 0 200 56" role="img" aria-label="Quick EQ curve">
          <rect width="200" height="56" rx="6" fill="var(--lcd-bg)" />
          {[100, 1000, 10000].map((f) => { const x = (Math.log10(f / 20) / 3) * 200; return <line key={f} x1={x} x2={x} y1="0" y2="56" stroke="#1C3A27" />; })}
          <polyline fill="none" stroke="var(--lcd-value)" strokeWidth="2.5" points={eqCurve(q.lowCutOn ? q.lowCutHz : null, q.highCutOn ? q.highCutHz : null)} />
        </svg>
      </GlossPanel>

      <GlossPanel title="INSERT FX">
        <p className="hint" style={{ marginTop: 0 }}>Effect slots arrive with CONSOLE (W08).</p>
      </GlossPanel>

      <GlossPanel title="SET ALL VELOCITIES">
        <div className="knobs">
          <ChromeKnob label="NEW HITS" value={velPreset} min={1} max={127} onChange={setVelPreset} hint="Velocity for new hits, and the value SET ALL uses." />
        </div>
        <div className="row" style={{ margin: '8px 0' }}>
          {[64, 100, 127].map((v) => <ChromeButton key={v} on={velPreset === v} onClick={() => setVelPreset(v)}>{v}</ChromeButton>)}
        </div>
        <div className="row">
          <ChromeButton className="go" onClick={() => store.edit(`Set velocity ${velPreset} on ${track.name}`, (d) => {
            d.blocks[blockIndex]!.parts.filter((p) => p.trackId === track.id).forEach((p) => p.steps.forEach((s) => { s.vel = velPreset; }));
          })}>THIS TRACK</ChromeButton>
          <ChromeButton className="go" onClick={() => store.edit(`Set velocity ${velPreset} on all tracks`, (d) => {
            d.blocks[blockIndex]!.parts.forEach((p) => p.steps.forEach((s) => { s.vel = velPreset; }));
          })}>ALL TRACKS</ChromeButton>
        </div>
      </GlossPanel>
    </aside>
  );
}
