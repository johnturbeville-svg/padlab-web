/**
 * FILE menu, IMPORT REPORT and drag & drop (Windows FILE menu notes 2026-12-03): OPEN takes every format PADLAB
 * reads (other programs' projects open as a new song), IMPORT MIDI adds a file to the open song as new Patterns,
 * and a file dropped on the window does the same by type (.mid = import into this song, .padlab opens, others open
 * as a new song).
 */
import { useEffect, useState } from 'react';
import { ChromeButton, KEYS } from '@padlab/ui-kit';
import { importInto, isImportable, readAny } from '@padlab/model';
import { rememberedStandIn } from './importMap';
import { store } from '../state';
import { openMenu, type MenuItem } from '../menu';
import { chooseFile, describeOpenError, openBytes, openFromDevice, quickSave, saveToDevice } from './session';

// ---------------------------------------------------------------- IMPORT REPORT

let showReport: ((r: { title: string; lines: string[] }) => void) | null = null;
/** Shows what an import brought across (stand-ins, what was left out). */
export const openReport = (title: string, lines: string[]) => showReport?.({ title, lines });

export function ImportReport() {
  const [r, setR] = useState<{ title: string; lines: string[] } | null>(null);
  useEffect(() => {
    showReport = setR;
    return () => {
      showReport = null;
    };
  }, []);
  useEffect(() => {
    if (!r) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter') setR(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [r]);
  if (!r) return null;
  return (
    <div
      className="modal"
      role="dialog"
      aria-modal="true"
      aria-label="Import report"
      onClick={(e) => e.target === e.currentTarget && setR(null)}
    >
      <div className="pl-gloss mx-why">
        <h2 className="pl-gloss-title">IMPORT REPORT · {r.title.toUpperCase()}</h2>
        <div className="mx-why-list">
          {r.lines.map((l, i) => (
            <p key={i}>{l}</p>
          ))}
        </div>
        <ChromeButton className="go" onClick={() => setR(null)}>
          OK
        </ChromeButton>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- actions

/** Opens bytes by name: a .padlab, or another program's project as a new song (with its report). */
export function openNamed(name: string, bytes: Uint8Array, say: (m: string) => void) {
  try {
    const r = openBytes(name, bytes);
    if (isImportable(name) && r.notes.length) openReport(r.title, r.notes);
    say(`Opened “${r.title}”.`);
    return true;
  } catch (e) {
    say(describeOpenError(e));
    return false;
  }
}

/** IMPORT MIDI (or any project's notes) into the open song: new Patterns, one undo step. */
export function importNamed(name: string, bytes: Uint8Array, say: (m: string) => void) {
  try {
    const a = readAny(name, bytes, rememberedStandIn);
    let lines: string[] = [];
    store.edit(`Import ${name}`, (d) => {
      lines = importInto(d, a);
    });
    openReport(name, lines);
    say(`Imported “${name}” into this song as new Patterns (Ctrl+Z takes it back).`);
  } catch (e) {
    say(describeOpenError(e));
  }
}

export async function importMidiFile(say: (m: string) => void) {
  const f = await chooseFile('.mid,.midi,.wrk,.flp,.dawproject,.als,.rpp');
  if (f) importNamed(f.name, new Uint8Array(await f.arrayBuffer()), say);
}

export async function openAny(say: (m: string) => void) {
  try {
    const r = await openFromDevice();
    if (!r) return say('Open cancelled.');
    if (r.imported && r.notes.length) openReport(r.title, r.notes);
    say(`Opened “${r.title}”.${!r.imported && r.notes.length ? ' ' + r.notes.join(' ') : ''}`);
  } catch (e) {
    say(describeOpenError(e));
  }
}

/** The FILE menu (Windows): new, open, save, import, export. */
export function openFileMenu(
  el: Element,
  say: (m: string) => void,
  go: (screen: 'start' | 'bounce') => void,
) {
  const items: MenuItem[] = [
    {
      label: 'NEW SONG…',
      hint: 'START: a blank song, a template or a demo.',
      action: () => go('start'),
    },
    {
      label: `OPEN…  ${KEYS.open}`,
      hint: 'Open a PADLAB song, or a MIDI, Cakewalk, FL Studio, Ableton, REAPER or DAWproject file as a new song.',
      action: () => void openAny(say),
    },
    {
      label: `SAVE  ${KEYS.save}`,
      action: () =>
        void quickSave()
          .then(say)
          .catch((e: unknown) => say(describeOpenError(e))),
    },
    {
      label: `SAVE AS…  ${KEYS.saveAs}`,
      action: () =>
        void saveToDevice(true)
          .then((n) => say(n ? `Saved “${n}”.` : 'Save cancelled.'))
          .catch((e: unknown) => say(describeOpenError(e))),
    },
    { sep: true },
    {
      label: `IMPORT MIDI…  ${KEYS.importMidi}`,
      hint: 'Adds a MIDI file (or another program’s notes) to this song as new Patterns, after the last clip on ROW 1.',
      action: () => void importMidiFile(say),
    },
    { label: 'EXPORT…  F12', action: () => go('bounce') },
  ];
  openMenu(el, items);
}

/** Drag & drop onto the window: .mid imports into this song, .padlab opens, other projects open as a new song. */
export function useFileDrop(say: (m: string) => void, after: () => void) {
  const [over, setOver] = useState(false);
  useEffect(() => {
    let depth = 0;
    const isFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
    const enter = (e: DragEvent) => {
      if (!isFiles(e)) return;
      depth++;
      setOver(true);
    };
    const leave = (e: DragEvent) => {
      if (!isFiles(e)) return;
      if (--depth <= 0) {
        depth = 0;
        setOver(false);
      }
    };
    const overFn = (e: DragEvent) => {
      if (!isFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const drop = (e: DragEvent) => {
      if (!isFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setOver(false);
      const f = e.dataTransfer?.files[0];
      if (!f) return;
      // audio files are SONG's to place on a row; leave them to its own drop handling
      if (/\.(wav|mp3|flac|aiff?|ogg|opus|m4a)$/i.test(f.name)) return;
      void f.arrayBuffer().then((buf) => {
        const bytes = new Uint8Array(buf);
        if (/\.midi?$/i.test(f.name)) importNamed(f.name, bytes, say);
        else if (/\.(padlab|json)$/i.test(f.name) || isImportable(f.name)) {
          if (openNamed(f.name, bytes, say)) after();
        } else
          say(
            `PADLAB can’t open “${f.name}”. It opens .padlab songs and MIDI, Cakewalk, FL Studio, Ableton, REAPER and DAWproject files.`,
          );
      });
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', overFn);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', overFn);
      window.removeEventListener('drop', drop);
    };
  }, [say, after]);
  return over;
}
