/**
 * NOTES songwriting desk (Windows 2026-12-03): statistics chips, IDEAS you drag onto section cards, lyrics with
 * chords over the words, and NOTES shown formatted (tap to edit).
 */
import { useRef, useState, type PointerEvent as RPE } from 'react';
import { ChromeButton, GlossPanel } from '@padlab/ui-kit';
import { clock, moveIdea, parseLyrics, projectStats, richBlocks, type Song } from '@padlab/model';
import { store } from '../state';
import { openMenu } from '../menu';

export function StatsRow({ song }: { song: Song }) {
  const s = projectStats(song);
  const chip = (label: string, value: string | number) => (
    <div className="pl-lcd nb-stat" key={label}>
      <span className="pl-lcd-l">{label}</span>
      <span className="pl-lcd-v">{value}</span>
    </div>
  );
  return (
    <div
      className="nb-stats"
      data-hint="This song in numbers: length in SONG, bars, Patterns, tracks, notes and lyric words."
    >
      {chip('LENGTH', clock(s.seconds))}
      {chip('BARS', s.bars)}
      {chip('PATTERNS', s.patterns)}
      {chip('TRACKS', s.tracks)}
      {chip('NOTES', s.notes)}
      {chip('WORDS', s.words)}
    </div>
  );
}

/** Quick ideas; drag one (by its ⠿ grip) onto a section card, or send it with →. */
export function IdeasPanel({ song, say }: { song: Song; say: (m: string) => void }) {
  const ideas = song.notebook.ideas ?? [];
  const sections = song.notebook.progressions;
  const [draft, setDraft] = useState('');
  const [drag, setDrag] = useState<{ i: number; x: number; y: number } | null>(null);
  const over = useRef(-1);
  const add = () => {
    const t = draft.trim();
    if (!t) return;
    store.edit('Add an idea', (d) => {
      (d.notebook.ideas ??= []).push(t);
    });
    setDraft('');
  };
  const send = (i: number, k: number) => {
    store.edit(`Move idea to ${sections[k]!.name}`, (d) => moveIdea(d, i, k));
    say(`The idea went into ${sections[k]!.name}'s lyrics.`);
  };
  const mark = (k: number) => {
    over.current = k;
    document
      .querySelectorAll('[data-section]')
      .forEach((el) => el.classList.toggle('drop-over', Number((el as HTMLElement).dataset.section) === k));
  };
  const move = (e: RPE) => {
    if (!drag) return;
    setDrag({ ...drag, x: e.clientX, y: e.clientY });
    const el = document
      .elementFromPoint(e.clientX, e.clientY)
      ?.closest('[data-section]') as HTMLElement | null;
    mark(el ? Number(el.dataset.section) : -1);
  };
  const up = () => {
    if (drag && over.current >= 0) send(drag.i, over.current);
    mark(-1);
    setDrag(null);
  };
  return (
    <GlossPanel title="IDEAS">
      <div className="row nb-idea-add">
        <input
          className="input"
          value={draft}
          placeholder="A line, a hook, a title…"
          aria-label="New idea"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
        />
        <ChromeButton onClick={add} disabled={!draft.trim()}>
          + IDEA
        </ChromeButton>
      </div>
      {ideas.length ? (
        <ul className="nb-ideas">
          {ideas.map((t, i) => (
            <li key={`${i}-${t}`} className={drag?.i === i ? 'dragging' : ''}>
              <span
                className="nb-grip"
                role="button"
                aria-label={`Drag “${t}” onto a section card`}
                data-hint="Drag this idea onto a section card: its words join that card's lyrics."
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setDrag({ i, x: e.clientX, y: e.clientY });
                }}
                onPointerMove={move}
                onPointerUp={up}
                onPointerCancel={() => {
                  mark(-1);
                  setDrag(null);
                }}
              >
                ⠿
              </span>
              <span className="nb-idea-t">{t}</span>
              <ChromeButton
                disabled={!sections.length}
                onClick={(e) =>
                  openMenu(
                    e.currentTarget,
                    sections.map((s, k) => ({
                      label: `INTO ${s.name.toUpperCase()}`,
                      action: () => send(i, k),
                    })),
                  )
                }
                aria-label={`Send “${t}” to a section`}
              >
                →
              </ChromeButton>
              <ChromeButton
                onClick={() => store.edit('Delete an idea', (d) => void d.notebook.ideas?.splice(i, 1))}
                aria-label={`Delete “${t}”`}
              >
                ✕
              </ChromeButton>
            </li>
          ))}
        </ul>
      ) : (
        <p className="hint">
          Jot ideas here as they come, then drag them onto a section card when they find a home.
        </p>
      )}
      {drag && (
        <div className="nb-ghost" style={{ left: drag.x + 12, top: drag.y + 8 }} aria-hidden="true">
          {ideas[drag.i]}
        </div>
      )}
    </GlossPanel>
  );
}

