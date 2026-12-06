import { useEffect, useState } from 'react';
import { ChromeButton, GlossPanel } from '@padlab/ui-kit';
import { noteName } from '@padlab/model';
import type { Manifest } from '@padlab/soundlib';
import { store, useSong } from './state';
import { ensureEngine } from './transport';
import { library, isLoaded, useLibraryProgress } from './sounds';

const KEYS = Array.from({ length: 25 }, (_, i) => 48 + i); // C3–C5
const BLACK = [1, 3, 6, 8, 10];

/**
 * W04 sound check: every instrument in the library, loaded onto a track and played from on-screen keys.
 * Loading is a normal undoable song edit ("Load Grand Piano on Piano").
 */
export function SoundCheck() {
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [missing, setMissing] = useState(false);
  const tracks = useSong((s) => s.tracks);
  const [trackId, setTrackId] = useState('t10');
  const progress = useLibraryProgress();
  const track = tracks.find((t) => t.id === trackId) ?? tracks[0]!;
  const trackIndex = tracks.indexOf(track);
  const current = library.forInstrument(track.instrument);

  useEffect(() => {
    void library.loadManifest().then((m) => {
      setManifest(m);
      setMissing(!m);
    });
  }, []);

  const load = (id: string) => {
    const e = library.get(id);
    if (!e) return;
    store.edit(`Load ${e.name} on ${track.name}`, (d) => {
      const t = d.tracks.find((x) => x.id === track.id)!;
      t.instrument = { type: 'sampler', id };
      t.pitched = !e.kit;
    });
    void ensureEngine();
  };
  const down = (note: number) => void ensureEngine().then((e) => e.noteOn(trackIndex, note, 0.8));
  const up = (note: number) => void ensureEngine().then((e) => e.noteOff(trackIndex, note));
  const mb = (b: number) => (b / 1048576).toFixed(1);

  if (missing) {
    return (
      <GlossPanel title="W04 · SOUND CHECK">
        <p className="hint" style={{ marginTop: 0 }}>
          The sound library isn’t built on this computer yet. Run <code>pnpm soundlib</code> (needs git and
          ffmpeg), then reload.
        </p>
      </GlossPanel>
    );
  }
  return (
    <GlossPanel title="W04 · SOUND CHECK">
      <div className="row">
        <label className="plate">
          TRACK
          <select
            className="input-inline"
            value={track.id}
            onChange={(e) => setTrackId(e.target.value)}
            aria-label="Track to load onto"
          >
            {tracks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <span className="hint" style={{ margin: 0 }}>
          Now: <b style={{ color: '#fff' }}>{current?.name ?? 'built-in test sound'}</b>
          {current && !isLoaded(current.id) ? ' (downloading…)' : ''}
        </span>
      </div>
      {progress.map((p) => (
        <p key={p.id} className={`hint${p.error ? ' warn' : ''}`}>
          {p.error
            ? `${p.name}: ${p.error}`
            : `Downloading ${p.name}: ${mb(p.loadedBytes)} of ${mb(p.totalBytes)} MB`}
        </p>
      ))}
      <div className="libgrid">
        {manifest?.instruments.map((e) => (
          <ChromeButton
            key={e.id}
            on={current?.id === e.id}
            onClick={() => load(e.id)}
            data-hint={`${e.name} · ${mb(library.downloadBytes(e))} MB · ${e.license}`}
          >
            {e.name}
          </ChromeButton>
        ))}
      </div>
      <div className="keys" aria-label="Keyboard" data-hint="Play the track's sound. Hold a key to sustain.">
        {KEYS.map((n) => (
          <button
            key={n}
            className={`key${BLACK.includes(n % 12) ? ' black' : ''}`}
            aria-label={noteName(n)}
            onPointerDown={(e) => {
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                /* synthetic event */
              }
              down(n);
            }}
            onPointerUp={() => up(n)}
            onPointerCancel={() => up(n)}
          >
            {n % 12 === 0 ? noteName(n) : ''}
          </button>
        ))}
      </div>
      {manifest && (
        <p className="hint">
          Library on this device: {manifest.instruments.length} instruments, {mb(manifest.totalBytes)} MB of
          the 350 MB limit. Credits are on the VAULT screen.
        </p>
      )}
    </GlossPanel>
  );
}
