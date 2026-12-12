/**
 * FILE menu, IMPORT REPORT and drag & drop (Windows FILE menu notes 2026-12-03): OPEN takes every format PADLAB
 * reads (other programs' projects open as a new song), IMPORT MIDI adds a file to the open song as new Patterns,
 * and a file dropped on the window does the same by type (.mid = import into this song, .padlab opens, others open
 * as a new song).
 */
import { useEffect, useState } from 'react';
import { ChromeButton, KEYS } from '@padlab/ui-kit';
import {
  addMilestone,
  importInto,
  isImportable,
  listMilestones,
  readAny,
  readMilestone,
  replaceSong,
  templateFrom,
  TEMPLATE_KINDS,
  writePadlab,
  type TemplateKind,
} from '@padlab/model';
import { rememberedStandIn } from './importMap';
import { autosaver, projectFiles, store } from '../state';
import { saveTemplate } from './db';
import { openMenu, type MenuItem } from '../menu';
import {
  chooseFile,
  currentFile,
  describeOpenError,
  openBytes,
  openFromDevice,
  quickSave,
  saveToDevice,
} from './session';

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
    { sep: true },
    {
      label: 'SAVE AS TEMPLATE…',
      hint: 'Keep this song’s sounds (and its Patterns, or all of it) to start new songs from: START › + NEW PROJECT › MY TEMPLATES.',
      action: openSaveTemplate,
    },
    {
      label: 'NEW MILESTONE…',
      hint: 'Keep the whole song as it is now, inside its file, for good.',
      action: openNewMilestone,
    },
    { label: 'TIME MACHINE…', hint: 'Go back to a milestone of this song.', action: openTimeMachine },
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

// ---------------------------------------------------------------- My Templates, milestones, Time Machine

type Dialog = 'template' | 'milestone' | 'machine';
let showDialog: ((d: Dialog) => void) | null = null;
export const openSaveTemplate = () => showDialog?.('template');
export const openNewMilestone = () => showDialog?.('milestone');
export const openTimeMachine = () => showDialog?.('machine');