/** A section card's lyrics: chords shown over the words; EDIT LYRICS writes them with [Chord] marks. */
export function SectionLyrics({ i, name, lyrics }: { i: number; name: string; lyrics: string }) {
  const [editing, setEditing] = useState(false);
  const lines = parseLyrics(lyrics);
  return (
    <div className="nb-lyrics">
      {editing || !lyrics.trim() ? (
        <textarea
          className="nb-lyr-edit"
          value={lyrics}
          rows={Math.max(3, lines.length + 1)}
          placeholder="[Am]When the [F]night falls… (a chord in brackets sits over the word after it)"
          aria-label={`${name} lyrics`}
          autoFocus={editing}
          onFocus={() => store.begin(`Edit ${name} lyrics`)}
          onBlur={() => {
            store.commit();
            setEditing(false);
          }}
          onChange={(e) =>
            store.edit(
              `Edit ${name} lyrics`,
              (d) => void (d.notebook.progressions[i]!.lyrics = e.target.value),
            )
          }
        />
      ) : (
        <button
          className="nb-lyr-view"
          onClick={() => setEditing(true)}
          aria-label={`${name} lyrics with chords. Tap to edit.`}
          data-hint="Tap to edit the lyrics. Put a chord in brackets before a word: [Am]When."
        >
          {lines.map((l, k) =>
            l.chords.length ? (
              <span key={k} className="nb-lyr-line">
                {segments(l).map((s, j) => (
                  <span key={j} className="nb-seg">
                    <b>{s.chord || ' '}</b>
                    <span>{s.text || ' '}</span>
                  </span>
                ))}
              </span>
            ) : (
              <span key={k} className="nb-lyr-line plain">
                {l.text || ' '}
              </span>
            ),
          )}
        </button>
      )}
    </div>
  );
}

/** Splits a line at its chords: each piece is a chord with the words under it (inline blocks keep them aligned). */
function segments(l: ReturnType<typeof parseLyrics>[number]) {
  const out: { chord: string; text: string }[] = [];
  if (l.chords[0]!.at > 0) out.push({ chord: '', text: l.text.slice(0, l.chords[0]!.at) });
  l.chords.forEach((c, k) =>
    out.push({ chord: c.name, text: l.text.slice(c.at, l.chords[k + 1]?.at ?? l.text.length) }),
  );
  return out;
}

/** NOTES shown formatted: # heading, • / - list, **bold**, *italic*. */
export function RichNotes({ text, onEdit }: { text: string; onEdit: () => void }) {
  return (
    <button
      className="nb-rich"
      onClick={onEdit}
      aria-label="Notes, formatted. Tap to edit."
      data-hint="Tap to edit. # heading, - list, **bold**, *italic*."
    >
      {richBlocks(text).map((b, k) => {
        const spans = b.spans.map((s, j) =>
          s.bold ? (
            <b key={j}>{s.text}</b>
          ) : s.italic ? (
            <i key={j}>{s.text}</i>
          ) : (
            <span key={j}>{s.text}</span>
          ),
        );
        return b.kind === 'h' ? (
          <strong key={k} className="nb-rich-h">
            {spans}
          </strong>
        ) : b.kind === 'li' ? (
          <span key={k} className="nb-rich-li">
            • {spans}
          </span>
        ) : (
          <span key={k} className="nb-rich-p">
            {spans.length ? spans : ' '}
          </span>
        );
      })}
    </button>
  );
}
