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
1. Names + layout ✅, BEAT GRID ✅, PIANO GRID ✅ (2026-12-11, see below)
2. SONG ✅ (2026-12-11, see below)
2b. FL Studio additions to the finished screens ✅ (2026-12-11, items 3–8, 10a, see below)
3. MIXER ✅ (2026-12-11, + FL items 1, 10b, see below)
4. LIVE PADS + keyboard / MIDI + recording ✅ (2026-12-11, see below)
5. Sounds + starter song ✅ (2026-12-11, + FL item 2, see below; EDIT SOUND and Kit Samples moved to batch 6)
6. Files / projects ✅ (2026-12-11, see below)
7. NOTES desk, FINISH pro, startup ✅ (2026-12-11, see below)
8. The carried-over items ✅ (2026-12-12, see below): track icon by hand, undo history in the file, EDIT SOUND, Kit Samples,
   FL Studio and Ableton writers; John's 1990s songs run through the importers.

## Batch 1 done (2026-12-11)
**BEAT GRID** (`apps/web/src/build/`, model `packages/model/src/build.ts`): views 1–8 (Alt+1…8: FULL, PADS ONLY,
PADS + STEP, GROOVE, MIX, BIG PADS, OVERVIEW, PERFORM with pad 1 bottom-left); PAGE / PAD ZOOM (½, 1, 2, 4 bars;
Shift/Ctrl+wheel) / LENGTH −+ and menu (8–32 steps, +16/+32/+64, 1–16 bars) / RES (1/4–1/32 + triplets, hits keep
their time or move to the pad before); KEY · FROM NOTES, PATTERN NAME, + NEW, COPY; position bar (green playhead,
amber cursor); step ruler (tap = cursor, drag = select), Ctrl+A/C/X/V, Delete, Esc, cut ghosts, Ctrl+click a
colour bar = row selection; pads a 1/16 square tall and as wide as their time; tap toggles + selects the step,
SHIFT (key or touch latch) + drag draws a run; strips with volume knob, E (green / red), M, S, ⋯ (solo, mute,
change sound, FREEZE / UNFREEZE, BOUNCE IN PLACE, remove); right-click / long-press / double-click = sound
picker; tonal tracks with notes show a note lane (double-tap opens PIANO GRID); tools row ▲▼, + ADD TRACK,
BEAT TOOLS (Euclid + 12 presets, FILL, VARIATION, MUTATE SUBTLE / MEDIUM / WILD with KEEP / BACK), PAD COLORS,
CLEAR ALL MUTES, CLEAR SOLOS, DISABLE ALL FX, HIDE PANELS; panels STEP, GROOVE, QUICK EQ, SET ALL VELOCITIES,
ARP & FX. ARP plays in the engine (`arpRender`, same rules as Windows Arp.cpp). FREEZE renders each Pattern
(engine: event flag bit 9 = audio, clip flag bit 1 = in-Pattern render); track rename moved to MIXER
(double-click or right-click the name), as on Windows.

**PIANO GRID** (`apps/web/src/piano/PianoGrid.tsx`, model `pianoGrid.ts` + `guidance.ts`): views 1–8 (FULL,
NOTES ONLY, NOTES + VEL, CHORDS, KEY & SCALE, ARP, WIDE, TOUCH BIG); INSTRUMENT menu (every track, drums too,
note counts) + volume / E / M / S / ⋯; SHOWING, ZOOM (1–16 bars), ROWS (12–40 px), LENGTH; foldable rows EDIT
(Draw/Select/Erase/Slice, SNAP, QUANTIZE + strength, Swing, Human Feel), KEY (ROOT, 6 scales, 2nd/6th/7th, NOTES
KEY — changing it MOVES notes, `forcedFrom` dashed), CHORDS (text, ½–4 bars each, PLACE CHORDS after the last bar
with notes, chips "Am7 = A C E G", BUILD CHORD), TRANSPOSE (track / all, totals kept for Reset, chord names
follow), ARP; grid with keys, bar ruler (cursor + range), chord lane, WHAT CHORD NEXT? chips, grey ghost notes,
BEAT GRID pads shown as PAD notes, velocity lane; CHORD MODE; copy / cut / paste at the cursor, Ctrl+D/B,
Ctrl+Q, arrows; wheel = keys, Shift = rows, Ctrl = bars, Alt = sideways; two-finger scroll; touch hold adds to
the selection; + TRACK. Kept from the web: stretch from either end.

