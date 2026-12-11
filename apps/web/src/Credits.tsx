import { useEffect, useState } from 'react';
import { GlossPanel } from '@padlab/ui-kit';
import type { Manifest } from '@padlab/soundlib';
import { library } from './sounds';

const LICENCE_URL: Record<string, string> = {
  'CC0-1.0': 'https://creativecommons.org/publicdomain/zero/1.0/',
  'CC-BY-3.0': 'https://creativecommons.org/licenses/by/3.0/',
  'CC-BY-4.0': 'https://creativecommons.org/licenses/by/4.0/',
};

/** Sound and font credits (CC BY requires attribution for the grand piano). Shown on CLOUD. */
export function Credits() {
  const [m, setM] = useState<Manifest | null>(null);
  useEffect(() => {
    void library.loadManifest().then(setM);
  }, []);
  const groups = new Map<string, { licence: string; source: string; names: string[] }>();
  for (const i of m?.instruments ?? []) {
    const g = groups.get(i.credit) ?? { licence: i.license, source: i.source, names: [] };
    g.names.push(i.name);
    groups.set(i.credit, g);
  }
  return (
    <GlossPanel title="SOUND & FONT CREDITS">
      {[...groups].map(([credit, g]) => (
        <div key={credit} className="credit">
          <p>
            <b>{credit}</b>
          </p>
          <p className="hint">Used for: {g.names.join(', ')}.</p>
          <p className="hint">
            Licence:{' '}
            <a href={LICENCE_URL[g.licence] ?? '#'} target="_blank" rel="noreferrer">
              {g.licence}
            </a>
            {' · '}Source:{' '}
            <a href={g.source} target="_blank" rel="noreferrer">
              {g.source.replace(/^https:\/\//, '')}
            </a>
          </p>
        </div>
      ))}
      {!m && (
        <p className="hint">The sound library isn’t available, so there are no sound credits to show.</p>
      )}
      <div className="credit">
        <p>
          <b>Fonts: Michroma and Inter</b>
        </p>
        <p className="hint">
          SIL Open Font License 1.1 —{' '}
          <a href="https://openfontlicense.org" target="_blank" rel="noreferrer">
            openfontlicense.org
          </a>
          .
        </p>
      </div>
      <p className="hint">
        Samples are trimmed, looped where needed and re-encoded for PADLAB. Everything else is original PADLAB
        by VR.FX work.
      </p>
    </GlossPanel>
  );
}
