# PADLAB.Web ↔ PADLAB for Windows — parity plan (John, 2026-12-11)

Reference: the Windows app in `D:\Dev\PadLab` (JUCE). John chose the Nov 21 copy in
`.claude\worktrees\build-resolutions-472ed8` plus the Dec 4 notes in its CLAUDE.md as the reference.
Everything except VST3 plugin hosting comes to the web. Names, tab order, button placement and behaviour
match Windows.

## Answers (one question at a time, 2026-12-11)
1. **Names:** match Windows exactly — BEAT GRID, SONG, PIANO GRID, MIXER, FINISH, SOUNDS, EXPORT, NOTES, CLOUD,
   plus LIVE PADS (F2, after MIXER). F-keys: F6 BEAT GRID, F5 SONG, F7 PIANO GRID, F9 MIXER, F10 FINISH,
   F8 SOUNDS, F12 EXPORT, F11 NOTES, F4 CLOUD. Song-file field names stay as they are. ✅ done 2026-12-11
2. **BEAT GRID:** all four groups — PAD ZOOM (Overview / Standard / Big / Perform), RES incl. triplets, Pattern
   1–16 bars ±, COPY / + NEW / name, Shift-drag paints a run; track strip volume knob, E button, track menu
   (change sound, freeze, bounce in place, remove); ARP, Euclid / FILL / VARIATION / MUTATE, SET ALL VELOCITIES,
   PAD COLORS; tonal tracks show notes in the grid; HIDE PANELS.
3. **PIANO GRID:** all four groups — copy / cut / paste at the ruler cursor, QUANTIZE strength, Ctrl+tap adds to
   a selection, new notes keep the last length; TRANSPOSE (track / all, Oct ±), full FORCE TO KEY list incl.
   Pentatonic and Chord Tones; CHORD MODE, chord builder, ARP on held chords, What chord next?; ghost notes,
   row-size zoom, track M / S / volume, Add track. (Already done 2026-12-11: stretch from either end, move a
   whole selection, tap a note again to delete it.)
4. **SONG:** 8 named Pattern rows (ROW n), 256 bars, clips drawn with their notes, drag / stretch / copy clips,
   loop range; markers, automation lanes, Re-voice; audio rows (drop WAV/MP3), record takes with comping.
   (Not wanted: FITS HERE / arrangement tips.)
5. **MIXER:** analog strip EQ (Low Cut, High Cut, Mid Gain + Sweep, foldable), green/red E, per-insert MIX; up to
   8 user buses + routing, named mix snapshots; master meter styles + MONO BASS; AutoMix WHY?.
6. **Live play:** LIVE PADS screen (kit layout with hat choke, note pads in key, the key's 8 chords, live arp,
   record), Note Repeat, PC keyboard + USB MIDI keyboard (Web MIDI), record modes REPLACE / OVERDUB / FILL GAPS,
   quantize on record, count-in. (Akai Fire stays set aside.)
7. **Files:** open / import .flp .wrk .als .rpp .dawproject, IMPORT MIDI into the open song, drag & drop;
   exports FLAC, AIFF, stems, MIDI, FL Studio, REAPER, Ableton, DAWproject; PROJECTS page with pinned songs and
   where-you-left-off, My Templates; Time Machine milestones + undo history in the file.
8. **Sounds:** Windows starter song (16 tracks, family colours, 2-bar Pattern), centred sound picker
   (audition → APPLY, ♥ HEARTED, names follow the sound), EDIT SOUND panel + track icons, John's own Kit Samples
   folder (picked once, kept in the browser).
9. **The rest:** NOTES songwriting desk (ideas, section cards, chords over lyrics, rich text, stats, PDF lyric
   sheet), FINISH pro (multiband, soft clip, MONO CHECK, SMALL SPEAKER, MIX ONLY, CD/Club + Podcast targets),
   startup like Windows (splash loads sounds, then BEAT GRID with WHAT DO YOU WANT TO DO?).
   (Not wanted now: MUTATE-style guidance extras beyond What chord next?, MELODY STARTER, Smart Play bands.)

## Build order (batches, each tested and published)
1. Names + layout ✅, BEAT GRID, PIANO GRID
2. SONG
3. MIXER
4. LIVE PADS + keyboard / MIDI + recording
5. Sounds + starter song
6. Files / projects
7. NOTES desk, FINISH pro, startup