**File format:** the chord lane is written as `chordLane` (Windows' name) and read from either name.

## Batch 2 done (2026-12-11)
**SONG** (`apps/web/src/arrange/ArrangeScreen.tsx`, `recorder.ts`; model `packages/model/src/arrange.ts`), laid out as
the Windows ArrangeScreen: header ◂ PATTERNS (fold), DRAW (P) / SELECT (E) / ERASE (D) / SLICE (C), BAR / BEAT / OFF
snap, ZOOM − 8…256 BARS +, PUNCH, LOOP, LOOP LCD, SONG LCD (256 bars to start; tap for 64–2048 or + 64 MORE);
left column PATTERNS list (double-tap = BEAT GRID), + NEW, COPY, RE-VOICE (inline, tap a part to try the next sound
of its family), EDIT IN BEAT GRID; bottom + PATTERN ROW, −, + AUDIO ROW, + AUTOMATION, IMPORT AUDIO and a status line.
Timeline: SONG MAP, BAR ruler (drag = loop, tap = play from there, right-click = loop menu), MARKERS (tap = add
INTRO…OUTRO, drag moves everything inside, Ctrl/SHIFT copies, right-click = rename / length / delete), 8 Pattern rows
"ROW n" with colours (spare rows made when used or named), audio rows (● arm, IN 1 / 2 / 1+2, TAKES ▸ n), take rows
(swipe to comp, menu USE ALL / DELETE), automation rows (master volume, track volume / pan / send A / send B; Windows
fader law 0.8 = 0 dB). Clips draw their Pattern's steps and notes; a taken spot is refused; drag moves into free space
(also to another row), right edge stretches, an audio clip's left edge trims; clip menu = EDIT IN BEAT GRID / DUPLICATE
AFTER, or GAIN / FADES / REVERSE / FIT TO TEMPO for audio. ● REC (transport, R) records armed rows while the song
plays: each loop pass becomes a take (Windows TakeEdits port), PUNCH keeps the loop range and plays straight through.
Engine snapshot v5: clips in ticks (beat-snapped clips play), automation of sends and the master.
Known differences: audio fades and automation points are stored in beats on the web (bars / seconds on Windows);
no input-latency calibration beyond what the browser reports.

## Batch 2b done (2026-12-11)
FL items 3–8 and 10a. Model: `fillEach` / `clearRow` (build.ts), `sliceNoteTrim` / `randomizeVelocity` (pianoGrid.ts,
seeded so it repeats), `makeUnique` / `splitByTrack` (arrange.ts), tests in `packages/model/test/fl.test.ts`.
Keys: one list in `packages/ui-kit/src/keys.ts` (`KEYS`, `withKey`); hints on the transport, BEAT GRID, PIANO GRID,
SONG, CLOUD and SOUNDS end with their key. Right-drag erases along one row on all three grids; the menu opens only
for a right-click that didn't move (Chrome on Linux / Mac sends it on press, so SONG waits for the release). The
SONG PIANO GRID panel shows NOTES ONLY, centred on the notes, with the Pattern's first track that has notes. Tests:
`tests/e2e/fl.spec.ts`. Known limit: on 1280 × 720 the panel needs a page scroll to see the whole timeline.

## Batch 3 done (2026-12-11)
**MIXER** (`apps/web/src/console/`: ConsoleScreen, parts, meters, MasterMeter, popout; model `packages/model/src/console.ts`),
laid out as Windows: header CLEAR ALL MUTES · CLEAR SOLOS · DISABLE ALL FX · FADERS TO 0 dB · SNAPSHOTS ▾ … ▸ EQ · ▸ KNOBS ·
▾ INSERTS (folds, kept per device; a 1280 × 720 screen starts with EQ and KNOBS folded) · STRIPS − NARROW / NORMAL / WIDE + ·
POP OUT. MASTER METER on the left with nine styles (LARGE LED default, LED BARS, ANALOG VU, LED SPECTRUM ↕ / ↔, SPECTRUM
CURVE, STEREO SCOPE, LOUDNESS HISTORY, SPECTROGRAM; kept per device) and PEAK / LUFS readouts. Strips: tracks, RETURN A /
B, DRUMS BUS, user buses, + BUS, MASTER. Each strip: scribble (whole name and sound on two lines, colour bar, **E** = green
while any effect is on, tap = all off / on), EQ (LC / HC with − + while on, HIGH 8 kHz shelf, LOW 100 Hz shelf, MID ±15 dB
with SWEEP 200 Hz – 8 kHz), KNOBS (PAN, SENDS A / B), INSERTS (green / red light = on / off, tap = open, right-click or hold =
OPEN · BYPASS · MIX 100 / 75 / 50 / 25 % · MOVE UP / DOWN · REMOVE; SC ← badge; + FX), fader zone (M / S / ● stacked, 32-segment
LED meter of 2 dB with peak hold and an OVER light that stays until tapped, idle bar red / blue / green, long-throw fader with
the Windows law: 0 dB at ¾, +6 dB at the top), dB readout + ⋮ track menu, → output (MASTER, DRUMS BUS, BUS n, + NEW BUS).
**User buses** (up to 8, Windows `console.buses`, track route "bus:<id>"; mixed before the returns, own fader, pan, mute and
effects; ⋮ RENAME / REMOVE BUS). **Named snapshots** (Windows `console.mixes`: SAVE, recall, UPDATE, RENAME, DELETE; old A / B
load as "Snapshot A / B"). **Insert MIX** (wet / dry per effect, engine-side, also an INSERT MIX knob in the effect panel).
**MONO BASS** on the master (side high-passed at 120 Hz after the master fader; AutoMix turns it on, RESET restores it).
**AUTOMIX: WHY?** on the master once AutoMix has mixed: every strip's `automixWhy` lines; each strip's hint shows its own.
FL 1: drag an effect slot onto another strip = a copy with its settings (touch: hold, then drag). FL 10b: POP OUT = the
MIXER in its own window that follows the song live (same Undo; Space, R, Ctrl+Z work there; BRING BACK closes it).
Engine snapshot v6. Not changed: the return strips still run one effect each (Windows has insert chains on the returns).
The effect-allocation review note: effects are created when a snapshot arrives, between audio blocks, never inside
`process()`; a fixed pool would cost megabytes up front, so it stays as it is.

## Batch 4 done (2026-12-11)
**LIVE PADS** (F2, tab after MIXER; `apps/web/src/live/`: LivePadsScreen, live.ts, recMenu.ts; model `packages/model/src/live.ts`):
head PLAYS ▾ (the track NOTES, CHORDS, KEYS and MIDI play) · − OCT + · VEL ▾ · REPEAT · ARP · RATE ▾ (1/4 … 1/16T) · ARP ▾
(UP, DOWN, UP-DOWN, DOWN-UP, RANDOM, AS PLAYED; 1–4 octaves) · CAPTURE · REC ▾ · MIDI · VIEW ▾ (BOTH / DRUMS / NOTES, KEYS on /
off). The performance kit is Windows' (19 pieces placed as on PlayDock; the ride's dome plays the bell; a piece without its own
track plays through the kit — hats through a hat track so the closed hat chokes the open one — and recording makes its track).
The key's 8 chords (triads in the song key + the tonic up an octave, with I–vii numerals), 8 × 4 note pads in the key (rows a
fourth apart, roots marked), KEYS (a piano with the PC keys printed on it). **PC keyboard** = Windows' map: A W S E D F T G Y H U
J K O L P ; from C, Z / X octave, while LIVE PADS shows. **Note Repeat and ARP** run in the engine (8 slots, `pd_repeat_*`, on
the beat while playing, free when stopped; fired notes come back through a status ring so they light and record on the grid).
**● REC** in PATTERN mode records into the current Pattern while it plays (after the count-in), one undo step per loop pass:
REPLACE (inside the span played, only on the tracks played), OVERDUB, FILL GAPS, QUANTIZE OFF / 1/8 / 1/16 / 1/32 (kit tracks
always land on their steps); arming on a Pattern with notes asks how first; right-click (or hold) ● REC = the record menu. In
SONG mode (or with an audio row armed) ● REC records audio as before. **CAPTURE** turns the last phrase (after a 2.5 s pause)
into "Captured n" (1, 2, 4 or 8 bars, 1/16 grid). **USB MIDI keyboard** (Web MIDI; the browser asks once, then it reconnects at
start): notes with velocity play the selected track (LIVE PADS: PLAYS; PIANO GRID: its track; else BEAT GRID's), kit tracks and
the DRUMS view use the GM drum map, sustain pedal (CC64), All Notes Off, MIDI Start / Continue / Stop drive the transport.
Not done here: pitch bend / mod wheel (the engine has no live controllers yet), MIDI Learn, the Akai Fire (set aside).
Touch Mode on LIVE PADS swaps the action bar for the pads (nothing to copy there).

## Batch 5 done (2026-12-11)
**Starter song** = Windows `createStarter()`: 16 tracks in John's order and family colours (Bass Drum, Snare, Closed Hat, Open Hat,
Crash · Sub / 808 · Bass Guitar, Bass Synth · Acoustic Grand Piano · Plucked Strings, Sustained Strings, Horns Sustained, Horns
Short · Bells · Pad · Riser) and a 2-bar Pattern. **Families** (`packages/model/src/families.ts`, Windows Families): DRUMS red,
BASS blue, PIANOS & KEYS green, ORCHESTRAL yellow, GUITARS aquamarine, PADS & ARPEGGIATORS orange, OTHER grey, FX purple, last.
`regroup` keeps tracks in John's order (`rank`) and paints family colours — in the same undo step when a track is added, its
sound changes, a song is opened, a MIDI file is imported or LIVE PADS makes a kit-piece track. **Sound picker** (C16): a tap
plays the sound on the track (▶ Hearing: …), APPLY or a double-tap uses it, CANCEL / Esc leaves the track alone; ♥ HEARTED as
before. **Names follow the sound** (C18) unless you renamed the track (MIXER rename sets `userNamed`); kit pieces keep theirs.
**Track icons** (C18): a picture of the sound on each BEAT GRID strip's sound line (`iconOf`: kick, snare, hats, cymbal, perc,
sub, bass, piano, organ, guitar, strings, voice, brass, wind, bells, synth, FX, note). The KIT badge left the strips (the kit's
header already says it, and it cut "Closed Hat" short). **CUT ITSELF** (FL item 2): track ⋮ menu, on by default for bass and
808 / sub tracks; a new note on the track fades the one before in 3 ms (engine flag 64; mono synth presets keep their glide).
Moved to batch 6: the EDIT SOUND panel (C17, needs per-track engine parameters), John's Kit Samples folder (File System Access),
a `track.icon` override.

