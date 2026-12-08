# W12 — NOTEBOOK + song key

Native spec: M12. Mockup: Notes.dc.html. Code: `apps/web/src/notebook/NotebookScreen.tsx`, `packages/model/src/notebook.ts`.

## Done
- [x] Title, Artist (typing is one undo step per field visit)
- [x] BPM with − / +, TAP tempo (last 8 taps; a 2-second gap starts over; one undo step per burst), SYNCED (is the song tempo) or FREE
- [x] Song key: 12 roots + MAJOR / MINOR. It is the app-wide key: Force to Key (Use song key), Note mode, scale highlights,
      the header KEY readout
- [x] Changing the key when the song has notes asks: CHANGE KEY LOCK ONLY or ALSO MOVE EXISTING NOTES. Moving takes the nearest
      way round, keeps each note's scale degree when major/minor changes, never moves drums, and renames chord marks and
      progressions to match. Relative keys (A minor ↔ C major) share their notes, so nothing moves
- [x] Time signature (2/4 … 12/8, sets the song's), Mix Style (sets the FINISH AutoMix style)
- [x] Chord progressions per section: chords typed as text become chips (unknown ones in red); ▶ HEAR IT plays one bar per chord;
      SEND TO PIANO GRID writes them as notes and chord marks into the current Pattern, then opens PIANO GRID; + ADD SECTION; REMOVE
- [x] Freestyle notes (large text), INSERT POSITION stamps “[Bar 9 · Pattern 2 · Chorus]”, EXPORT TXT, PRINT / PDF, SAVE TO DRIVE
- [x] Saved inside the song (notebook.txt mirrors the notes in the .padlab file)

## Acceptance
- [x] Changing the key here updates PIANO GRID's Force to Key immediately, and one undo puts key and notes back (Playwright)
- [x] SEND TO PIANO GRID writes the progression as notes: “Am F C G” → 12 notes, chord marks Am F C G (Playwright)

## Later
- PUT ON PADS (chord pads) arrives with pad Note mode on the web
