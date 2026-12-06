/**
 * Chord typing for the PIANO GRID ("F-Dm-Am7-Asus4-"), ported from prototype 0.1.
 * Native acceptance (M06): F-Dm-Am7-Asus4- → F A C / D F A / A C E G / A D E.
 */
export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

export const CHORD_TYPES: Record<string, number[]> = {
  '': [0, 4, 7],
  maj: [0, 4, 7],
  M: [0, 4, 7],
  m: [0, 3, 7],
  min: [0, 3, 7],
  '7': [0, 4, 7, 10],
  m7: [0, 3, 7, 10],
  maj7: [0, 4, 7, 11],
  M7: [0, 4, 7, 11],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  sus: [0, 5, 7],
  dim: [0, 3, 6],
  aug: [0, 4, 8],
  '+': [0, 4, 8],
  add9: [0, 4, 7, 14],
  '6': [0, 4, 7, 9],
  m6: [0, 3, 7, 9],
  dim7: [0, 3, 6, 9],
  m7b5: [0, 3, 6, 10],
  '9': [0, 4, 7, 10, 14],
  maj9: [0, 4, 7, 11, 14],
  m9: [0, 3, 7, 10, 14],
  '5': [0, 7],
  '7sus4': [0, 5, 7, 10],
};

const LETTER: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export function parsePitchClass(s: string): number | null {
  const m = /^([A-Ga-g])([#b]?)$/.exec(s);
  if (!m) return null;
  let pc = LETTER[m[1]!.toUpperCase()]!;
  if (m[2] === '#') pc++;
  if (m[2] === 'b') pc--;
  return (pc + 12) % 12;
}

export interface ParsedChord {
  name: string;
  root: number;
  type: string;
  pitches: number[];
}

/** Root sits between A3 (57) and G#4 (68) so voicings land mid-keyboard. Slash bass goes an octave lower. */
export function parseChord(token: string): ParsedChord | null {
  const m = /^([A-Ga-g][#b]?)([^/]*)(?:\/([A-Ga-g][#b]?))?$/.exec(token.trim());
  if (!m) return null;
  const root = parsePitchClass(m[1]!);
  const type = m[2] ?? '';
  if (root === null || !(type in CHORD_TYPES)) return null;
  const rootMidi = 57 + ((root - 9 + 12) % 12);
  const pitches = CHORD_TYPES[type]!.map((i) => rootMidi + i);
  if (m[3]) {
    const bass = parsePitchClass(m[3]);
    if (bass === null) return null;
    pitches.unshift(45 + ((bass - 9 + 12) % 12));
  }
  const name = m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1) + type + (m[3] ? '/' + m[3] : '');
  return { name, root, type, pitches };
}

/** Separators: space , | and a dash that ends a chord. */
export function splitChords(text: string): string[] {
  return text
    .split(/[\s,|]+|-(?=\s|$|[A-Za-z])/)
    .map((t) => t.replace(/-+$/, ''))
    .filter(Boolean);
}

export const noteName = (midi: number) =>
  NOTE_NAMES[((midi % 12) + 12) % 12] + String(Math.floor(midi / 12) - 1);
