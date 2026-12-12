/**
 * NOTES songwriting desk (Windows 2026-12-03): ideas, section cards with lyrics and chords over the words, project
 * statistics, rich NOTES text and the LYRICS & CHORDS sheet (TXT and PDF).
 * Lyrics keep chords inline, ChordPro style: "[Am]When the [F]night falls" — a chord sits over the word after it.
 */
import type { Song } from './types';
import { barBeats, songLength } from './arrange';
import { NOTE_NAMES } from './chords';

// ---------------------------------------------------------------- chords over words

export interface LyricLine {
  /** The words, without chord marks. */
  text: string;
  /** Each chord and the character of `text` it sits over (Windows lyricsheet::chordCharIndex). */
  chords: { at: number; name: string }[];
}

export function parseLyricLine(line: string): LyricLine {
  const chords: LyricLine['chords'] = [];
  let text = '';
  let last = 0;
  for (const m of line.matchAll(/\[([^\]\n]{1,12})\]/g)) {
    text += line.slice(last, m.index);
    chords.push({ at: text.length, name: m[1]!.trim() });
    last = m.index! + m[0].length;
  }
  text += line.slice(last);
  return { text, chords };
}
export const parseLyrics = (lyrics: string) => lyrics.split(/\r?\n/).map(parseLyricLine);

/** Monospaced "chords over words" (TXT export): a chord line above each lyric line that has chords. */
export function chordsOverWords(lyrics: string): string {
  const out: string[] = [];
  for (const l of parseLyrics(lyrics)) {
    if (l.chords.length) {
      let row = '';
      for (const c of l.chords) {
        const at = Math.max(c.at, row.length ? row.length + 1 : 0);
        row = row.padEnd(at) + c.name;
      }
      out.push(row);
    }
    if (l.text.trim() || !l.chords.length) out.push(l.text);
  }
  return out.join('\n');
}

/** The chord names in a section's lyrics, in order (for a section that has lyrics but no chord line yet). */
export const chordsInLyrics = (lyrics: string) =>
  parseLyrics(lyrics).flatMap((l) => l.chords.map((c) => c.name));

/** Every chord mark in lyrics, passed through `map` (key changes move them with the notes). */
export const mapLyricChords = (lyrics: string, map: (name: string) => string) =>
  lyrics.replace(/\[([^\]\n]{1,12})\]/g, (_, n: string) => `[${map(n)}]`);

// ---------------------------------------------------------------- ideas

/** Drag an idea onto a section card (Windows dropIdeaOnCard): its words join the card's lyrics. One undo step. */
export function moveIdea(song: Song, idea: number, section: number) {
  const ideas = song.notebook.ideas ?? [];
  const text = ideas[idea];
  const p = song.notebook.progressions[section];
  if (text === undefined || !p) return;
  p.lyrics = p.lyrics?.trim() ? `${p.lyrics.replace(/\s+$/, '')}\n${text}` : text;
  ideas.splice(idea, 1);
}

// ---------------------------------------------------------------- statistics

export interface ProjectStats {
  seconds: number;
  bars: number;
  patterns: number;
  tracks: number;
  notes: number;
  words: number;
}
export function projectStats(song: Song): ProjectStats {
  const bars = songLength(song);
  let notes = 0;
  for (const b of song.blocks) for (const p of b.parts) notes += p.notes.length + p.steps.length;
  const words = song.notebook.progressions
    .map((p) =>
      parseLyrics(p.lyrics ?? '')
        .map((l) => l.text)
        .join(' '),
    )
    .join(' ')
    .split(/\s+/)
    .filter((w) => /\w/.test(w)).length;
  return {
    seconds: Math.round((bars * barBeats(song) * 60) / song.transport.bpm),
    bars,
    patterns: song.blocks.length,
    tracks: song.tracks.length,
    notes,
    words,
  };
}
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

// ---------------------------------------------------------------- rich NOTES text

export interface RichSpan {
  text: string;
  bold?: boolean;
  italic?: boolean;
}
export interface RichBlock {
  kind: 'h' | 'li' | 'p';
  spans: RichSpan[];
}
/** **bold**, *italic*, "# " heading, "• " / "- " list (Windows RichNotes). */
export function richBlocks(text: string): RichBlock[] {
  return text.split(/\r?\n/).map((line) => {
    const kind: RichBlock['kind'] = /^#\s/.test(line) ? 'h' : /^[•-]\s/.test(line) ? 'li' : 'p';
    const body = kind === 'p' ? line : line.slice(2);
    const spans: RichSpan[] = [];
    let last = 0;
    for (const m of body.matchAll(/\*\*([^*]+)\*\*|\*([^*]+)\*/g)) {
      if (m.index! > last) spans.push({ text: body.slice(last, m.index) });
      spans.push(m[1] !== undefined ? { text: m[1], bold: true } : { text: m[2]!, italic: true });
      last = m.index! + m[0].length;
    }
    if (last < body.length) spans.push({ text: body.slice(last) });
    return { kind, spans };
  });
}

// ---------------------------------------------------------------- LYRICS & CHORDS sheet