## Batch 6 done (2026-12-11)
**FILE ▾** (header, after COUNT-IN): NEW SONG…, OPEN… (Ctrl+O, every format), SAVE, SAVE AS… (Ctrl+Shift+S), IMPORT MIDI…
(Ctrl+Shift+I), EXPORT… (F12), SAVE AS TEMPLATE…, NEW MILESTONE…, TIME MACHINE…. **Importers**
(`packages/model/src/importers.ts`, Windows Import.*): MIDI (+ marker events), Cakewalk .WRK, FL Studio .flp, DAWproject,
Ableton .als and REAPER .rpp fill one Arrangement; `arrangementToSong` opens it as a new song, `importInto` adds it to the open
song after ROW 1's last clip (unused tracks of the same GM group, then family, reused; kit pieces by GM key; Markers added), one
undo step. Patterns are cut at markers, else every 8 bars (16 at most); identical sections share a Pattern. A one-sound drum
channel named "Kick" / "Snare" / "OH" plays that piece. Stand-ins come from instrument names; a sound picked for an imported track
is remembered for the next import (`padlab.importMap`). An **IMPORT REPORT** says what came across. **Drag & drop** on the window:
.mid imports into this song, .padlab opens, other projects open as a new song (audio still goes on SONG rows).
**EXPORT** formats in Windows' order: MP3, WAV, FLAC (own lossless writer, checked bit-exact with ffmpeg), AIFF, then project files
written next to the mix without a render: MIDI (format 1, 960 PPQ, Markers), REAPER .rpp, DAWproject. WHAT: Full Mix or
**Stems** (a solo render per playing track, unmastered, zipped). **START**: PROJECTS (opens when there is anything to show: cards
with tempo · key · bars · tracks, PIN keeps a song at the top, REMOVE) and + NEW PROJECT (STYLES, MOODS, 1989 MODE,
MY TEMPLATES). **Where you left off**: screen, Pattern and track per song, recorded on save, on START and when the page hides,
restored when the song opens again. **My Templates**: SOUNDS / SOUNDS + PATTERNS / WHOLE PROJECT, kept in the browser;
right-click (or hold) to delete. **Time Machine**: milestones inside the .padlab (`milestones/<stamp>.json` + `index.json`, never
pruned); RESTORE is one undo step; the last 20 autosaves stay in CLOUD › VERSION HISTORY.
Not done (moved on): FL Studio (.flp) and Ableton (.als) *writers* — PADLAB.Web can't check the files open in those apps (Windows'
FlpExport / DawExport source isn't in the Nov 21 copy), so EXPORT offers MIDI for them meanwhile; undo history saved in the file
(C15); the EDIT SOUND panel (C17), John's Kit Samples folder and a chosen track icon (carried from batch 5).