/** FILE > SAVE AS TEMPLATE…, NEW MILESTONE…, TIME MACHINE… (Windows MyTemplates, TimeMachine). */
export function FileDialogs({ say }: { say: (m: string) => void }) {
  const [d, setD] = useState<Dialog | null>(null);
  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');
  const [kind, setKind] = useState<TemplateKind>('sounds');
  const [, setTick] = useState(0);
  useEffect(() => {
    showDialog = (x) => {
      const s = store.get();
      setName(
        x === 'template'
          ? s.meta.title
          : x === 'milestone'
            ? `${s.meta.title} · ${new Date().toLocaleDateString()}`
            : '',
      );
      setNotes('');
      setD(x);
    };
    return () => {
      showDialog = null;
    };
  }, []);
  useEffect(() => {
    if (!d) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setD(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [d]);
  if (!d) return null;
  const close = () => setD(null);
  const saveTpl = async () => {
    const t = templateFrom(store.get(), kind, name.trim() || 'My Template');
    const bytes = writePadlab(t, kind === 'project' ? Object.fromEntries(projectFiles) : {});
    await saveTemplate({
      id: `tpl-${Date.now()}`,
      name: t.meta.templateName!,
      kind,
      at: new Date().toISOString(),
      bytes,
    });
    say(`Saved “${t.meta.templateName}” to My Templates (START › + NEW PROJECT › MY TEMPLATES).`);
    close();
  };
  const saveMilestone = async () => {
    for (const [k, v] of Object.entries(addMilestone(projectFiles, store.get(), name, notes)))
      projectFiles.set(k, v);
    await autosaver.saveNow('milestone', true).catch(() => undefined);
    const f = currentFile();
    // Windows saves the song with it; a song that was never saved keeps it in autosave until it is
    if (f.where !== 'new') await quickSave().catch(() => undefined);
    say(
      `Milestone “${name.trim() || 'Milestone'}” is in this song${f.where === 'new' ? ' (it goes into the file when you save)' : ''}. FILE › TIME MACHINE brings it back.`,
    );
    close();
  };
  const list = listMilestones(projectFiles).reverse();
  return (
    <div
      className="modal"
      role="dialog"
      aria-modal="true"
      aria-label={
        d === 'template' ? 'Save as template' : d === 'milestone' ? 'New milestone' : 'Time Machine'
      }
      onClick={(e) => e.target === e.currentTarget && close()}
    >
      <div className="pl-gloss mx-why file-dlg">
        {d === 'template' && (
          <>
            <h2 className="pl-gloss-title">SAVE AS TEMPLATE</h2>
            <label className="file-field">
              <span className="plate">NAME</span>
              <input
                value={name}
                maxLength={40}
                onChange={(e) => setName(e.target.value)}
                aria-label="Template name"
                autoFocus
              />
            </label>
            <div className="choice2">
              {(Object.keys(TEMPLATE_KINDS) as TemplateKind[]).map((k) => (
                <ChromeButton key={k} on={kind === k} onClick={() => setKind(k)}>
                  <b>{TEMPLATE_KINDS[k].name}</b>
                  <span className="psub">{TEMPLATE_KINDS[k].what}</span>
                </ChromeButton>
              ))}
            </div>
            <div className="row">
              <ChromeButton className="go" onClick={() => void saveTpl()}>
                SAVE TEMPLATE
              </ChromeButton>
              <ChromeButton onClick={close}>CANCEL</ChromeButton>
            </div>
          </>
        )}
        {d === 'milestone' && (
          <>
            <h2 className="pl-gloss-title">NEW MILESTONE</h2>
            <p className="hint">
              A milestone keeps the whole song as it is now, inside its file, for good. FILE › TIME MACHINE
              brings it back.
            </p>
            <label className="file-field">
              <span className="plate">NAME</span>
              <input
                value={name}
                maxLength={60}
                onChange={(e) => setName(e.target.value)}
                aria-label="Milestone name"
                autoFocus
              />
            </label>
            <label className="file-field">
              <span className="plate">NOTES</span>
              <textarea
                value={notes}
                rows={3}
                onChange={(e) => setNotes(e.target.value)}
                aria-label="Milestone notes"
              />
            </label>
            <div className="row">
              <ChromeButton className="go" onClick={() => void saveMilestone()}>
                SAVE MILESTONE
              </ChromeButton>
              <ChromeButton onClick={close}>CANCEL</ChromeButton>
            </div>
          </>
        )}
        {d === 'machine' && (
          <>
            <h2 className="pl-gloss-title">TIME MACHINE</h2>
            <div className="mx-why-list">
              {list.length ? (
                list.map((m) => (
                  <section key={m.entry} className="tm-row">
                    <div>
                      <h3>{m.name}</h3>
                      <p>
                        {new Date(m.created).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                      </p>
                      {m.notes && <p>{m.notes}</p>}
                    </div>
                    <ChromeButton
                      onClick={() => {
                        try {
                          const song = readMilestone(projectFiles, m);
                          store.edit(`Restore milestone “${m.name}”`, (draft) => replaceSong(draft, song));
                          say(`Back to “${m.name}”. Ctrl+Z returns to where you were.`);
                          setTick((n) => n + 1);
                          close();
                        } catch (e) {
                          say(e instanceof Error ? e.message : String(e));
                        }
                      }}
                      data-hint="The whole song goes back to this milestone, as one step (Ctrl+Z undoes it)."
                    >
                      RESTORE
                    </ChromeButton>
                  </section>
                ))
              ) : (
                <p>No milestones yet. FILE › NEW MILESTONE… keeps the song as it is now.</p>
              )}
            </div>
            <p className="hint">Autosaved versions (the last 20) are in CLOUD › VERSION HISTORY.</p>
            <ChromeButton onClick={close}>CLOSE</ChromeButton>
          </>
        )}
      </div>
    </div>
  );
}
