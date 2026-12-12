/**
 * My Templates and Time Machine (Windows src/io/MyTemplates.*, TimeMachine.*).
 * A template is a song saved for starting new ones: SOUNDS (tracks, sounds, MIXER, tempo, key; one empty 4-bar
 * Pattern), SOUNDS + PATTERNS (+ Patterns and their chords; SONG empty) or WHOLE PROJECT.
 * Milestones live inside the .padlab as `milestones/<stamp>.json` (the whole song) plus `milestones/index.json`;
 * they are never pruned. Restoring one is a single undo step at the caller.
 */
import { strFromU8, strToU8 } from 'fflate';
import type { Song } from './types';
import { normalizeSong, songForFile } from './file';

export type TemplateKind = 'sounds' | 'patterns' | 'project';
export const TEMPLATE_KINDS: Record<TemplateKind, { name: string; what: string }> = {
  sounds: { name: 'SOUNDS', what: 'Tracks, sounds, MIXER, tempo and key, with one empty 4-bar Pattern.' },
  patterns: {
    name: 'SOUNDS + PATTERNS',
    what: 'The sounds plus every Pattern and its chords; SONG starts empty.',
  },
  project: { name: 'WHOLE PROJECT', what: 'Everything: Patterns, SONG, Markers, NOTES and audio.' },
};

/** The song a template keeps (a copy; the open song is untouched). */
export function templateFrom(song: Song, kind: TemplateKind, name: string): Song {
  const t = structuredClone(song);
  t.meta.templateKind = kind;
  t.meta.templateName = name;
  if (kind === 'project') return t;
  t.arrange.clips = [];
  t.arrange.sections = [];
  t.arrange.automation = [];
  t.arrange.lanes = t.arrange.lanes.filter((l) => l.type === 'block');
  t.tracks = t.tracks.filter((x) => x.instrument.type !== 'audio');
  for (const x of t.tracks) delete x.freeze;
  if (kind === 'sounds') {
    const first = t.blocks[0];
    t.blocks = [
      {
        id: first?.id ?? 'b1',
        name: 'Pattern 1',
        color: first?.color ?? '#3AA0FF',
        lengthSteps: Math.round(16 * (t.transport.timeSig[0] / t.transport.timeSig[1])) * 4,
        stepsPerBeat: 4,
        parts: [],
        chords: [],
        voicing: {},
      },
    ];
    t.notebook.text = '';
    t.notebook.progressions = [];
  }
  return t;
}

/** A new song from one of my templates: new dates, the default title, and where it came from. */
export function songFromMyTemplate(template: Song, now = new Date()): Song {
  const s = structuredClone(template);
  const iso = now.toISOString();
  s.meta.title = 'Untitled Song';
  s.meta.created = s.meta.modified = iso;
  s.meta.templateSource = template.meta.templateName ?? 'My Template';
  delete s.meta.templateKind;
  delete s.meta.templateName;
  return s;
}

// ---------------------------------------------------------------- Time Machine

export interface Milestone {
  /** File inside the .padlab: "milestones/<stamp>.json". */
  entry: string;
  name: string;
  notes: string;
  created: string;
}
const INDEX = 'milestones/index.json';

export function listMilestones(files: Record<string, Uint8Array> | Map<string, Uint8Array>): Milestone[] {
  const get = (k: string) => (files instanceof Map ? files.get(k) : files[k]);
  const raw = get(INDEX);
  if (!raw) return [];
  try {
    const list = JSON.parse(strFromU8(raw)) as Milestone[];
    return Array.isArray(list) ? list.filter((m) => typeof m.entry === 'string' && get(m.entry)) : [];
  } catch {
    return [];
  }
}

/** The files to add for a new milestone of `song` (the whole song, as it would be saved). */
export function addMilestone(
  files: Record<string, Uint8Array> | Map<string, Uint8Array>,
  song: Song,
  name: string,
  notes: string,
  now = new Date(),
): Record<string, Uint8Array> {
  const created = now.toISOString();
  const entry = `milestones/${created.replace(/[:.]/g, '-')}.json`;
  const list = [
    ...listMilestones(files),
    { entry, name: name.trim() || 'Milestone', notes: notes.trim(), created },
  ];
  return {
    [entry]: strToU8(JSON.stringify(songForFile(song))),
    [INDEX]: strToU8(JSON.stringify(list, null, 1)),
  };
}

/** The song a milestone holds, upgraded like any song that is opened. */
export function readMilestone(
  files: Record<string, Uint8Array> | Map<string, Uint8Array>,
  m: Milestone,
): Song {
  const raw = files instanceof Map ? files.get(m.entry) : files[m.entry];
  if (!raw) throw new Error('That milestone is missing from the file.');
  return normalizeSong(JSON.parse(strFromU8(raw))).song;
}

/** Replaces the whole song in a store draft (one undo step when called inside store.edit). */
export function replaceSong(draft: Song, next: Song) {
  const d = draft as unknown as Record<string, unknown>;
  for (const k of Object.keys(d)) delete d[k];
  Object.assign(d, structuredClone(next));
}