## Batch 7 done (2026-12-11)
**Startup** (Windows 2026-11-25): the power-up stays while the song's sounds download and decode (no click needed: an
OfflineAudioContext at this device's rate fills the decoded-sound store; at least 2.1 s, at most 8 s), with a loading meter;
then BEAT GRID with **WHAT DO YOU WANT TO DO?** (CONTINUE THIS SONG, A BLANK SONG, FROM A TEMPLATE…, OPEN A SONG…, IMPORT
MIDI…), gone after a choice, an edit or another screen. START at launch is an option (off, as on Windows); SPLASH ON / OFF on START.
**NOTES songwriting desk**: section cards carry lyrics with chords over the words (`[Am]When the [F]night…`, aligned on screen,
tap to edit; a key change moves them too); **IDEAS** you drag by the grip onto a card (or send with →), one undo step;
statistics chips (length, bars, Patterns, tracks, notes, words); NOTES shown formatted (# heading, - list, **bold**, *italic*),
tap to edit; **LYRIC SHEET PDF** (own writer: Helvetica metrics put each chord at the width of the words before it) and TXT with
chords over the words. **FINISH pro**: MULTIBAND (3 bands, Linkwitz-Riley at 150 Hz / 4 kHz, flat when idle, scaled by the
style's glue) and SOFT CLIP (before the limiter) join the chain, off until turned on (engine FINISH flags 64 / 128); targets add
**Podcast** (−16 LUFS) and Loud / Club becomes **CD / Club**; CHECK: **MONO CHECK**, **SMALL SPEAKER**, **MIX ONLY** are live
listening only (`pd_set_monitor`, never in EXPORT; meters keep reading the real mix; they switch off when FINISH closes).

## FL Studio adoptions (John, 2026-12-11, one question at a time after he shared three FL tutorials)
Keep the PADLAB DNA and names; these FL habits come in:
1. **MIXER:** drag an effect slot onto another channel = a copy with its settings (touch: long-press + drag). ✅ batch 3
2. **CUT ITSELF** in the track ⋮ menu: a new note stops the previous one's tail; on by default for 808 / sub / bass
   tracks, off elsewhere. ✅ batch 5
3. **BEAT GRID** track ⋮ menu: FILL EACH 2 / 4 / 8 STEPS and CLEAR ROW, one undo step each. → 2b
4. **Right-click:** a click still opens the menu; right-click + drag erases along that one row only (BEAT GRID steps,
   PIANO GRID notes on that pitch, SONG clips on that row). Touch: long-press is still the menu. → 2b
5. **PIANO GRID:** Shift+drag duplicates the selection (touch: SHIFT latch); RANDOMIZE VELOCITY button + Alt+R (a
   one-time change to the selected notes, unlike HUMAN FEEL); SLICE with the right button also removes the shorter
   piece. → 2b
6. **SONG** clip menu: SPLIT BY TRACK (each track in the Pattern becomes its own Pattern on its own row, same spot)
   and MAKE UNIQUE (+ Ctrl+G: the selected clips become a new Pattern "Pattern 1 b"). → 2b
7. **POSITION LCD** shows both: BAR.BEAT.STEP, with MIN:SEC in small text under it. → 2b
8. **Hints:** every hint ends with its shortcut key, e.g. "… (Ctrl+B)", from one shared list of keys. → 2b, then each batch
9. **PC keyboard playing** uses PADLAB for Windows' own key map (not FL's). ✅ batch 4
10. **Side by side:** (a) double-tap a clip on SONG opens its notes in a PIANO GRID panel under the timeline → 2b;
    (b) a pop-out MIXER window for a second monitor that follows the song live ✅ batch 3. Otherwise one screen at a time.
Already in PADLAB (no change): Pattern / Song play switch, tap again to delete, Ctrl/Shift+arrows, Ctrl+B, ghost notes,
scale highlight, velocity lane, track volume / pan, per-track MIXER channels (no routing step needed), WAV / MP3 export.
Not taken: FL's "typing keyboard" layout, the song-building category guide (John declined guidance extras earlier).

## Batch 8 done (2026-12-12) — the items carried from batches 5 and 6
**Track icon by hand** (C18): track ⋮ › ICON… (AUTOMATIC + the 18 pictures), saved as `track.icon`. **Undo history in the file**
(C15): `undo.json` in the .padlab holds the last 200 steps (`undoForFile` / `restoreUndo`, refused whole if any step no longer
applies), so Ctrl+Z works after opening a song. **EDIT SOUND** (C17): double-click a BEAT GRID track name, or ⋮ › EDIT SOUND…;
kits get TUNE, DECAY; samples TUNE, ATTACK, DECAY, SUSTAIN, RELEASE; the synth also GLIDE; ▶ HEAR, RESET ALL; `track.sound`,
engine track words 18–23 (0 = the sound's own). **Kit Samples** (SOUNDS › KIT SAMPLES): John's own drums replace the built-in ones. CHOOSE FOLDER… (computer) or
CHOOSE FILES… (any device) copies the pieces the kits use into PADLAB's own browser storage, so they load at every start
with nothing to allow; FORGET SAMPLES removes them. Names: "<GM note> <Piece> <Set> v<layer>.wav" (as on Windows), or
one-shots like "Kick_001.wav" (the sound from the name, the lowest number plays; his Desktop\PADLAB.Samples set gives 15
sounds); a "Kit N …" sub-folder is only for kit N. **FL Studio** (.flp, FL 20 event layout, 96 PPQ): a Sampler channel per track, Patterns as FL patterns,
SONG clips as playlist clips on the same rows (a clip per Pattern repeat). **Ableton Live** (.als, Live 11.1 layout): built on a
set Live saved (`tools/als/make_template.py`, structure only), a MIDI track per track with a looping clip per SONG clip, volume,
pan, mute, Return A / B sends, locators. Both read back through PADLAB's own importers in tests; neither app was available to
open them. **John's songs** (D:\John.Cakewalk.1990s, 56 MIDI files, no .WRK there): all 53 with notes import, and each one reads
back unchanged through all five project exports. That run found drum rolls inside one 16th (32nd hats, triplet rolls) being
dropped; they now become ratchets, and the IMPORT REPORT counts rolls kept and doubled hits merged. His 65 Cakewalk .WRK songs (D:\cakewalk.OLD) all import too; drum tracks muted in Cakewalk (alternate beats, 28 songs)
now come in on their own muted rows ("Kick · Track 1") instead of playing on top of the real beat. His FL Studio projects (OneDrive\Documents\Image-Line\FL Studio\Projects): 105 of 112 open — the FL 3 songs from
2003–2004 needed their step-sequencer dots, playlist cells and 20-byte notes read, and FL 24–25 playlist records are 80
bytes; the other 7 hold no notes. All read back unchanged through the five project exports.
**Readability check** (2026-12-12): tests/e2e/readability.spec.ts walks all ten screens in touch mode at the Latitude size
and a folding phone's (840×760) and fails on text under 14 px, grey text dimmer than #C4C8CE, LCD captions that wrap, or
controls under 24 px (LIVE PADS' kit and note pads, which fill the screen, and links in running text are allowed).

## Workspace first (John 2026-12-12, from a Galaxy Z Fold)
Buttons hug their words instead of a 44 px box: 32 px tall (36 in Touch Mode), − / + 28 px, text still 14 px and up.
Touch Mode no longer makes anything bigger; it only adds the action bar. The header fits one row at 1280 wide and two on a
Fold; the screen tabs stay on one row (they slide sideways on a phone). BEAT GRID: the track strips give way on narrow
screens (no volume knob under 270 px, it is on MIXER and EDIT SOUND), pads shrink to 30 px — bigger than the − / +
buttons — so 16 pads fit an open Fold; HIDE TOP (new) folds SHOWING / PAD ZOOM / LENGTH / RES and the Pattern name, and
sits beside HIDE PANELS; with nothing below the pads they fill the screen down to the bar. PIANO GRID: folded sections line
up side by side in one row. MIXER: EQ / KNOBS / INSERTS fold buttons stay together. **FL Studio export:** every channel is
FLEX with a General Midi Library preset — all drums Drum Analog Kit, every GM sound its GM preset (Bass Guitar = Electric
Finger Bass); the FLEX state comes from John's own projects (24 presets with their own settings; the rest borrow settings
from their GM family). The version tag was written as UTF-16, so FL read "2" and showed every name as "F": now ASCII.
Later the same day (John's Fold screenshots): each BEAT GRID panel (STEP, GROOVE, QUICK EQ, SET ALL, ARP & FX) folds on
its own — tap its ▾ title; folded ones are ▸ buttons side by side, kept between visits (`padlab.build.panelFolds`). Panels
wrap to a new row rather than squeeze under 180 px, so − / + never cover a label; HIDE TOP folds the view buttons too
(Alt+1–8 still switch). On a ~760 px screen the strips narrow to 190 px (E M S ⋮ at 24 px) so all 16 pads fit.
Then: HIDE PANELS became **HIDE BOTTOM** — it folds the bar under the pads, the panels and the app's footer (UNDO bar,
hints), and BEAT GRID, PIANO GRID and SONG all have the same HIDE TOP + HIDE BOTTOM pair (src/folds.tsx). The readouts
(TEMPO, POSITION, KEY, PATTERN) moved onto the top line beside the logo; John keeps them always visible.
Evening: BEAT GRID's E M S ⋮ are 22 px wide (centres 24 px apart) with 14 px letters and the volume knob sits tight, so
the strip is 30 px narrower and the pads get the room (PIANO GRID's track buttons match). LIVE PADS: the kit fills its box
(places stretch, pieces stay round) and sits above the note pads when side by side would squeeze it, so no names overlap
on the Fold; the readability test now fails on overlapping kit names.

## PADLAB drums (John 2026-12-12)
John's Windows Kit Samples come from commercial packs, so the web app can't ship them; he asked for synthesized drums
instead, "as realistically as possible", 5 choices per drum. tools/drums/make_drums.py makes 27 drum types x 5 (Kick 1 ·
Rock … Kick 5 · 808): acoustic ones are physical models (membrane / bar modes with pitch glide, partial clouds for
cymbals and hats, particle shakers, a small room), tuned against the CC0 Virtuosity kit's decay and spectrum; each has
3 velocity layers x 3 round robins. The 808 choices are "buttery clean and pure": sines and alias-free oscillators, no
drive, no room. They are library instruments with a `piece` (the GM note they are): one-shot, every key plays them, and
picking one sets the track's kit piece, so it files with its family. The sound picker shows a drum track its own drum's
5 choices first ("Drums · Kick"). CI now builds the whole library (cached) and the deploy puts it at /sounds/, so the live
site plays the recorded instruments too, not only the built-in synthesis.
Next morning (John): the sound-menu preview had been playing a stand-in for any sound the song didn't use yet, so every
kick, snare and bongo choice sounded alike; offline renders now load the song they render. A closed or pedal hat on any
drum track chokes every open hat, like a real kit. John liked the engine's own quick kick (the stand-in that plays while
the recorded kit loads) more than the recorded Kit 1 kick, so it is now Kick 2 · Punch (replacing Tight) and new songs
start their Bass Drum on it; a style template's kit still swaps it.
First hit (John 2026-12-13): the engine is handed out only once the song's sounds are loaded into it (3 s cap), so the
first hit no longer plays a stand-in that then changes. With the START splash's decode done this takes about half a second.
Same day: Kit Samples replace the default kick too (it stands for Kit 1's kick); a track switches to a newly picked sound
only once that sound is in the engine (3 s cap); `pnpm soundlib:audition` renders through the app's real snapshot again
(it had been writing an old layout the engine ignored) and fails on a silent render.
