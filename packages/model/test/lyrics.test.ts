import { describe, expect, it } from 'vitest';
import { strFromU8 } from 'fflate';
import {
  changeSongKey,
  chordsOverWords,
  helveticaWidth,
  lyricSheetPdf,
  lyricSheetText,
  moveIdea,
  newSong,
  parseLyricLine,
  projectStats,
  richBlocks,
  SongStore,
} from '../src';

describe('NOTES songwriting desk', () => {
  it('chords sit over the character after their mark', () => {
    expect(parseLyricLine('[Am]When the [F]night falls')).toEqual({
      text: 'When the night falls',
      chords: [
        { at: 0, name: 'Am' },
        { at: 9, name: 'F' },
      ],
    });
    expect(chordsOverWords('[Am]When the [F]night falls\n\nno chords here')).toBe(
      'Am       F\nWhen the night falls\n\nno chords here',
    );
    // two chords on one word are pushed apart so they never touch
    expect(chordsOverWords('[Cmaj7][G]Oh')).toBe('Cmaj7 G\nOh');
  });
  it('an idea dropped on a section card joins its lyrics, one undo step', () => {
    const s = newSong();
    s.notebook.progressions = [{ name: 'Verse', chords: 'Am F', lyrics: '[Am]First line' }];
    s.notebook.ideas = ['a hook about rain', 'title: Neon'];
    const store = new SongStore(s);
    store.edit('Move idea to Verse', (d) => moveIdea(d, 0, 0));
    expect(store.get().notebook.progressions[0]!.lyrics).toBe('[Am]First line\na hook about rain');
    expect(store.get().notebook.ideas).toEqual(['title: Neon']);
    store.undo();
    expect(store.get().notebook.ideas).toHaveLength(2);
  });
  it('a key change moves the chords over the words too', () => {
    const s = newSong();
    s.notebook.progressions = [{ name: 'Verse', chords: 'Am F', lyrics: '[Am]When the [F]night' }];
    changeSongKey(s, { root: 0, scale: 'minor' }, true);
    expect(s.notebook.progressions[0]!.lyrics).toBe('[Cm]When the [G#]night');
  });
  it('statistics: length, bars, Patterns, tracks, notes and lyric words', () => {
    const s = newSong();
    s.transport.bpm = 120;
    s.arrange.clips.push({ laneId: 'L1', blockId: 'b1', startBar: 0, lengthBars: 8, offsetSteps: 0 });
    s.notebook.progressions = [{ name: 'Verse', chords: '', lyrics: '[Am]One two\nthree' }];
    expect(projectStats(s)).toMatchObject({ seconds: 16, bars: 8, patterns: 1, tracks: 16, words: 3 });
  });
  it('rich NOTES: headings, list items, bold and italic', () => {
    expect(richBlocks('# Plan\n- fix the **bridge** *soon*\nplain')).toEqual([
      { kind: 'h', spans: [{ text: 'Plan' }] },
      {
        kind: 'li',
        spans: [
          { text: 'fix the ' },
          { text: 'bridge', bold: true },
          { text: ' ' },
          { text: 'soon', italic: true },
        ],
      },
      { kind: 'p', spans: [{ text: 'plain' }] },
    ]);
  });
  it('LYRICS & CHORDS: a text sheet and a valid PDF', () => {
    const s = newSong();
    s.meta.title = 'Night (Drive)';
    s.notebook.progressions = [
      { name: 'Verse', chords: 'Am F', lyrics: '[Am]When the [F]night falls' },
      { name: 'Chorus', chords: 'C G', lyrics: '' },
    ];
    const t = lyricSheetText(s);
    expect(t).toContain('[Verse]\nAm       F\nWhen the night falls');
    expect(t).toContain('[Chorus]\nC G');
    const pdf = strFromU8(lyricSheetPdf(s), true);
    expect(pdf.startsWith('%PDF-1.4')).toBe(true);
    expect(pdf).toContain('(Night \\(Drive\\)) Tj'); // parentheses escaped
    expect(pdf).toContain('(When the night falls) Tj');
    // F sits at the width of "When the " in 12 pt Helvetica after the left margin
    expect(pdf).toContain(`${(54 + helveticaWidth('When the ', 12)).toFixed(1)}`);
    const xref = Number(/startxref\n(\d+)/.exec(pdf)![1]);
    expect(pdf.slice(xref, xref + 4)).toBe('xref');
  });
});
