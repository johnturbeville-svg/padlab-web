/**
 * SongStore — the single source of truth for the open song, with one UndoManager (native M02 "Undo").
 * Every edit goes through `edit(label, recipe)` and becomes one undoable step with a human label,
 * e.g. "Set velocity 100 on all tracks". Drags use begin()/commit() so one gesture = one undo step.
 */
import { strFromU8, strToU8 } from 'fflate';
import { applyPatches, enablePatches, produce, produceWithPatches, type Draft, type Patch } from 'immer';
import type { Song } from './types';

enablePatches();

export interface UndoEntry {
  label: string;
  patches: Patch[];
  inverse: Patch[];
}
type Listener = () => void;

export class SongStore {
  private song: Song;
  private undoStack: UndoEntry[] = [];
  private redoStack: UndoEntry[] = [];
  private listeners = new Set<Listener>();
  private txn: UndoEntry | null = null;
  /** Increments on every change; autosave compares it to know when there is something new. */
  revision = 0;

  constructor(
    song: Song,
    private readonly maxUndo = 1000,
  ) {
    this.song = song;
  }

  get = (): Song => this.song;

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  /** Make one undoable change. Inside a transaction the change joins the open step. */
  edit(label: string, recipe: (draft: Draft<Song>) => void): void {
    const [next, patches, inverse] = produceWithPatches(this.song, recipe);
    if (!patches.length) return; // nothing really changed → no undo step
    // The "modified" stamp is not part of the undo step: it always shows the last change.
    this.song = produce(next, (d) => {
      d.meta.modified = new Date().toISOString();
    });
    if (this.txn) {
      this.txn.patches.push(...patches);
      this.txn.inverse.unshift(...inverse);
    } else {
      this.push({ label, patches, inverse });
    }
    this.changed();
  }

  /** Start grouping edits (e.g. a knob drag). */
  begin(label: string): void {
    if (!this.txn) this.txn = { label, patches: [], inverse: [] };
  }

  /** Finish the group; it becomes one undo step if anything changed. */
  commit(): void {
    const t = this.txn;
    this.txn = null;
    if (t && t.patches.length) this.push(t);
  }

  /** Abandon the group and put the song back as it was before begin(). */
  cancel(): void {
    const t = this.txn;
    this.txn = null;
    if (t && t.inverse.length) {
      this.song = applyPatches(this.song, t.inverse);
      this.changed();
    }
  }

  undo(): string | null {
    this.commit();
    const e = this.undoStack.pop();
    if (!e) return null;
    this.song = applyPatches(this.song, e.inverse);
    this.redoStack.push(e);
    this.changed();
    return e.label;
  }

  redo(): string | null {
    const e = this.redoStack.pop();
    if (!e) return null;
    this.song = applyPatches(this.song, e.patches);
    this.undoStack.push(e);
    this.changed();
    return e.label;
  }

  canUndo = () => this.undoStack.length > 0 || !!this.txn?.patches.length;
  canRedo = () => this.redoStack.length > 0;
  /** Labels for the Undo history panel, oldest first. */
  history = (): string[] => this.undoStack.map((e) => e.label);
  nextUndoLabel = (): string | undefined => this.undoStack.at(-1)?.label;
  nextRedoLabel = (): string | undefined => this.redoStack.at(-1)?.label;

  /**
   * Undo history for the song file (Windows C15: `undo.bin`, here `undo.json`): the last `max` steps, oldest first.
   * Redo is not kept. An open gesture (begin without commit) is not included.
   */
  undoForFile(max = 200): UndoEntry[] {
    return this.undoStack.slice(-max);
  }

  /**
   * Puts saved undo steps back after a song is opened. They are checked first: every step must undo cleanly from
   * the song as it is now, back to the oldest; if one doesn't (the file was changed elsewhere), none are kept.
   * Returns how many steps came back.
   */
  restoreUndo(entries: unknown): number {
    if (!Array.isArray(entries)) return 0;
    const ok = (e: unknown): e is UndoEntry => {
      const x = e as UndoEntry;
      return !!x && typeof x.label === 'string' && Array.isArray(x.patches) && Array.isArray(x.inverse);
    };
    if (!entries.every(ok)) return 0;
    try {
      let s = this.song;
      for (let i = entries.length - 1; i >= 0; i--) s = applyPatches(s, entries[i]!.inverse);
    } catch {
      return 0;
    }
    this.undoStack = entries.slice(-this.maxUndo);
    this.redoStack = [];
    this.changed();
    return this.undoStack.length;
  }

  /** Replace the whole song (open, new song). Clears undo. */
  load(song: Song): void {
    this.txn = null;
    this.song = song;
    this.undoStack = [];
    this.redoStack = [];
    this.changed();
  }

  private push(e: UndoEntry) {
    this.undoStack.push(e);
    if (this.undoStack.length > this.maxUndo) this.undoStack.shift();
    this.redoStack = [];
  }

  private changed() {
    this.revision++;
    this.listeners.forEach((l) => l());
  }
}

/** The undo history's file inside a .padlab (and the autosave copy). */
export const UNDO_FILE = 'undo.json';
export function undoFileBytes(store: SongStore, maxBytes = 4_000_000): Uint8Array {
  // a big step (an import) can make the history large: keep the newest steps that fit, so autosave stays quick
  let steps = store.undoForFile();
  let bytes = strToU8(JSON.stringify(steps));
  while (bytes.length > maxBytes && steps.length) {
    steps = steps.slice(Math.ceil(steps.length / 2));
    bytes = strToU8(JSON.stringify(steps));
  }
  return bytes;
}
/** The saved steps, or null when the file is damaged (then the song opens without them). */
export function readUndoFile(bytes: Uint8Array | undefined): unknown {
  if (!bytes) return null;
  try {
    return JSON.parse(strFromU8(bytes));
  } catch {
    return null;
  }
}
