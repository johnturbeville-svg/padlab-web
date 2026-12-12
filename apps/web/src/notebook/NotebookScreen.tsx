import { useRef, useState } from 'react';
import { ChromeButton, GlossPanel, LcdReadout, useHint } from '@padlab/ui-kit';
import {
  NOTE_NAMES,
  STYLES,
  barBeats,
  changeSongKey,
  chordsOverWords,
  keyName,
  lyricSheetPdf,
  placeChords,
  positionStamp,
  progressionChips,
  tapTempo,
  type SongKey,
} from '@padlab/model';
import { setPianoTrack } from '../actions';
import { store, useSong } from '../state';
import { ensureEngine, getEngine } from '../transport';
import { download, exportToGoogle } from '../vault/session';
import { googleConnected } from '../vault/google';
import { IdeasPanel, RichNotes, SectionLyrics, StatsRow } from './desk';

const TIME_SIGS: [number, number][] = [
  [2, 4],
  [3, 4],
  [4, 4],
  [5, 4],
  [6, 8],
  [7, 8],
  [12, 8],
];

/** A text box whose typing is one undo step (begin on focus, commit on blur). */
function TextField({
  label,
  value,
  onText,
  big,
  testId,
  hint,
}: {
  label: string;
  value: string;
  onText: (v: string) => void;
  big?: boolean;
  testId?: string;
  hint?: string;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        className={`input${big ? ' big' : ''}`}
        value={value}
        data-testid={testId}
        data-hint={hint}
        onFocus={() => store.begin(`Edit ${label.toLowerCase()}`)}
        onBlur={() => store.commit()}
        onChange={(e) => onText(e.target.value)}
      />
    </label>
  );
}

