# W06 — PIANO GRID

Native spec: M06. Melodic and chord editing (`apps/web/src/piano/`, logic in `packages/model/src/pianoGrid.ts`).

## Done
- [x] Keyboard with note names (tap to hear), black-key row shading, bar ruler and chord lane, ghost notes from other pitched tracks
- [x] Tools: DRAW (P) — tap to add, drag the right edge to lengthen, drag to move; SELECT (E) — tap, Shift+tap, rubber band;
      ERASE (D) — tap or drag; SLICE (C) — cut a note at the grid line
- [x] Velocity lane: drag a bar; dragging a selected note's bar moves all selected
- [x] Snap: Off, Bar, Beat (follows time signature), 1/4, 1/8, 1/16, 1/4 T, 1/8 T, 1/16 T — triplet lines teal
- [x] QUANTIZE (Ctrl+Q) with 50 / 75 / 100 % strength, selected notes or all
- [x] Type chords (`- space , |`), live chips (unknown in orange), each ½ / 1 / 2 bars, start bar, PLACE (Enter) → notes + chord lane;
      the Pattern grows to 2 or 4 bars when needed. Touch chord builder: ROOT C–B, TYPE, ADD, ⌫
- [x] Transpose: OCT −, −1, +1, OCT +, RESET (this session's total); KEYS ONLY or ALL PITCHED (drums never move; chord names follow)
- [x] Force to Key: root C–B or the NOTEBOOK song key; Chromatic / Major / Minor / Pentatonic Major / Minor / Chord Tones
      (+ 2nd / 6th / 7th); out-of-key rows hatched, chord-tone lanes green; drawn/moved notes snap (ties go down); forced notes dashed
- [x] Swing and Human Feel toggles; playhead from the audio clock; every edit undoable with a label
- [x] Keys: P/E/D/C, Delete, Ctrl+A, Ctrl+Q, Shift+↑↓ (semitone), Ctrl+↑↓ (octave), ←/→ (one grid step)
- [x] Touch Mode action bar: COPY, PASTE, DUPLICATE, DELETE, QUANTIZE, SELECT ALL
- [x] Shorter screens: the lower toolbars share one row (SHOW NOTES / KEY / CHORDS) so the grid and velocity lane stay on screen

## Acceptance
- [x] F-Dm-Am7-Asus4- + PLACE → F A C / D F A / A C E G / A D E (unit test + Playwright)
- [x] Every snap value, including triplets, quantizes to its grid (unit tests)
- [x] Force to Key in A minor moves C# to C and never affects drum tracks (unit test)

## Not yet
- MIDI keyboard input (with Force to Key) arrives with W14 (set aside).
