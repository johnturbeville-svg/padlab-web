import { ChromeButton, GlossPanel, LcdReadout } from '@padlab/ui-kit';
import { ensureEngine, engineError, useEngine, useEngineStatus } from './transport';

/** Engine and output status (moved here from the W03 check panel). Shown on CLOUD until a settings screen exists. */
export function AudioStatus() {
  const engine = useEngine();
  const st = useEngineStatus();
  const info = engine?.info;
  const db = (v: number | undefined) => (v === undefined || v < -99 ? '—' : v.toFixed(1));
  return (
    <GlossPanel title="AUDIO">
      <div className="row">
        <LcdReadout
          label="ENGINE"
          value={info ? (info.mode === 'wasm' ? 'WASM' : 'FALLBACK') : '—'}
          testId="engine-mode"
        />
        <LcdReadout label="ISOLATED" value={crossOriginIsolated ? 'YES' : 'NO'} testId="isolated" />
        <LcdReadout label="LATENCY" value={info ? `${info.latencyMs} ms` : '—'} />
        <LcdReadout label="RATE" value={info ? `${(info.sampleRate / 1000).toFixed(1)} k` : '—'} />
        <LcdReadout label="PEAK dB" value={db(st?.masterPeakDb)} testId="peak" />
        <LcdReadout label="TRUE PEAK" value={db(st?.truePeakDb)} />
        <LcdReadout label="LUFS S" value={db(st?.lufsS)} />
        {!engine && (
          <ChromeButton className="go big" onClick={() => void ensureEngine()} data-testid="start-audio">
            START AUDIO
          </ChromeButton>
        )}
      </div>
      {info?.mode === 'fallback' && (
        <p className="hint warn">
          No sound engine: {info.reason}. Run <code>pnpm build:dsp</code>.
        </p>
      )}
      {engineError() && (
        <p className="hint warn" role="alert">
          {engineError()}
        </p>
      )}
    </GlossPanel>
  );
}