/** NOTES (W12) — from Notes.dc.html: song info, the master song key, chord progressions and free notes. */
export function NotebookScreen({
  blockIndex,
  onGo,
}: {
  blockIndex: number;
  onGo: (screen: 'piano') => void;
}) {
  const { say } = useHint();
  const song = useSong((s) => s);
  const nb = song.notebook;
  const [pendingKey, setPendingKey] = useState<SongKey | null>(null);
  const taps = useRef<number[]>([]);
  const tapTimer = useRef(0);
  // NOTES show formatted; tap to edit (Windows NotesView). An empty song starts in the editor.
  const [editingNotes, setEditingNotes] = useState(() => !store.get().notebook.text.trim());
  const notesRef = useRef<HTMLTextAreaElement>(null);
  const pitched = song.tracks.filter((t) => t.pitched);
  const [chordTrack, setChordTrack] = useState(
    pitched.find((t) => /piano|keys|pad/i.test(t.name))?.id ?? pitched[0]?.id ?? '',
  );
  const block = song.blocks[Math.min(blockIndex, song.blocks.length - 1)]!;
  const pattern = song.meta.template === '1989' ? 'Part' : 'Pattern';

  const setBpm = (bpm: number, label = `Set tempo ${bpm} BPM`) => {
    const v = Math.round(Math.min(300, Math.max(40, bpm)) * 10) / 10;
    store.edit(label, (d) => {
      d.notebook.bpm = v;
      if (d.notebook.bpmSynced) d.transport.bpm = v;
    });
  };
  const tap = () => {
    const now = performance.now();
    taps.current = [...taps.current.filter((t) => now - t < 8000), now].slice(-8);
    const bpm = tapTempo(taps.current);
    if (bpm) {
      // All taps in one burst are one undo step.
      if (taps.current.length === 2) store.begin('Tap tempo');
      setBpm(bpm, 'Tap tempo');
      clearTimeout(tapTimer.current);
      tapTimer.current = window.setTimeout(() => store.commit(), 2100);
      say(`Tap tempo: ${bpm} BPM.`);
    } else say('Keep tapping in time…');
  };

  const pickKey = (k: SongKey) => {
    if (k.root === nb.key.root && k.scale === nb.key.scale) return;
    const hasNotes = song.blocks.some((b) =>
      b.parts.some((p) => p.notes.length && song.tracks.find((t) => t.id === p.trackId)?.pitched),
    );
    if (!hasNotes) {
      store.edit(`Set song key ${keyName(k)}`, (d) => void changeSongKey(d, k, false));
      say(`Song key is ${keyName(k)}. Force to Key and Note mode follow it.`);
      return;
    }
    setPendingKey(k);
  };
  const applyKey = (move: boolean) => {
    const k = pendingKey!;
    let moved = 0;
    store.edit(move ? `Change key to ${keyName(k)} and move notes` : `Set song key ${keyName(k)}`, (d) => {
      moved = changeSongKey(d, k, move);
    });
    setPendingKey(null);
    say(
      move
        ? `Song key is ${keyName(k)}. ${moved} notes moved (drums never move).`
        : `Song key is ${keyName(k)}. Notes were left as they are.`,
    );
  };

  const hear = async (chords: string) => {
    const t = song.tracks.findIndex((x) => x.id === chordTrack);
    if (t < 0) return;
    const e = await ensureEngine();
    const beat = 60000 / song.transport.bpm;
    const len = barBeats(song) * beat;
    progressionChips(chords)
      .filter((c) => c.chord)
      .forEach((c, i) => {
        setTimeout(() => c.chord!.pitches.forEach((p) => e.noteOn(t, p, 0.75)), i * len);
        setTimeout(() => c.chord!.pitches.forEach((p) => getEngine()?.noteOff(t, p)), (i + 1) * len - 40);
      });
  };
  const send = (name: string, chords: string) => {
    const track = song.tracks.find((x) => x.id === chordTrack);
    if (!track) return;
    let placed = 0,
      unknown: string[] = [];
    store.edit(`Send ${name} chords to ${block.name}`, (d) => {
      const r = placeChords(
        d,
        Math.min(blockIndex, d.blocks.length - 1),
        chordTrack,
        chords,
        barBeats(d),
        0,
        90,
      );
      placed = r.placed.length;
      unknown = r.unknown;
    });
    say(
      `${placed} chords written to ${block.name} on ${track.name}, one bar each.` +
        (unknown.length ? ` Not understood: ${unknown.join(', ')}.` : ''),
    );
    setPianoTrack(chordTrack);
    onGo('piano');
  };

  const insertStamp = () => {
    const st = getEngine()?.status();
    const bar = st?.playing ? Math.max(0, st.bar - 1) : 0;
    const el = notesRef.current;
    const text = nb.text;
    const at = el ? el.selectionStart : text.length;
    const before = at > 0 && !/\s/.test(text[at - 1]!) ? ' ' : '';
    const stamp = before + positionStamp(store.get(), bar, block.name) + ' ';
    store.edit('Insert song position', (d) => {
      d.notebook.text = text.slice(0, at) + stamp + text.slice(at);
    });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + stamp.length, at + stamp.length);
    });
  };

  const notesText = () => {
    const s = store.get();
    const head = [
      s.meta.title,
      s.meta.artist ? `by ${s.meta.artist}` : '',
      `${s.notebook.bpm} BPM · ${keyName(s.notebook.key)} · ${s.notebook.timeSig.join('/')} · Mix style ${s.notebook.mixStyle}`,
    ].filter(Boolean);
    // each section with its chords over the words (Windows TXT), or its chord line when it has no lyrics yet
    const prog = s.notebook.progressions.map(
      (p) => `[${p.name}]\n${p.lyrics?.trim() ? chordsOverWords(p.lyrics) : p.chords}`,
    );
    return [head.join('\n'), prog.join('\n\n'), s.notebook.text].filter(Boolean).join('\n\n');
  };
  const fileBase = `${song.meta.title || 'Untitled Song'} notes`.replace(/[<>:"/\\|?*]/g, ' ');

  return (
    <div className="notebook">
      <div className="nb-cols">
        <div className="col">
          <GlossPanel title="SONG INFO">
            <TextField
              label="TITLE"
              value={song.meta.title}
              testId="nb-title"
              onText={(v) => store.edit('Edit title', (d) => void (d.meta.title = v))}
            />
            <TextField
              label="ARTIST"
              value={song.meta.artist}
              onText={(v) => store.edit('Edit artist', (d) => void (d.meta.artist = v))}
            />
            <div className="nb-row">
              <LcdReadout label="BPM" value={nb.bpm} testId="nb-bpm" />
              <ChromeButton onClick={() => setBpm(nb.bpm - 1)} aria-label="Tempo down">
                −
              </ChromeButton>
              <ChromeButton onClick={() => setBpm(nb.bpm + 1)} aria-label="Tempo up">
                +
              </ChromeButton>
              <ChromeButton
                className="tap"
                onClick={tap}
                data-hint="Tap in time, four or more times, to set the tempo."
              >
                TAP
              </ChromeButton>
              <ChromeButton
                on={nb.bpmSynced}
                onClick={() =>
                  store.edit(nb.bpmSynced ? 'Free the NOTES tempo' : 'Sync tempo to the song', (d) => {
                    d.notebook.bpmSynced = !d.notebook.bpmSynced;
                    if (d.notebook.bpmSynced) d.transport.bpm = d.notebook.bpm;
                  })
                }
                data-hint="SYNCED: this tempo is the song's tempo. FREE: just a note, the song keeps its own tempo."
              >
                {nb.bpmSynced ? 'SYNCED' : 'FREE'}
              </ChromeButton>
            </div>
            <div className="field">
              <span>
                SONG KEY ·{' '}
                <b style={{ color: '#fff' }} data-testid="nb-key">
                  {keyName(nb.key)}
                </b>
              </span>
              <div
                className="nb-keys"
                data-hint="The song key for the whole app: Force to Key, Note mode and scale highlights."
              >
                {NOTE_NAMES.map((n, i) => (
                  <ChromeButton
                    key={n}
                    on={nb.key.root === i}
                    onClick={() => pickKey({ root: i, scale: nb.key.scale })}
                    aria-label={`Key ${n}`}
                  >
                    {n}
                  </ChromeButton>
                ))}
              </div>
              <div className="row">
                {(['major', 'minor'] as const).map((sc) => (
                  <ChromeButton
                    key={sc}
                    on={nb.key.scale === sc}
                    onClick={() => pickKey({ root: nb.key.root, scale: sc })}
                  >
                    {sc.toUpperCase()}
                  </ChromeButton>
                ))}
              </div>
            </div>
            <div className="nb-row">
              <label className="field" style={{ marginBottom: 0 }}>
                <span>TIME SIGNATURE</span>
                <select
                  className="input"
                  value={nb.timeSig.join('/')}
                  onChange={(e) => {
                    const ts = e.target.value.split('/').map(Number) as [number, number];
                    store.edit(`Set time signature ${e.target.value}`, (d) => {
                      d.notebook.timeSig = ts;
                      d.transport.timeSig = [...ts];
                    });
                  }}
                  aria-label="Time signature"
                >
                  {TIME_SIGS.map((t) => (
                    <option key={t.join('/')}>{t.join('/')}</option>
                  ))}
                </select>
              </label>
              <label className="field" style={{ marginBottom: 0 }}>
                <span>MIX STYLE</span>
                <select
                  className="input"
                  value={nb.mixStyle}
                  onChange={(e) =>
                    store.edit(`Set mix style ${e.target.value}`, (d) => {
                      d.notebook.mixStyle = e.target.value;
                      d.finish.style = e.target.value;
                    })
                  }
                  aria-label="Mix style"
                  data-hint="The AutoMix style FINISH starts with."
                >
                  {STYLES.map((s) => (
                    <option key={s.name}>{s.name}</option>
                  ))}
                </select>
              </label>
            </div>
            <StatsRow song={song} />
          </GlossPanel>
        </div>

        <div className="col">
          <IdeasPanel song={song} say={say} />
          <GlossPanel title="SECTIONS · CHORDS & LYRICS">
            <label className="row" style={{ marginBottom: 10 }}>
              <span className="vault-lab">CHORDS PLAY ON</span>
              <select
                className="input-inline"
                value={chordTrack}
                onChange={(e) => setChordTrack(e.target.value)}
                aria-label="Track for chords"
              >
                {pitched.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            {nb.progressions.map((p, i) => (
              <div key={i} className="prog" data-section={i}>
                <div className="row">
                  <input
                    className="input prog-name"
                    value={p.name}
                    aria-label={`Section ${i + 1} name`}
                    onFocus={() => store.begin('Rename section')}
                    onBlur={() => store.commit()}
                    onChange={(e) =>
                      store.edit(
                        'Rename section',
                        (d) => void (d.notebook.progressions[i]!.name = e.target.value),
                      )
                    }
                  />
                  <input
                    className="input prog-chords"
                    value={p.chords}
                    placeholder="Am F C G"
                    aria-label={`${p.name} chords`}
                    onFocus={() => store.begin(`Edit ${p.name} chords`)}
                    onBlur={() => store.commit()}
                    onChange={(e) =>
                      store.edit(
                        `Edit ${p.name} chords`,
                        (d) => void (d.notebook.progressions[i]!.chords = e.target.value),
                      )
                    }
                    data-hint="Type chords: Am F C G, Dm7-G7-Cmaj7, F/A…"
                  />
                </div>
                <div className="chips nb-chips">
                  {progressionChips(p.chords).map((c, j) => (
                    <span
                      key={j}
                      className={`nb-chip${c.chord ? '' : ' bad'}`}
                      title={c.chord ? undefined : 'Not a chord PADLAB knows'}
                    >
                      {c.chord?.name ?? c.text}
                    </span>
                  ))}
                </div>
                <SectionLyrics i={i} name={p.name} lyrics={p.lyrics ?? ''} />
                <div className="row">
                  <ChromeButton
                    onClick={() => void hear(p.chords)}
                    data-hint="Play the progression, one bar per chord."
                  >
                    ▶ HEAR IT
                  </ChromeButton>
                  <ChromeButton
                    onClick={() => send(p.name, p.chords)}
                    data-hint={`Write these chords as notes into ${block.name} on the chosen track, then open PIANO GRID.`}
                  >
                    SEND TO PIANO GRID
                  </ChromeButton>
                  <ChromeButton
                    onClick={() =>
                      store.edit(`Remove ${p.name}`, (d) => void d.notebook.progressions.splice(i, 1))
                    }
                    aria-label={`Remove ${p.name}`}
                  >
                    REMOVE
                  </ChromeButton>
                </div>
              </div>
            ))}
            <ChromeButton
              onClick={() =>
                store.edit('Add section', (d) => {
                  const names = ['Verse', 'Chorus', 'Bridge', 'Intro', 'Outro', 'Pre-Chorus'];
                  const used = new Set(d.notebook.progressions.map((p) => p.name));
                  d.notebook.progressions.push({
                    name: names.find((n) => !used.has(n)) ?? `Section ${used.size + 1}`,
                    chords: '',
                  });
                })
              }
            >
              + ADD SECTION
            </ChromeButton>
            <p className="hint">
              SEND TO PIANO GRID writes into the current {pattern}, “{block.name}”.
            </p>
          </GlossPanel>
        </div>
      </div>

      <GlossPanel title="NOTES">
        {!editingNotes && nb.text.trim() ? (
          <RichNotes
            text={nb.text}
            onEdit={() => {
              setEditingNotes(true);
              requestAnimationFrame(() => notesRef.current?.focus());
            }}
          />
        ) : (
          <textarea
            ref={notesRef}
            className="nb-notes"
            value={nb.text}
            placeholder="Lyrics, ideas, what to fix next…"
            aria-label="Notes"
            onFocus={() => store.begin('Edit notes')}
            onBlur={() => store.commit()}
            onChange={(e) => store.edit('Edit notes', (d) => void (d.notebook.text = e.target.value))}
          />
        )}
        <div className="row" style={{ marginTop: 8 }}>
          <ChromeButton
            onClick={insertStamp}
            data-hint="Insert where the song is now, e.g. [Bar 9 · Pattern 2 · Chorus]."
          >
            INSERT POSITION
          </ChromeButton>
          <ChromeButton
            onClick={() => download(`${fileBase}.txt`, new TextEncoder().encode(notesText()), 'text/plain')}
          >
            EXPORT TXT
          </ChromeButton>
          {editingNotes && nb.text.trim() && (
            <ChromeButton onClick={() => setEditingNotes(false)} data-hint="Show the notes formatted.">
              DONE
            </ChromeButton>
          )}
          <ChromeButton
            onClick={() =>
              download(
                `${(song.meta.title || 'Untitled Song').replace(/[<>:"/\\|?*]/g, ' ')} lyrics.pdf`,
                lyricSheetPdf(store.get()),
                'application/pdf',
              )
            }
            data-hint="LYRICS & CHORDS: every section with its chords over the words, as a PDF to print or share."
          >
            LYRIC SHEET PDF
          </ChromeButton>
          {googleConnected() && (
            <ChromeButton
              onClick={() =>
                void exportToGoogle(
                  'Notes',
                  `${fileBase}.txt`,
                  new TextEncoder().encode(notesText()),
                  'text/plain',
                )
                  .then((f) => say(`Saved “${f.name}” to PADLAB/Notes in Google Drive.`))
                  .catch(() => say('Could not reach Google Drive. Try again when you are online.'))
              }
            >
              SAVE TO DRIVE
            </ChromeButton>
          )}
        </div>
        <p className="hint">Notes are saved inside the song (and as notebook.txt in the .padlab file).</p>
      </GlossPanel>

      {pendingKey && (
        <div className="modal" role="dialog" aria-modal="true" aria-label="Change the song key">
          <GlossPanel title={`CHANGE KEY TO ${keyName(pendingKey).toUpperCase()}`}>
            <p className="hint" style={{ marginTop: 0 }}>
              This song already has notes in {keyName(nb.key)}. What should happen to them?
            </p>
            <div className="row">
              <ChromeButton className="big" onClick={() => applyKey(false)}>
                CHANGE KEY LOCK ONLY
              </ChromeButton>
              <ChromeButton className="go big" onClick={() => applyKey(true)}>
                ALSO MOVE EXISTING NOTES
              </ChromeButton>
              <ChromeButton className="big" onClick={() => setPendingKey(null)}>
                CANCEL
              </ChromeButton>
            </div>
            <p className="hint">Drums never move. Chord names and progressions move with the notes.</p>
          </GlossPanel>
        </div>
      )}
    </div>
  );
}