/** Plain text sheet: title, artist, key and tempo, then each section with chords over the words. */
export function lyricSheetText(song: Song): string {
  const k = song.notebook.key;
  const head = [
    song.meta.title,
    song.meta.artist,
    `${NOTE_NAMES[k.root]} ${k.scale} · ${song.transport.bpm} BPM`,
  ].filter(Boolean);
  const body = song.notebook.progressions
    .filter((p) => p.lyrics?.trim() || p.chords.trim())
    .map((p) => {
      const lyr = p.lyrics?.trim() ? chordsOverWords(p.lyrics) : p.chords;
      return `[${p.name}]\n${lyr}`;
    });
  return [...head, '', ...body.flatMap((b) => [b, ''])].join('\n').trimEnd() + '\n';
}

/** Helvetica advance widths (per 1000 em) for ASCII 32–126 (Adobe's standard metrics). */
const HELV = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556,
  556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278,
  500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469,
  556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500,
  278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
/** Width of text in Helvetica at `size` points (bold ≈ 6 % wider). */
export function helveticaWidth(text: string, size: number, bold = false): number {
  let w = 0;
  for (const ch of text) {
    const c = ch.charCodeAt(0);
    w += c >= 32 && c <= 126 ? HELV[c - 32]! : 556;
  }
  return ((w * size) / 1000) * (bold ? 1.06 : 1);
}

/** WinAnsi bytes for a PDF string: curly quotes, dashes and Latin-1 letters kept, anything else "?". */
const WINANSI: Record<string, number> = {
  '‘': 0x91,
  '’': 0x92,
  '“': 0x93,
  '”': 0x94,
  '•': 0x95,
  '–': 0x96,
  '—': 0x97,
  '…': 0x85,
};
function pdfString(s: string): string {
  let out = '(';
  for (const ch of s) {
    const c = WINANSI[ch] ?? (ch.charCodeAt(0) < 256 ? ch.charCodeAt(0) : 63);
    out +=
      c === 0x28 || c === 0x29 || c === 0x5c
        ? `\\${String.fromCharCode(c)}`
        : c < 32 || c > 126
          ? `\\${c.toString(8).padStart(3, '0')}`
          : String.fromCharCode(c);
  }
  return out + ')';
}

/**
 * The LYRICS & CHORDS sheet as a PDF (US Letter, Helvetica): chords in bold blue, each placed at the width of the
 * words before it (Windows), pushed right when two would touch; new pages as needed.
 */
export function lyricSheetPdf(song: Song): Uint8Array {
  const W = 612,
    H = 792,
    M = 54;
  const pages: string[][] = [[]];
  let y = H - M;
  const put = (s: string) => pages[pages.length - 1]!.push(s);
  const need = (h: number) => {
    if (y - h < M) {
      pages.push([]);
      y = H - M;
    }
  };
  const text = (x: number, size: number, bold: boolean, s: string, rgb = '0 0 0') =>
    put(
      `BT ${rgb} rg /${bold ? 'F2' : 'F1'} ${size} Tf ${x.toFixed(1)} ${y.toFixed(1)} Td ${pdfString(s)} Tj ET`,
    );
  // header
  need(30);
  y -= 22;
  text(M, 22, true, song.meta.title || 'Untitled Song');
  if (song.meta.artist) {
    y -= 18;
    text(M, 13, false, song.meta.artist);
  }
  const k = song.notebook.key;
  y -= 18;
  text(
    M,
    12,
    false,
    `${NOTE_NAMES[k.root]} ${k.scale}  ·  ${song.transport.bpm} BPM  ·  LYRICS & CHORDS`,
    '0.35 0.35 0.35',
  );
  y -= 10;
  for (const p of song.notebook.progressions) {
    const lines = p.lyrics?.trim()
      ? parseLyrics(p.lyrics.replace(/\s+$/, ''))
      : p.chords.trim()
        ? [
            parseLyricLine(
              p.chords
                .split(/\s+/)
                .map((c) => `[${c}] `)
                .join(''),
            ),
          ]
        : [];
    if (!lines.length) continue;
    need(40);
    y -= 26;
    text(M, 14, true, p.name.toUpperCase(), '0.1 0.1 0.1');
    for (const l of lines) {
      if (l.chords.length) {
        need(30);
        y -= 15;
        let edge = -Infinity;
        for (const c of l.chords) {
          const x = Math.max(M + helveticaWidth(l.text.slice(0, c.at), 12), edge + 4);
          text(x, 11, true, c.name, '0.1 0.35 0.75');
          edge = x + helveticaWidth(c.name, 11, true);
        }
      }
      need(16);
      y -= 15;
      if (l.text.trim()) text(M, 12, false, l.text);
    }
  }
  // objects: 1 catalog, 2 pages, 3 Helvetica, 4 Helvetica-Bold, then a page + its content per page
  const objs: string[] = [];
  const kids = pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ');
  objs.push('<< /Type /Catalog /Pages 2 0 R >>');
  objs.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  pages.forEach((ops, i) => {
    const stream = ops.join('\n');
    objs.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`,
    );
    objs.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  // every character above is 0–255 (pdfString escapes the rest), so one byte each
  return Uint8Array.from(pdf, (c) => c.charCodeAt(0));
}
