import { useMemo, useState } from 'react';
import { GlossPanel } from '@padlab/ui-kit';
import { searchCatalog } from '@padlab/model';
import { SCREENS, type ScreenId } from '../screens';
import { projectFiles, store } from '../state';
import { buildCatalog } from './catalog';
import { useManifest } from './LibraryScreen';
import { setLibraryFocus } from './focus';

interface Cmd {
  id: string;
  label: string;
  sub: string;
  run: () => void;
}

/** Ctrl+K: jump to any screen or command, or find any sound (the LIBRARY index). */
export function CommandPalette({
  onClose,
  onGo,
  commands,
}: {
  onClose: () => void;
  onGo: (s: ScreenId) => void;
  commands: { label: string; sub: string; run: () => void }[];
}) {
  const manifest = useManifest();
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const catalog = useMemo(
    () =>
      buildCatalog(
        manifest,
        store.get(),
        [...projectFiles.keys()].filter((p) => p.startsWith('audio/')),
      ),
    [manifest],
  );
  const items: Cmd[] = useMemo(() => {
    const words = q.toLowerCase().trim();
    const base: Cmd[] = [
      ...SCREENS.map((s) => ({
        id: `go:${s.id}`,
        label: s.name,
        sub: `Go to screen${s.key ? ` · ${s.key}` : ''}`,
        run: () => onGo(s.id),
      })),
      ...commands.map((c, i) => ({ id: `cmd:${i}`, ...c })),
    ].filter((c) => !words || `${c.label} ${c.sub}`.toLowerCase().includes(words));
    const sounds: Cmd[] = words
      ? searchCatalog(catalog, words)
          .slice(0, 12)
          .map((i) => ({
            id: i.key,
            label: i.name,
            sub: `${i.tag} · ${i.desc}`,
            run: () => {
              setLibraryFocus({ key: i.key, query: q });
              onGo('library');
            },
          }))
      : [];
    return [...base, ...sounds].slice(0, 20);
  }, [q, catalog, commands, onGo]);
  const pick = (c: Cmd | undefined) => {
    if (!c) return;
    onClose();
    c.run();
  };

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Command search" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: '100%', maxWidth: 720 }}>
        <GlossPanel title="SEARCH EVERYTHING">
          <input
            className="input lib-search"
            autoFocus
            value={q}
            placeholder="Screens, commands, sounds, effects, presets…"
            aria-label="Search everything"
            onChange={(e) => {
              setQ(e.target.value);
              setAt(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              else if (e.key === 'ArrowDown') setAt(Math.min(items.length - 1, at + 1));
              else if (e.key === 'ArrowUp') setAt(Math.max(0, at - 1));
              else if (e.key === 'Enter') pick(items[at]);
              else return;
              e.preventDefault();
            }}
          />
          <div className="cmd-list" role="listbox" aria-label="Results">
            {items.map((c, i) => (
              <button
                key={c.id}
                role="option"
                aria-selected={i === at}
                className={`cmd-item${i === at ? ' sel' : ''}`}
                onMouseEnter={() => setAt(i)}
                onClick={() => pick(c)}
              >
                <b>{c.label}</b>
                <span>{c.sub}</span>
              </button>
            ))}
            {!items.length && <p className="hint">Nothing matches.</p>}
          </div>
        </GlossPanel>
      </div>
    </div>
  );
}
