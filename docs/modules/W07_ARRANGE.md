# W07 — SONG (formerly ARRANGE)

Native spec: M07. Assemble the song from Patterns, audio and automation (`apps/web/src/arrange/`,
logic in `packages/model/src/arrange.ts`, engine support in snapshot v2).

## Done
- [x] Patterns list (colour, name, parts, length) with + NEW, COPY, RE-VOICE, DELETE; picking a Pattern selects it everywhere (header, BUILD, PIANO GRID)
- [x] RE-VOICE dialog: every part with content; tap the part name to try the next sound, or pick one; CREATE PATTERN = same notes, new sounds
      (`block.voicing`, played on extra engine tracks with the same mix settings)
- [x] Timeline: bar ruler (drag to set the loop range), Sections lane (Intro … Outro), Pattern lanes, audio lanes, automation lanes, playhead from the audio clock
- [x] Tools: DRAW (place the selected Pattern / add a section / add automation points), SELECT (move clips — also to another lane — and sections),
      ERASE, SLICE; DRAG COPIES turns drags into copies; snap to bar; dropping a clip on others replaces what was under it
- [x] Moving a section moves every clip that starts inside it on every lane, plus its automation points; copying duplicates them
- [x] Audio: IMPORT AUDIO or drop files (WAV / MP3 / FLAC / AIFF / OGG / Opus / M4A — whatever the browser decodes); the file is kept inside the song
      (`audio/…`, saved with autosave and .padlab); waveform clips with gain, fade in/out, reverse, trim start, fit to tempo
- [x] Automation: Volume, Pan, Low cut, High cut of any track; tap to add points, drag to move, ERASE to remove; the engine follows them in song playback
- [x] Song mini-map (tap to jump), SONG length readout, LOOP on/off, PLAY SONG
- [x] Engine: snapshot v2 adds audio clips (sample-accurate start, resume mid-clip after play or loop wrap, fades, reverse, varispeed) and automation lanes (+ native tests)

## Acceptance
- [x] Build a 24-bar song from 5 Patterns plus an audio clip and automation; it plays (Playwright) — [ ] listen that it plays exactly as arranged
- [x] Re-voice creates a Pattern with identical notes and different instruments (unit test + Playwright)
- [x] Moving a section moves every clip inside it (unit test + Playwright)

## Limits
- Clips snap to whole bars (audio clips too). Fit to tempo is varispeed: speed and pitch change together (no time-stretch yet).
- Automation covers volume, pan and the two Quick EQ cuts; sends and effects join in W08.
