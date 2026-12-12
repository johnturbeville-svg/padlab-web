/**
 * WHAT CHORD NEXT? (Windows Guidance 1): chords that naturally follow the last one in the song key, strongest first.
 * Built on functional harmony: tonic, predominant and dominant moves, deceptive and plagal turns; in minor the
 * dominant is the harmonic-minor V7, which pulls home to i.
 */
import { NOTE_NAMES, parseChord } from './chords';
import type { SongKey } from './notebook';

type Degree = { semis: number; type: string; dom?: string };
const MAJOR: Degree[] = [
  { semis: 0, type: '' }, // I
  { semis: 2, type: 'm' }, // ii
  { semis: 4, type: 'm' }, // iii
  { semis: 5, type: '' }, // IV
  { semis: 7, type: '', dom: '7' }, // V
  { semis: 9, type: 'm' }, // vi
  { semis: 11, type: 'dim' }, // vii°
];
const MINOR: Degree[] = [
  { semis: 0, type: 'm' }, // i
  { semis: 2, type: 'dim' }, // ii°
  { semis: 3, type: '' }, // III
  { semis: 5, type: 'm' }, // iv
  { semis: 7, type: 'm', dom: '7' }, // v (as V7 when it leads home)
  { semis: 8, type: '' }, // VI
  { semis: 10, type: '' }, // VII
];
/** Next degrees (index into the scale; 'V7' = the dominant seventh), strongest first. */
const NEXT_MAJOR: (number | 'V7')[][] = [
  [3, 4, 5, 1], // I → IV, V, vi, ii
  ['V7', 5, 3], // ii → V7, vi, IV
  [5, 3, 1], // iii → vi, IV, ii
  [4, 0, 1, 5], // IV → V, I, ii, vi
  [0, 5, 3], // V → I, vi (deceptive), IV
  [3, 1, 4], // vi → IV, ii, V
  [0, 2, 5], // vii° → I, iii, vi
];
const NEXT_MINOR: (number | 'V7')[][] = [
  [5, 3, 6, 'V7'], // i → VI, iv, VII, V7
  ['V7', 6, 0], // ii° → V7, VII, i
  [5, 3, 6], // III → VI, iv, VII
  ['V7', 0, 6], // iv → V7, i (plagal), VII
  [0, 5, 3], // v / V → i, VI (deceptive), iv
  [6, 3, 2], // VI → VII, iv, III
  [2, 0, 5], // VII → III, i, VI
];

function name(keyRoot: number, d: Degree, dominant: boolean): string {
  const root = NOTE_NAMES[(keyRoot + d.semis) % 12]!;
  return dominant ? `${root}${d.dom ?? '7'}` : `${root}${d.type}`;
}

/** Up to `count` chord names that could come next after `last` (none = how to start). */
export function nextChords(key: SongKey, last?: string, count = 3): string[] {
  const minor = key.scale !== 'major';
  const scale = minor ? MINOR : MAJOR;
  const table = minor ? NEXT_MINOR : NEXT_MAJOR;
  const toName = (x: number | 'V7') =>
    x === 'V7' ? name(key.root, scale[4]!, true) : name(key.root, scale[x]!, false);
  if (!last) return (minor ? [0, 3, 5] : [0, 5, 3]).map(toName).slice(0, count);
  const c = parseChord(last);
  if (!c) return [toName(0), toName(3), toName('V7')].slice(0, count);
  const semis = (c.root - key.root + 12) % 12;
  const deg = scale.findIndex((d) => d.semis === semis);
  if (deg < 0) return [toName(0), toName(3), toName('V7')].slice(0, count);
  const picks = table[deg]!.map(toName).filter((n) => n !== c.name);
  return [...new Set(picks)].slice(0, count);
}
