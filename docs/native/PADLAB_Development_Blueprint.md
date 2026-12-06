<img src="media/2bdafcdc502b93ca01fc306ee4fb8a78ec638b3d.png"
title="/home/claude/vrfx_tilebar.png"
style="width:4.375in;height:1.125in"
alt="/home/claude/vrfx_tilebar.png" />

<img src="media/4c4de6007224d55502d7024f3b46efed2cf3a416.png"
title="/mnt/user-data/outputs/PADLAB-app-icon-1024.png"
style="width:2.5in;height:2.5in"
alt="/mnt/user-data/outputs/PADLAB-app-icon-1024.png" />

**PADLAB**

**Development Blueprint**

Pad sequencer and lightweight DAW for Windows 11 and Android tablets

**Product owner: John · VR.FX**

Version 1.0 · November 2026

# Document control

| **Item**      | **Detail**                                                                                   |
|---------------|----------------------------------------------------------------------------------------------|
| Document      | PADLAB Development Blueprint                                                                 |
| Version       | 1.1 (December 2026 — updated with what PADLAB.Web proved; see “What changed in version 1.1”) |
| Date          | December 2026                                                                                |
| Product owner | John (VR.FX)                                                                                 |
| Audience      | Developers building PADLAB                                                                   |
| Status        | Approved design; open questions listed in chapter 16                                         |
| Companion     | Interactive mockups (design canvas) and PADLAB_handoff.zip                                   |

# What changed in version 1.1

PADLAB.Web (the browser version) has now built modules W00–W08: the
engine, sounds, BUILD, PIANO GRID, SONG and CONSOLE. Building them
settled several questions this blueprint left open and changed a few
decisions. This chapter lists every change; the chapters below are
updated to match. Source: the PADLAB.Web repository (CLAUDE.md,
docs/modules/W00–W08).

## Decisions

- **Names:** Block is now Pattern and ARRANGE is now SONG, in both apps.
  The song file keeps its field names (blocks, blockId, arrange) so
  .padlab files stay compatible — rename words people see, never
  song.json fields.

- **Sound:** the “no samples” rule is replaced. Acoustic instruments are
  recorded samples from free CC0 / CC-BY libraries; electronic sounds
  are synthesis; never samples of commercial recordings. “In the spirit
  of” presets of famous recordings remain original approximations.

- **One engine for both apps:** PADLAB.Web’s C++ engine (packages/dsp:
  sequencer at 960 PPQ, sampler, synth, mixer, effects, EBU R128
  loudness and true-peak meters) compiles natively and passes the same
  tests. The Windows app should use it as its DSP core, with JUCE for
  audio I/O, UI, VST3 hosting and files. Then songs sound identical on
  Windows, Android and the web.

## Sound library (M04)

- **Sources:** Salamander Grand Piano V3 (CC BY 3.0 — credit required in
  the app), VSCO 2 Community Edition, VCSL and Virtuosity Drums (all
  CC0). Search found no free brush-kit recordings and no good free
  guitars, so guitars and basses are modeled and Kit 4 waits for a paid
  library with an app licence.

- **Format:** instruments are built by a script (tools/soundlib) into
  Opus packs ≤ 20 MB plus manifest.json and CREDITS.md: silence trimmed,
  sustain loops baked with crossfades, levels matched, memory capped per
  instrument. 28 instruments today, 56 MB of the 350 MB cap. Memory, not
  download size, is the real limit (the grand piano is 14 MB to download
  and 144 MB when loaded), so load only the instruments a song uses.

- **Timpani:** files named by drum, not note, are mapped by detecting
  each file’s pitch at build time.

- **Credits:** a credits panel (VAULT on the web; About on Windows)
  lists every source, licence and link.

## BUILD (M05)

- Pads never smaller than 44 px; on short screens (1280×720 — the Dell
  7220 at 150 %) about 5 tracks show instead of 8, with ▲▼ to scroll.
  Design rule for every screen: it must work at 1280×720.

- Perform 4×4 is finger pads that play each track live (recording comes
  with M16). PAD COLORS is one cycling button. DISABLE ALL FX turns off
  every insert and Quick EQ; sends stay.

## PIANO GRID (M06)

- Chords split on space, comma, \| and on a dash followed by a letter,
  so “C-Hx-G” reports Hx as unknown. Notes moved by Force to Key are
  drawn dashed (stored as note.forced). On short screens the lower
  toolbars share one row: SHOW NOTES / KEY / CHORDS.

## SONG (M07)

- **Re-voice:** stored as pattern.voicing — trackId → sound key (gm:5,
  kit:2, sampler:violins, vrfx:halo-subs). The engine plays the
  re-voiced parts on extra tracks with the same mix settings.

- **Clips:** snap to whole bars; dropping a clip onto others replaces
  what was under it. Moving or copying a section moves or copies every
  clip that starts inside it, on every lane, and its automation points.

- **Audio clips:** gain, fade in/out (beats), reverse, trim start, Fit
  to Tempo. Fit to Tempo is varispeed for now (speed and pitch change
  together); real time-stretch is later. Imported audio is stored inside
  the .padlab (audio/…). Playback resumes mid-clip after Play or a loop
  jump.

- **Automation:** volume, pan, low cut and high cut on any track; sends
  and effect knobs later.

## CONSOLE (M08)

- **Routing:** a DRUMS BUS strip; kit pieces and GM Percussion go there
  by default (route button on each strip). Returns: A = Reverb (Vocal
  Plate), B = Delay (1/8 dotted). Master adds WIDTH and BALANCE.

- **Fader law (from the Mixer mockup):** position 0–100, 75 = 0 dB, dB =
  40·log10(position / 75); 100 = +5 dB.

- **Snapshots A/B:** switching stores the mix you leave and recalls the
  other (faders, pans, sends, strip EQ, mutes, solos, master fader).

- **Effects built:** EQ, Compressor (sidechain), Limiter (look-ahead),
  Reverb (8-line FDN), Delay (tempo-synced, ping-pong), Sidechain
  Ducker, Saturator, Filter (LP/HP/BP + LFO), ATMOSPHERIC — 20 to 24
  presets each with a heart. Effects keep their state (tails) when
  settings change; tracks stay alive while effect tails ring.

- **Short screens:** SHOW FADERS / FULL STRIP so faders keep a usable
  throw at 1280×720.

## Song file additions (all optional, older songs still open)

- track.eq {low, mid, high} dB, track.route (master \| drums);
  insert.params (knob values 0–100), insert.preset, insert.sidechain
  (track id); console.returns {A, B}, console.master {fader, eqLow,
  eqHigh, width, balance, inserts}, console.drums {fader, inserts},
  console.snapshots {A, B, current}; note.forced; pattern.voicing;
  clip.gainDb, fadeIn, fadeOut, reverse, trimStart, sourceBpm; tracks
  with instrument type “audio” for audio lanes.

## Still open

- vrfx_core: split HALO SUBS, CONGA LINE, GLITCHBOX DSP out of their
  JUCE plugins so both apps share it (null-test against the VST3s).

- Kit 4 brush library (buy with an app licence, or skip). Better guitars
  if a CC0 / CC-BY set appears.

- Other names from the Claude Code proposals (BUILD GRID, SmartScale,
  PROJECT) are not adopted until John confirms them.

## Contents

# 1. Executive summary

## Purpose of this document

This blueprint is the complete specification for building **PADLAB by
VR.FX** from start to finish. It is written so that a developer (or a
small team) who has never been part of the design conversations can
build the full product: what it is, every decision already made, how it
should be built, the order to build it in, how each part is accepted,
and what is still open.

## The product in brief

PADLAB is a pad-style music sequencer and lightweight DAW (digital audio
workstation). You build beats and musical phrases as **Patterns** on a
lit pad grid, edit notes on a **Piano Grid**, assemble Patterns, audio
and automation into a full song on **Song**, mix on an analog-style
**Console**, polish with one-tap **AutoMix** and **Finish** (mastering),
and export with **Bounce**. Songs sync between devices through the
**Vault** (Google Drive, OneDrive, Dropbox, Box).

It is inspired by classic hardware workflows (Cakewalk, Alesis
sequencers and drum machines, MPC-style pads) and built for clarity:
large bold text, high contrast, touch-friendly controls, and a shiny
black-and-chrome look.

## Platform

PADLAB is specified as a **native application** built with C++ and the
JUCE framework:

- **Windows 11** desktop (mouse and keyboard) and Windows 11 touch
  tablets (Dell Latitude 7220 Rugged Extreme, 11.6", touch only).

- **Android** tablets (Samsung Galaxy Tab S8 Ultra, 14.6", touch and S
  Pen) as phase 2.

A browser-based (web) version is **not** in scope. Native was chosen
because PADLAB must host VST3 plugins, use low-latency audio drivers
(ASIO/WASAPI), talk to USB MIDI hardware such as the Akai Fire, and
share code with the existing VR.FX JUCE plugins. If a web version is
wanted later, see section "Open questions".

## Version 1 at a glance

Owner priorities: **Build (pads), Piano Grid, Vault cloud sync, AutoMix,
Song**, plus what they need: basic Console, basic Bounce (WAV 16/24-bit
and MP3 320), Start screen, Notebook key field, the General MIDI sound
engine, the built-in VR.FX instruments, Undo/Redo and Save/Open.

## How to use this blueprint

1.  Read the Glossary and the Decision Log first.

2.  Set up the project (module M00) and the design system (M01).

3.  Build modules in the order given in the Roadmap; each module has an
    acceptance checklist that must pass before moving on.

4.  Use the appendices (shortcuts, Akai Fire map, General MIDI list,
    AutoMix values) as reference while building.

5.  Raise anything in "Open questions" with the product owner before
    deciding it yourself.

## Companion materials

- **Interactive mockups** of every screen (design canvas):
  https://claude.ai/artifact/4FGaWwYj4sMGYqPsqjJPRF

- **Handoff package** (PADLAB_handoff.zip): the same specifications as
  Markdown files, the mockup markup files, the app icon, the VR.FX logo
  artwork and plugin screenshots.

# 2. Product overview and scope

## Product in one paragraph

PADLAB by VR.FX is a pad sequencer and lightweight DAW. You build
**Patterns** (patterns) on a lit pad grid on the **BUILD** screen, edit
notes on the **PIANO GRID**, assemble Patterns, audio and automation
into a song on **SONG**, balance it on the analog-style **CONSOLE**,
polish it with **AutoMix** and **FINISH** (mastering), and export with
**BOUNCE**. Songs sync through the **VAULT** (Google Drive, OneDrive,
Dropbox, Box) so they open on the Win11 desktop, the Dell Latitude 7220
tablet and later the Galaxy Tab S8 Ultra.

## Target devices

| **Device**                                           | **OS**     | **Input**        | **Notes**                                   |
|------------------------------------------------------|------------|------------------|---------------------------------------------|
| Win11 desktop                                        | Windows 11 | mouse + keyboard |                                             |
| Dell Latitude 7220 Rugged Extreme (11.6", 1920×1080) | Windows 11 | touch only       | tightest screen; Touch Mode must work fully |
| Samsung Galaxy Tab S8 Ultra (14.6", 2960×1848)       | Android    | touch + S Pen    | phase 2; no VST hosting on Android          |
| Akai Fire                                            | USB MIDI   | pads/knobs       | mapped controller (FIRE_MAP.md)             |

## Version 1 scope (John's top priorities)

1.  BUILD (pads) 2. PIANO GRID 3. VAULT cloud sync 4. AutoMix 5. SONG

Plus what those need: basic CONSOLE, basic BOUNCE (WAV 16/24-bit, MP3
320), START screen, NOTEBOOK key field, GM sound engine, VR.FX built-in
instruments, Undo/Redo, Save/Open.

## Build order

| **\#** | **Module**                                                      | **Spec**                      | **v1?**            |
|--------|-----------------------------------------------------------------|-------------------------------|--------------------|
| M00    | Project setup                                                   | modules/M00_SETUP.md          | yes                |
| M01    | Design system & UI shell                                        | modules/M01_UI_SHELL.md       | yes                |
| M02    | Song model, file format, Undo, autosave                         | modules/M02_MODEL.md          | yes                |
| M03    | Audio engine & transport                                        | modules/M03_ENGINE.md         | yes                |
| M04    | Instruments: GM engine, kits, VR.FX devices, Sampler, VST3 host | modules/M04_INSTRUMENTS.md    | yes                |
| M05    | BUILD screen                                                    | modules/M05_BUILD.md          | yes                |
| M06    | PIANO GRID                                                      | modules/M06_PIANO_GRID.md     | yes                |
| M07    | SONG                                                            | modules/M07_ARRANGE.md        | yes                |
| M08    | CONSOLE + effects framework                                     | modules/M08_CONSOLE_FX.md     | yes (core effects) |
| M09    | AutoMix + FINISH                                                | modules/M09_AUTOMIX_FINISH.md | yes                |
| M10    | BOUNCE                                                          | modules/M10_BOUNCE.md         | yes (WAV + MP3)    |
| M11    | VAULT cloud sync                                                | modules/M11_VAULT.md          | yes                |
| M12    | NOTEBOOK + song key                                             | modules/M12_NOTEBOOK.md       | yes                |
| M13    | START screen + power-up                                         | modules/M13_START.md          | yes                |
| M14    | Akai Fire + MIDI controllers                                    | modules/M14_CONTROL.md        | basic              |
| M15    | LIBRARY + hearts                                                | modules/M15_LIBRARY.md        | basic              |
| M16    | Later features                                                  | modules/M16_LATER.md          | no                 |

## Definition of done (every module)

- Builds clean in Release and Debug; app launches.

- All acceptance checks in the module spec pass.

- Every new user action is undoable and saved in the song file.

- UI follows DESIGN_SYSTEM.md at 100 % and 150 % zoom and works by touch
  only.

- Unit tests added for non-UI logic.

## How John drives Claude Code

Start each session with: "Read CLAUDE.md and docs/modules/M0X\_….md,
then implement it step by step. Build and run after each step." When a
module is done, ask for the acceptance checklist results before moving
on.

# 3. Glossary

| **Term**                          | **Meaning in PADLAB**                                                                                                                                      |
|-----------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------|
| **Pattern**                       | A pattern: a short musical idea (usually 1–4 bars) built on the pads or Piano Grid. Can hold one instrument or many parts. Called a **Part** in 1989 Mode. |
| **Part**                          | One track's notes/steps inside a Pattern.                                                                                                                  |
| **Track**                         | One instrument or audio source with its own channel on the Console. 12 by default, unlimited.                                                              |
| **Kit / Kit piece**               | A drum kit spread across several tracks (Bass Drum, Snare, Hats, Cymbals). Kit pieces fold under one header.                                               |
| **Step**                          | One cell of the pad grid (a 1/16 note by default).                                                                                                         |
| **BUILD**                         | The pad/step-sequencer screen where Patterns are made.                                                                                                     |
| **PIANO GRID**                    | The note editor (keyboard on the left, notes on a time grid).                                                                                              |
| **SONG**                          | The song timeline where Patterns, audio clips and automation are placed.                                                                                   |
| **Lane**                          | A horizontal row in Song: Pattern lane, audio lane or automation lane.                                                                                     |
| **Clip**                          | One placed item on a lane (a Pattern or an audio file).                                                                                                    |
| **Section**                       | A named range of bars in Song (Intro, Verse, Chorus…).                                                                                                     |
| **Re-voice Pattern**              | Make a copy of a Pattern with the same notes and rhythm but different instruments.                                                                         |
| **CONSOLE**                       | The analog-style mixer; one channel strip per track plus returns and master.                                                                               |
| **Return A / B**                  | Shared effect channels (reverb, delay) fed by sends.                                                                                                       |
| **FINISH**                        | Mastering: the master effect chain and loudness targets.                                                                                                   |
| **AutoMix**                       | One-tap mixing in one of 20 styles, scaled by Intensity.                                                                                                   |
| **Intensity**                     | How strongly AutoMix applies a style (0–100 %).                                                                                                            |
| **Lock (AutoMix)**                | Excludes a track from AutoMix.                                                                                                                             |
| **LIBRARY**                       | Browser for instruments, effects, VSTs, kits, samples and presets.                                                                                         |
| **Hearted**                       | A favourite. A heart icon appears on every sound, preset and sample.                                                                                       |
| **BOUNCE**                        | Export (render to audio/MIDI/project files).                                                                                                               |
| **NOTEBOOK**                      | Song info, master song key, chord progressions and free notes.                                                                                             |
| **VAULT**                         | Files and cloud sync.                                                                                                                                      |
| **Song key**                      | The key set in the Notebook; used app-wide (Force to Key, Note mode, pitch correction).                                                                    |
| **Force to Key**                  | Restricts pitched notes to a scale or to the current chord's tones; out-of-key notes snap to the nearest allowed note.                                     |
| **Chord Tones mode**              | Force to Key option allowing only the notes of the chord playing at that moment (optionally plus 2nd, 6th, 7th).                                           |
| **Snap**                          | Grid resolution for placing/quantizing: Off, Bar, Beat, 1/4, 1/8, 1/16, and triplets 1/4 T, 1/8 T, 1/16 T.                                                 |
| **Quantize**                      | Move notes to the snap grid (with strength).                                                                                                               |
| **Swing**                         | Delays every second step by a percentage (0 % = straight).                                                                                                 |
| **Human Feel**                    | Small random timing and velocity changes to sound like a player.                                                                                           |
| **Velocity**                      | How hard a note is played, 1–127 (0 is note-off). Default preset 100.                                                                                      |
| **Chance**                        | Probability a step plays (0–100 %).                                                                                                                        |
| **Ratchet**                       | Repeats a step rapidly (1×–4×).                                                                                                                            |
| **Nudge**                         | Shifts a step slightly early or late in milliseconds.                                                                                                      |
| **Quick EQ / Low Cut / High Cut** | One-switch filters per track: Low Cut 50–400 Hz (25 Hz steps), High Cut 16 kHz down to 2 kHz.                                                              |
| **Insert**                        | An effect placed directly on a track's channel.                                                                                                            |
| **Bypass / Disable All FX**       | Turn effects off without removing them; the quick button bypasses every insert.                                                                            |
| **Sidechain / Duck**              | Lowering one sound (bass, pads) when another plays (kick).                                                                                                 |
| **LUFS**                          | Loudness Units relative to Full Scale; how streaming services measure loudness.                                                                            |
| **dBTP**                          | Decibels true peak; the safe ceiling to avoid distortion after encoding.                                                                                   |
| **Dither**                        | Low-level noise added when reducing bit depth so quiet passages stay clean.                                                                                |
| **Stems**                         | One exported audio file per track.                                                                                                                         |
| **GM / General MIDI**             | Standard set of 128 instruments and a drum map so MIDI files play correctly anywhere.                                                                      |
| **VST3**                          | Plugin format PADLAB hosts on Windows.                                                                                                                     |
| **JUCE**                          | C++ framework used for PADLAB and the VR.FX plugins.                                                                                                       |
| **vrfx_core**                     | Shared code module containing the VR.FX instruments/effects, used by PADLAB and the standalone VST3s.                                                      |
| **VR.FX**                         | John's plugin brand (wordmark always written with a real period).                                                                                          |
| **VR.FX Original**                | A device made by VR.FX; carries the VR.FX logo.                                                                                                            |
| **Device window**                 | The panel that shows an instrument or effect's controls inside PADLAB.                                                                                     |
| **Extras panel**                  | PADLAB-only add-on views for VR.FX devices (glide scope, drum heads, field view).                                                                          |
| **Touch Mode**                    | Layout for touchscreens with no keyboard: bigger targets and an on-screen action bar.                                                                      |
| **Action bar**                    | Touch Mode buttons replacing keyboard shortcuts (Undo, Redo, Copy, Paste, Duplicate, Delete, Quantize, Select All, SHIFT latch).                           |
| **UI Zoom**                       | Whole-interface scale, 50–200 %.                                                                                                                           |
| **Take Stack / Comping**          | Recording multiple takes in stacked lanes and swiping the best parts into one performance.                                                                 |
| **Count-in**                      | Pads light 4-3-2-1 before recording starts.                                                                                                                |
| **1989 Mode**                     | Retro template: 16 MIDI tracks, GM sounds only, no effects, green LCD look, Patterns called Parts.                                                         |
| **Akai Fire**                     | USB pad controller mapped to PADLAB (4×16 pads, 4 knobs, small screen).                                                                                    |
| **PPQ**                           | Pulses per quarter note; PADLAB's internal timing resolution (960).                                                                                        |
| **Remix This**                    | Share-link button that opens a shared song's Patterns in the recipient's PADLAB.                                                                           |

# 4. Decision log

## Names

| **Concept**                            | **Official name**                          | **Notes**                                                                           |
|----------------------------------------|--------------------------------------------|-------------------------------------------------------------------------------------|
| Pattern                                | **Pattern**                                | "Part" in 1989 Mode                                                                 |
| Build screen (pads/step sequencer)     | **BUILD**                                  |                                                                                     |
| Song assembly                          | **SONG**                                   |                                                                                     |
| Note editor                            | **PIANO GRID**                             |                                                                                     |
| Mixer                                  | **CONSOLE**                                |                                                                                     |
| AutoMix + mastering                    | **FINISH**                                 |                                                                                     |
| Browser                                | **LIBRARY**                                |                                                                                     |
| Export                                 | **BOUNCE**                                 |                                                                                     |
| Notes tab                              | **NOTEBOOK**                               |                                                                                     |
| Files & cloud                          | **VAULT**                                  |                                                                                     |
| Favorites                              | **Hearted** (♥)                            | heart on every sound, preset, sample everywhere                                     |
| Copy of a Pattern with new instruments | **Re-voice Pattern**                       |                                                                                     |
| Marching instrument                    | **HALFTIME** (modes: DRUMLINE, PIT + BAND) | earlier called DRUMLINE; plugin screenshots say HALFTIME — confirm (OPEN_QUESTIONS) |

## Look & feel

- Shiny black + mirror chrome, glowing pads, green LCD readouts. Large
  bold fonts, shaded text boxes.

- One VR.FX logo lockup everywhere: the **tile bar** (chrome bar, the
  man in a square tile on the left, large **VR.FX** on black glass on
  the right). The wordmark always uses a real period. Shown on every
  screen header and every VR.FX Original device.

- VR.FX plugins keep their **existing faces** inside PADLAB (same JUCE
  editor). PADLAB adds optional "extras" panels.

- App icon: PADLAB lettering on top, the man below with lit 4×4 pads in
  his sunglasses (assets/brand/PADLAB-app-icon-1024.png).

## Workflow

- Patterns can be one instrument each or full multi-part; Copy and
  Re-voice.

- 12 default tracks: Bass Drum, Snare, Hats, Cymbals (Kit 1 pieces,
  foldable), GM Percussion, CONGA LINE, HALO SUBS, Bass Guitar, Bass
  Synth, Piano, Pad, Strings. Unlimited tracks.

- Each row is its own instrument; Drum Kit mode folds kit pieces under
  one header.

- Step grid 16 steps × 8 visible tracks, scrollable; pages to 32/64
  steps. Velocity preset default 100 (range 1–127), Set All per track or
  all tracks.

- Pads all the same size; small gaps (3 px desktop); beats shown by
  alternating shading.

- Swing (% , 0 = straight) and Human Feel (% → ±timing ms and ±velocity)
  per track; also in Piano Grid.

- Quick EQ per track: Low Cut 50–400 Hz in 25 Hz steps; High Cut 16 k,
  12 k, 10 k, 8 k, 6 k, 5 k, 4 k, 3 k, 2 k.

- Clear All Mutes, Clear Solos, Disable All FX quick buttons (BUILD and
  CONSOLE).

- Piano Grid snap: Off, Bar, Beat, 1/4, 1/8, 1/16, 1/4 T, 1/8 T, 1/16 T
  (triplet lines teal).

- Type chords like F-Dm-Am7-Asus4-; place ½, 1 or 2 bars each; Touch
  Mode builds chords by tapping Root + Type.

- Transpose (track) and Transpose All (all pitched tracks) by ±1
  semitone / ±1 octave; drums never transposed.

- Force to Key: root C–B; Chromatic (default), Major, Minor, Pentatonic
  Major, Pentatonic Minor, Chord Tones (+ optional 2nd, 6th, 7th). Snap
  to nearest allowed note; drums never forced.

- NOTEBOOK Key field is the master song key for the whole app (Force to
  Key, Note mode, pitch correction, scale highlights). Changing key
  asks: change lock only, or also move existing notes.

- Count-in: pads light 4-3-2-1. Recording: Take Stack lanes, swipe to
  comp, punch in/out (later module).

- FL Studio import: auto-pick stand-ins for missing plugins, show a
  report, remember corrections (later module).

- Hints: plain and friendly. Shortcuts follow FL Studio where they
  overlap (see SHORTCUTS.md).

- Start screen: power-up show (chrome slides in, pad chase, badge glint,
  skippable), templates: 20 Styles, 6 Moods, **1989 Mode** (16 MIDI
  tracks, GM only, no FX, green LCD skin, Patterns called Parts).

- Sharing (later): link with web player, timestamped comments, **Remix
  This**.

- Akai Fire: pads breathe in track colors when idle; screen shows the
  VR.FX man at startup.

## Sound & effects

- Stock sound library = recorded instruments from free CC0 / CC-BY
  libraries (Salamander Grand Piano, VSCO 2, VCSL, Virtuosity Drums) for
  acoustic sounds, plus original synthesis for electronic sounds and
  every GM program without a recording. ≤ 350 MB, downloaded on first
  use, shared with PADLAB.Web so songs sound the same on both. Full GM
  set (128 + GM drum kit). VR.FX signature bank as GM bank add-ons.
  Replaces the earlier “no samples” rule (decided November 2026).

- Built-in VR.FX: HALO SUBS, CONGA LINE, HALFTIME, BACKBEAT
  (instruments); GLITCHBOX, ATMOSPHERIC (effects). Also standalone
  VST3s.

- Presets modelled on famous recordings are original approximations (no
  samples), labelled **"in the spirit of"** the original.

- 17 stock effects, 20+ presets each: GLITCHBOX, ATMOSPHERIC, EQ,
  Compressor, Limiter, Reverb, Delay, Chorus, Flanger, Phaser,
  Saturation, Bitcrusher, Filter, Sidechain Ducker, Transient Shaper,
  Pitch Correction, Vocoder.

- Shared stock-effect template; custom faces only for VR.FX devices,
  Pitch Correction (tuning meter) and Vocoder (talking mouth).

- ATMOSPHERIC: Float, Drift (tempo sync or Hz), Orbit, Air Sweep,
  Shimmer (chorus on high-mids/highs), Wah, Mix; lows stay centered; 24
  presets incl. Wah set.

- AutoMix: 20 styles (see AUTOMIX_STYLES.md) with Intensity and
  per-track Lock.

- FINISH loudness targets: Spotify/YouTube −14 LUFS, SoundCloud −14 LUFS
  / −1 dBTP, Apple Music −16 LUFS, Loud/Club −9 LUFS; ceiling −1 dBTP;
  dither on reduction to 16-bit / lossy.

## Export (BOUNCE)

- Default MP3 320 kbps 44.1 kHz (+ WAV 24-bit for safekeeping). WAV/AIFF
  16/24/32f at 44.1–192 kHz (16/44.1 = CD quality); FLAC 16/24; OGG; M4A
  (AAC/ALAC); MKV pad-lightshow video; MIDI Type 0/1 with GM fallbacks;
  FL Studio project (experimental); DAWproject. Stems and Each-Pattern
  options.

- v1 ships WAV 16/24 + MP3 320 only.

## Imports

- WAV/MP3/FLAC/AIFF/OGG audio to SONG lanes or pads; MIDI; Cakewalk .WRK
  (John's old songs); FL Studio .flp (later).

## Cloud

- VAULT: Google Drive, Microsoft OneDrive, Dropbox, Box via each
  provider's own OAuth sign-in; default save location; sync folders
  Projects, Mixes, Masters, Stems, MIDI, Samples, Presets, Notes;
  offline copies; version history; never overwrite (keep both).

# 5. Architecture

## Technology stack

| **Area**       | **Choice**                                   | **Notes**                                               |
|----------------|----------------------------------------------|---------------------------------------------------------|
| Language       | C++20                                        |                                                         |
| Framework      | JUCE (latest stable)                         | GUI, audio devices, plugin hosting, DSP, Android target |
| Build          | CMake (juce_add_gui_app), Visual Studio 2026 | Android via JUCE Android exporter / Gradle (phase 2)    |
| Audio I/O      | JUCE AudioDeviceManager                      | ASIO / WASAPI on Windows, Oboe on Android               |
| Plugin hosting | VST3 (Windows only)                          | No VST2. CLAP optional later                            |
| VR.FX devices  | vrfx_core JUCE module                        | Same code as the standalone VST3 plugins                |
| MP3            | LAME                                         | LGPL: link dynamically                                  |
| FLAC / Ogg     | libFLAC, libvorbis                           | BSD-style licences                                      |
| AAC / ALAC     | OS encoders                                  | Media Foundation (Windows), MediaCodec (Android)        |
| Cloud          | Provider REST APIs + OAuth 2.0 PKCE          | Google Drive, Microsoft Graph (OneDrive), Dropbox, Box  |
| Secure storage | Windows DPAPI / Android Keystore             | OAuth tokens                                            |
| Tests          | Catch2 or JUCE UnitTest                      |                                                         |

## High-level architecture

PADLAB is split into layers that only talk downward:

1.  **UI layer** (src/ui): screens (BUILD, SONG, PIANO GRID, CONSOLE,
    FINISH, LIBRARY, BOUNCE, NOTEBOOK, VAULT, START), reusable
    components, LookAndFeel. Reads the model, sends commands; never
    touches audio directly.

2.  **Command & model layer** (src/model): the Song document (tracks,
    Patterns, Song, Console, Notebook), the central UndoManager, the
    song-key service, change notifications.

3.  **Engine layer** (src/engine, src/instruments, src/effects):
    sequencer, audio graph, instruments, effects, metering. Receives
    model snapshots via lock-free messaging.

4.  **Services** (src/io, src/cloud, src/control): file I/O, Bounce,
    imports, Vault sync, MIDI and Akai Fire.

## Threading model

- **Message (UI) thread:** all UI and model edits.

- **Audio thread:** real-time rendering. No allocation, locks, file or
  network I/O. Receives immutable song snapshots or lock-free command
  FIFOs; publishes playhead and meter values through atomics.

- **Background workers:** file save/load, autosave, waveform and
  transient analysis, plugin scanning (out-of-process if possible),
  Bounce rendering, cloud sync.

## Audio graph

Per track: Instrument → Quick EQ (Low Cut / High Cut) → Inserts → Fader
/ Pan → Sends A/B → (optional Drums Bus) → Master. Returns A (reverb)
and B (delay) feed the Master. Master: FINISH chain (Tone EQ → Glue
Compressor → Warmth → Stereo Width → True-peak Limiter) → output and
meters (peak, RMS, LUFS, true peak). Plugin latency is compensated
across the graph.

## Sequencing and timing

- Internal resolution **960 PPQ**. Default step = 1/16 note; triplet
  grids derive from PPQ.

- Two play modes: **Pattern loop** (BUILD/PIANO GRID) and **Song** (SONG
  screen).

- Swing and Human Feel are applied at scheduling time and seeded per
  note, so playback and Bounce are identical every time.

## Song file

A .padlab file is a zip: song.json + audio/ + samples/ + notebook.txt +
optional cover.png and versions/. Saved atomically (temp file then
rename). Full shape in the "Data model" chapter.

## Platform differences

| **Feature**  | **Windows 11**         | **Android (phase 2)**                   |
|--------------|------------------------|-----------------------------------------|
| VST3 hosting | Yes                    | No (built-in stand-ins or frozen audio) |
| Audio driver | ASIO / WASAPI          | Oboe (AAudio)                           |
| Akai Fire    | USB MIDI               | USB MIDI over USB-C                     |
| Pen          | Windows Ink (optional) | S Pen pressure → velocity               |
| Cloud tokens | DPAPI                  | Keystore                                |

# 6. Design system

Exact values below come from the approved mockups
(assets/mockups/\*.dc.html). Implement them in one custom
PadlabLookAndFeel plus a small set of reusable components.

## Readability rules (non-negotiable)

- Body text ≥ 14 px; labels 15–18 px **bold (700–800)**; values/readouts
  20–30 px bold.

- Any text on chrome, gradients or busy colors sits on a **shaded box**
  (dark plate \#050506–#141518 at ≥ 75 % opacity, or LCD green).

- Contrast ≥ 4.5:1 for all text. Secondary text never dimmer than
  \#C4C8CE on dark.

- Touch targets ≥ 44 × 44 px (48–64 px preferred in Touch Mode).

- **UI zoom** 50–200 % in 10 % steps (footer control + Ctrl+wheel,
  Ctrl+= / Ctrl+−), persisted per device.

- **Touch Mode** turns on automatically when Windows reports no keyboard
  (tablet posture) or on Android; adds the on-screen action bar (Undo,
  Redo, Copy, Paste, Duplicate, Delete, Quantize, Select All, SHIFT
  latch) and enlarges controls.

## Colors

| **Token**   | **Value**                | **Use**                     |
|-------------|--------------------------|-----------------------------|
| page        | \#050506                 | app background              |
| text        | \#F3F4F6 / \#FFFFFF      | primary                     |
| text2       | \#C4C8CE                 | secondary                   |
| lcdBg       | \#071009                 | readout background          |
| lcdLabel    | \#9FD9B8                 | readout label               |
| lcdValue    | \#7CFFB2                 | readout value, active rings |
| mute        | \#FFB020 (text \#141414) | M on                        |
| solo        | \#3AA0FF (text \#0B0C0E) | S on, LC badge              |
| rec         | \#FF4D4D                 | record                      |
| play        | \#3BD989 → \#1F9A58      | play on                     |
| hc / bypass | \#FF5FA2                 | HC badge, FX bypassed       |
| feel        | \#7CFFB2                 | FEEL badge                  |

Track colors (12 defaults): Bass Drum \#FF6A3D, Snare \#FFB020, Hats
\#FFE45C, Cymbals \#FFF3B0, GM Percussion \#FF9F6B, CONGA LINE \#22D3A6,
HALO SUBS \#8B6CFF, Bass Guitar \#5B8CFF, Bass Synth \#B07CFF, Piano
\#3AA0FF, Pad \#7CE0FF, Strings \#FF5FA2.

## Gradients

- **Chrome bar** (headers, footers, rack rails): vertical stops \#FFFFFF
  0%, \#E4E7EB 8%, \#9DA2AA 26%, \#F7F8FA 46%, \#FFFFFF 50%, \#B3B8BF
  66%, \#EEF0F3 86%, \#A9AEB6 100%; inset top highlight white, bottom
  edge \#6E737B.

- **Chrome button (active)**: \#FFFFFF 0%, \#DDE0E4 40%, \#A4A9B1 60%,
  \#E8EAED 100%, text \#111214.

- **Gloss black panel**: \#2C2E34 0%, \#131417 46%, \#050506 54%,
  \#0E0F11 100%, inset top highlight rgba(255,255,255,0.25).

- **Black button (idle)**: \#3A3D44 0%, \#17181B 50%, \#0A0B0D 51%,
  \#1A1B1F 100%, border \#4A4D54.

- **Lit pad**: track color with gloss overlay rgba(255,255,255,0.55) 0%
  → 0.12 44% → 0 56%, white 55 % border, glow 0 0 14px color@60%.
  Playhead column: white inset ring + 30 px glow.

- **Idle pad**: dark gloss; alternate every 4 steps (#232529→#050506 vs
  \#2E3036→#0B0C0E).

## Type

- **Michroma** (OFL) for the PADLAB nameplate, device titles, logos.

- **Inter** (OFL) 600/700/800 for all UI. Tabular numbers for readouts.

- Bundle both TTFs in the app (assets/fonts/, download from Google Fonts
  / github.com/google/fonts).

## Components

- **Header**: chrome bar, screws in corners, black nameplate "PADLAB /
  by VR.FX", **VR.FX man badge** (70 px desktop, 52 px touch; silver
  radial background, white inner ring, dark outer ring), transport, LCD
  readouts.

- **Tab bar** (9 screens): BUILD · SONG · PIANO GRID · CONSOLE · FINISH
  · LIBRARY · BOUNCE · NOTEBOOK · VAULT. Active = chrome button; others
  black buttons. F-keys per SHORTCUTS.md.

- **Knob**: chrome face (radial highlight), black pointer, 270° sweep,
  green progress ring (#7CFFB2) on dark track; value readout in LCD box
  below; −/+ buttons under each knob for touch; drag up/down; double-tap
  to type value.

- **Toggle button**: off = black button, on = chrome button (or semantic
  color). Always shows its state in words ("SWING ON").

- **LCD readout**: label 11–12 px \#9FD9B8 letter-spaced, value 20–30 px
  \#7CFFB2.

- **Device panel** (VR.FX / stock effects): chrome rack ears with
  screws, gloss black faceplate, title in Michroma, preset bar (◂ name
  ▸ + heart), display area, knob row.

- **Heart**: outline when off, filled \#FF5FA2 when hearted; on every
  sound, preset and sample.

## Motion

- Power-up on launch ≈ 2 s, skippable (see M13).

- Pad hit flash 150–220 ms. Playhead updates at display refresh, driven
  from the audio clock (never from a UI timer).

- Respect Windows "reduce animations": skip power-up and chases.

# 7. Branding and VR.FX devices

## VR.FX logo rules

- **One lockup everywhere — the "tile bar":** a single chrome bar with
  the **VR.FX man** (head and shoulders, filling a square tile) on the
  left and a large **VR.FX** wordmark on black glass on the right.

- The wordmark is always written **VR.FX with a real period**, never a
  diamond or other symbol in place of the dot. Existing plugin faces
  that use a symbol must be updated to match.

- The lockup appears on every PADLAB screen header and on every **VR.FX
  Original** device (HALO SUBS, CONGA LINE, HALFTIME, BACKBEAT,
  GLITCHBOX, ATMOSPHERIC) and in the standalone VST3 builds.

- It never appears on third-party plugins or PADLAB stock effects (those
  carry a "PADLAB Stock" plate).

- Artwork: assets/brand/VRFX-logo-man-transparent.png (transparent
  cutout). Build the tile bar as a reusable component/asset in vrfx_core
  so every product uses the identical lockup.

## App icon

PADLAB lettering in bold glowing chrome (Michroma) across the top band;
the VR.FX man centred below, slightly cropped at the top of his head,
tie visible; lit 4×4 pad grids reflected in his sunglasses; silver
background with a black chrome rim. Master:
assets/brand/PADLAB-app-icon-1024.png (generate all Windows .ico and
Android adaptive-icon sizes from it).

## Preset naming rule

Many VR.FX presets are named after the era and feel of famous
recordings. These sounds are **original approximations, never samples**.
Every such preset is labelled as an approximation **"in the spirit of"**
the original, for example: "1987 · in the spirit of a flamenco-pop rumba
bongo", and the preset browser shows a short note that sounds are
original recreations. The product owner should confirm wording before
any public release.

## VR.FX devices in PADLAB

| **Device**  | **Type**                                                                                               | **Notes**                                                       |
|-------------|--------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------|
| HALO SUBS   | Instrument (808 sub bass)                                                                              | Original face kept; extras: glide scope                         |
| CONGA LINE  | Instrument (Latin/Cuban/dance/folk percussion)                                                         | Original face kept; extras: tappable drum heads + rhythm picker |
| HALFTIME    | Instrument (marching band / drum corps), modes DRUMLINE and PIT + BAND                                 | Original face kept; extras: field view + cadences               |
| BACKBEAT    | Instrument (snare drums: from 808-style emulations to classic rock and piccolo snares, listed by year) | Original face kept (screenshot needed)                          |
| GLITCHBOX   | Effect (glitch/stutter)                                                                                | Original face kept (screenshot needed)                          |
| ATMOSPHERIC | Effect (floating pan, sweep, shimmer, wah)                                                             | PADLAB-designed face                                            |

All are compiled into PADLAB from vrfx_core and also ship as standalone
VST3 plugins.

## Logo lockup

<img src="media/2bdafcdc502b93ca01fc306ee4fb8a78ec638b3d.png"
title="/home/claude/vrfx_tilebar.png"
style="width:5.20833in;height:1.34375in"
alt="/home/claude/vrfx_tilebar.png" />

*The VR.FX tile bar (reference rendering)*

# 8. Data model and song file

## Song file \`.padlab\`

A zip container:

song.json (all structure, see below)

audio/ (imported/recorded audio, original quality)

samples/ (sampler content)

notebook.txt (freestyle notes, mirrored from song.json for easy reading)

cover.png (optional cover art)

versions/ (optional local snapshots)

Always write to a temp file then atomic-rename. Autosave every 2 minutes
and on screen change; keep last 20 versions.

## song.json (shape)

{

"format": "padlab", "version": 1,

"meta": { "title": "", "artist": "", "created": "ISO", "modified":
"ISO", "app": "PADLAB 1.0" },

"notebook": { "bpm": 140.0, "bpmSynced": true, "key": { "root": 9,
"scale": "minor" }, "timeSig": \[4,4\],

"mixStyle": "Pop", "progressions": \[ { "name": "Verse", "chords": "Am F
C G" } \], "text": "" },

"transport": { "bpm": 140.0, "timeSig": \[4,4\], "loop": { "on": false,
"startBar": 8, "endBar": 16 }, "metronome": true },

"forceToKey": { "root": 0, "scale": "chromatic", "allow2": false,
"allow6": false, "allow7": false, "useSongKey": true },

"tracks": \[ {

"id": "t1", "name": "Bass Drum", "color": "#FF6A3D", "kitId": "kit1",
"kitPiece": 36,

"instrument": { "type": "gm\|kit\|vrfx\|sampler\|vst3", "id": "...",
"bank": 0, "program": 0, "state": "base64" },

"pitched": false,

"mute": false, "solo": false, "arm": false,

"groove": { "swingOn": false, "swing": 30, "humanOn": false, "human": 40
},

"quickEq": { "lowCutOn": false, "lowCutHz": 50, "highCutOn": false,
"highCutHz": 16000 },

"inserts": \[ { "type": "stock\|vrfx\|vst3", "id": "reverb", "bypass":
false, "state": "base64" } \],

"sends": { "A": 0.0, "B": 0.0 }, "fader": 0.0, "pan": 0.0,

"automixLocked": false

} \],

"kits": \[ { "id": "kit1", "name": "Kit 1 · GM Standard", "folded":
false } \],

"blocks": \[ {

"id": "b1", "name": "Drum Groove", "color": "#FF6A3D", "lengthSteps":
64, "stepsPerBeat": 4,

"parts": \[ { "trackId": "t1",

"steps": \[ { "i": 0, "vel": 100, "chance": 100, "ratchet": 1,
"nudgeMs": 0 } \],

"notes": \[ { "pitch": 60, "start": 0.0, "length": 1.0, "vel": 100 } \]
} \],

"voicing": { "t5": "kit2" }

} \],

"arrange": {

"lanes": \[ { "id": "L1", "name": "Drums", "type": "block" }, { "id":
"A1", "name": "Vocal", "type": "audio", "trackId": "t13" } \],

"clips": \[ { "laneId": "L1", "blockId": "b1", "startBar": 4,
"lengthBars": 4, "offsetSteps": 0 },

{ "laneId": "A1", "audio": "audio/vocal_comp.wav", "startBar": 8,
"lengthBars": 8, "gainDb": 0, "fadeIn": 0, "fadeOut": 0, "stretch":
false } \],

"sections": \[ { "name": "INTRO", "startBar": 0, "lengthBars": 4,
"color": "#7CE0FF" } \],

"automation": \[ { "target": "track:t11/fader", "points": \[ \[0.0,
0.2\], \[3.0, 0.8\] \] } \]

},

"console": { "returns": \[ { "id": "A", "effect": "reverb" }, { "id":
"B", "effect": "delay" } \],

"master": { "fader": 0.0, "inserts": \[\] }, "snapshots": { "A": {},
"B": {} }, "fxBypassAll": false },

"finish": { "automixStyle": "Pop", "intensity": 70, "master": { "on":
true, "target": "stream", "chain": { "eq": true, "comp": true, "warmth":
true, "width": true, "limiter": true } } },

"bounce": { "lastSettings": {} },

"hearts": \[ "gm:34", "preset:halo:3" \]

}

## Timing

- Internal resolution: PPQ 960. Steps are 1/16 by default (stepsPerBeat
  4); triplet grids derive from PPQ.

- Pattern step position → ticks: i \* PPQ / stepsPerBeat. Swing delays
  every odd step by swing% \* (PPQ/stepsPerBeat) \* 0.5. Human Feel:
  per-hit random offset ±(human% × 20 ms) and velocity ±(human% × 0.15 ×
  127/100), seeded per note so playback is repeatable.

## Undo

- Single UndoManager for the song. Every edit is a reversible action
  with a short human label ("Set velocity 100 on all tracks") shown in
  the Undo history panel.

- Transactions group drags and multi-edits.

# 9. Module specifications

Each module below is built and accepted in order. Every module lists its
goal, dependencies, mockups to match, build steps and an acceptance
checklist. A module is done only when every box is ticked and the
Definition of Done in chapter 2 is met.

## M00 — Project setup

**Goal:** an empty PADLAB window that builds and runs from Visual Studio
2026, with the shared VR.FX module wired in.

### Steps

1.  Create repo PADLAB/ with the folder layout in CLAUDE.md. Add JUCE as
    a git submodule in external/JUCE (latest stable tag).

2.  Top-level CMakeLists.txt: C++20, juce_add_gui_app(PADLAB ...),
    company "VR.FX", bundle id com.vrfx.padlab, app icon from
    assets/brand/PADLAB-app-icon-1024.png (generate .ico sizes 16–256).

3.  Add modules/vrfx_core as a JUCE module (juce_add_module). Move the
    shared DSP + editor code of HALO SUBS, CONGA LINE, HALFTIME and
    GLITCHBOX into it (copy from John's plugin source folders). Each
    plugin's existing VST3 project should then depend on vrfx_core too,
    so both builds share one codebase. Start with stubs if the source
    isn't available yet.

4.  Enable JUCE modules: audio_basics, audio_devices, audio_formats,
    audio_processors (VST3 hosting), audio_utils, dsp, gui_basics,
    gui_extra, data_structures, cryptography (for OAuth PKCE), osc
    (optional).

5.  Bundle fonts: Michroma and Inter TTFs in assets/fonts/, loaded via
    BinaryData.

6.  Add tests/ target (Catch2 via CMake FetchContent, or JUCE UnitTest
    runner).

7.  Add a README.md with build steps: open folder in VS 2026 → CMake
    configures → select PADLAB target → F5.

### Acceptance

- Clean clone builds in Debug and Release on Windows 11 with VS 2026.

- App opens a resizable window titled "PADLAB" with the custom icon.

- vrfx_core compiles inside PADLAB; test target runs and passes a
  trivial test.

## M01 — Design system & UI shell

**Goal:** the chrome-and-black look, the header, the 9-screen tab bar,
UI zoom and Touch Mode — with empty placeholder screens.

**Depends on:** M00. **Read:** DESIGN_SYSTEM.md; mockup Main.dc.html
(header, tabs, footer), Touch.dc.html.

### Build

- PadlabLookAndFeel: gradients, fonts, button/knob/slider/combo drawing
  per DESIGN_SYSTEM.md.

- Components: ChromeBar, GlossPanel, LcdReadout, ChromeKnob (270° ring,
  −/+ buttons, drag, double-tap entry), PadButton
  (lit/idle/playhead/selected states), ToggleChip, HeartButton,
  VrfxBadge (man image in silver plate), ActionBar (touch).

- MainWindow with: header (nameplate, badge, transport placeholders,
  LCDs), tab bar BUILD · SONG · PIANO GRID · CONSOLE · FINISH · LIBRARY
  · BOUNCE · NOTEBOOK · VAULT, content area, footer.

- Screen router with F-keys (SHORTCUTS.md).

- UI zoom 50–200 % (global scale factor, persisted) + Ctrl+wheel /
  Ctrl+= / Ctrl+−.

- Touch Mode: auto-detect tablet posture (Windows ConvertibleSlateMode /
  no keyboard) + manual toggle in settings; shows ActionBar and larger
  hit areas.

- Hint bar at the bottom: plain friendly one-line help for whatever is
  under the pointer or long-pressed.

### Acceptance

- All 9 tabs switch screens by click, touch and F-keys.

- Header shows PADLAB nameplate + VR.FX man badge on every screen.

- Knob, pad, toggle, LCD and heart components match the mockups at 100 %
  and 150 % zoom.

- Touch Mode can be used with no keyboard on the Latitude 7220
  (1920×1080, 150 % Windows scaling).

## M02 — Song model, file format, Undo, autosave

**Goal:** the data behind everything, saved and loaded reliably, with
unlimited undo.

**Depends on:** M00. **Read:** DATA_MODEL.md.

### Build

- Model classes (or a juce::ValueTree tree) for Song, Notebook,
  Transport, Track, Kit, Pattern, Part, Step, Note, ArrangeLane, Clip,
  Section, Automation, ConsoleState, FinishState, Hearts.

- Default new song: 12 tracks (DECISIONS.md), Kit 1 (Bass Drum, Snare,
  Hats, Cymbals), one 1-bar Pattern "Pattern 1", tempo 120 (or template
  value), key from template.

- .padlab zip read/write (JSON + folders), atomic save, autosave every 2
  min + on screen change, crash recovery on next launch, local version
  history (last 20).

- Central UndoManager: every edit goes through it with a human-readable
  label; transactions for drags. Undo history panel data.

- Song key service: one source of truth (NOTEBOOK key) that other
  modules subscribe to.

### Acceptance

- Round-trip: create song → edit everything → save → reopen → identical
  (unit test compares JSON).

- 200 random edits then 200 undos returns to the original song (unit
  test).

- Killing the app mid-session recovers the autosave on relaunch.

## M03 — Audio engine & transport

**Goal:** sample-accurate playback of Patterns and Song, with tempo,
loop, metronome and meters.

**Depends on:** M02.

### Build

- AudioDeviceManager setup (ASIO / WASAPI on Windows), settings panel
  stub (device, sample rate, buffer, latency readout).

- Graph: per-track chain (instrument → quick EQ → inserts → fader/pan →
  sends) → returns A/B → master (FINISH chain) → output. Use
  AudioProcessorGraph or a custom lock-free graph.

- Sequencer: PPQ 960; schedules steps/notes from the current Pattern
  (BUILD/PIANO GRID loop) or from SONG clips (song mode). Swing and
  Human Feel applied at schedule time, seeded per note.

- Transport: play/stop/record-arm, position (bar.beat.step), loop range,
  metronome, tempo changes, **count-in that lights pads 4-3-2-1**
  (exposes a count-in event for UI and Fire).

- Metering: peak + RMS per track and master, true-peak and LUFS (EBU
  R128 integrated/short-term) on master.

- Playhead position published to UI via atomics at display rate.

### Acceptance

- A 16-step kick pattern at 140 BPM is sample-accurate against a
  reference render (unit test).

- Swing 50 % and Human Feel produce the expected offsets (unit test).

- No dropouts at 128-sample buffer with 12 tracks of GM sounds on John's
  desktop.

- LUFS meter reads within ±0.5 LU of a reference file.

## M04 — Instruments

**Goal:** everything that makes sound on a track.

**Depends on:** M03. **Read:** GM_REFERENCE.md, DECISIONS.md (Sound &
effects); mockups GMSound.dc.html, Sampler.dc.html, VRFXDevices.dc.html,
HaloSubs.dc.html, CongaLine.dc.html, Drumline.dc.html;
assets/plugin_faces/.

### Build

1.  **GM sound engine** (recorded + synthesized — same library and
    engine as PADLAB.Web): acoustic programs play the shared sound
    library (CC0 / CC-BY recordings: velocity layers, round robins,
    sustain loops, Opus packs + manifest.json, ≤ 350 MB, loaded per
    song). Every other program uses the synth engine: band-limited VA
    with 7-voice unison and ladder/SVF filters, FM electric pianos,
    tonewheel organ with rotary speaker, modeled guitars/basses
    (Karplus–Strong). Both are C++ in PADLAB.Web’s packages/dsp and
    build natively. Renders at the session rate up to 192 kHz. 4 macro
    knobs: Tone, Attack, Release, Space.

2.  **Kits**: Kit 1 Acoustic (Virtuosity Drums + VCSL percussion), Kit 2
    808 (synthesized), Kit 3 Latin (cajón, congas, bongos, hand
    percussion), Kit 4 Brush Jazz (needs a brush library with an app
    licence; plays Kit 1 until then); GM drum map; choke groups (closed
    hat chokes open hat).

3.  **VR.FX devices** from vrfx_core: HALO SUBS, CONGA LINE, HALFTIME
    (DRUMLINE / PIT + BAND), BACKBEAT (snare drums listed by year). Show
    their **existing editors unchanged** inside a PADLAB device window
    (title bar: power, name, track, heart, Extras ▸, close). Extras
    panels (glide scope, drum heads + rhythm picker, field + cadences)
    come after v1 if time is short.

4.  **Sampler** (basic v1): load WAV/MP3/FLAC/AIFF; one-shot / gate /
    loop; start/end, fades, pitch, reverse; plays whole first; **Slice
    at Hits** (transient detection) maps slices to pads.

5.  **VST3 hosting** (Windows only): scan folders, plugin list in
    LIBRARY, open plugin editors in a device window, save state in song.
    Crash-safe scanning (out-of-process scan if possible).

6.  Missing-plugin stand-in: when a song's VST3 isn't installed (or on
    Android), load the closest built-in sound and mark the track.

### Acceptance

- All 128 GM programs and the GM kit play from MIDI and the pads.

- HALO SUBS, CONGA LINE, HALFTIME open with their original faces and
  sound identical to the VST3 builds.

- Library instruments and synth programs render the same as PADLAB.Web
  (same packs, same engine, same snapshot of the song).

- Sampler slices a drum loop at its hits and plays slices from pads.

- A third-party VST3 instrument loads, plays, saves and reloads with its
  state.

## M05 — BUILD screen

**Goal:** the pad step sequencer where Patterns are made.

**Depends on:** M01–M04. **Mockups:** Main.dc.html (desktop),
Touch.dc.html (touch).

### Spec

- Grid 16 steps × 8 visible tracks; ▲▼ scroll through all tracks; pages
  for 17–32 / 33–64. All pads the same size, 3 px gaps, beat groups
  shown by shading.

- Track strip: color chip, name, instrument line, badges (KIT, LC, HC,
  FEEL), **M** and **S** buttons; click name selects track. Kit header
  folds kit pieces.

- Pad click toggles a step (new steps use the **velocity preset**,
  default 100). Pad colors: Track / Random / Velocity (brightness =
  velocity).

- Inspector: STEP (velocity, chance %, ratchet, nudge ms) · GROOVE
  (Swing ON/OFF + %, Human Feel ON/OFF + %, shows ±ms and ±velocity) ·
  QUICK EQ (Low Cut 50–400 Hz / 25 Hz steps, High Cut 16 k → 2 k, curve
  display) · INSERT FX (slots, bypass state, open device) · SET ALL
  VELOCITIES (preset 1–127, quick 64/100/127, This Track / All Tracks,
  Apply).

- Footer: track scroll, pad colors, **CLEAR ALL MUTES (n)**, **CLEAR
  SOLOS**, **DISABLE ALL FX** toggle, **ZOOM %**, shortcut hint.

- Header: transport, tempo, position, Pattern selector (name + ▾), key
  from NOTEBOOK.

- Touch Mode: zoom levels Overview 32×8 / Standard 16×8 / Big 8×6 /
  Perform 4×4 finger pads; action bar; velocity preset + SET ALL in
  header.

- Playhead lights the current column; lit pads flash on hit.

### Acceptance

- Make a 1-bar beat with kick, snare, hats in under a minute using only
  touch.

- Swing/Human Feel audibly change timing; values save with the song.

- Clear All Mutes / Disable All FX work and are undoable.

- Works at 100 %, 150 % zoom and on the 1920×1080 tablet.

## M06 — PIANO GRID

**Goal:** melodic and chord editing.

**Depends on:** M05, M12 (song key). **Mockups:** PianoRoll.dc.html
(desktop), PianoRollTouch.dc.html (touch).

### Spec

- Keyboard at left with note names; rows shaded for black keys; bar
  ruler and chord lane on top.

- Tools: Draw (P), Select (E), Erase (D), Slice (C); velocity lane;
  QUANTIZE (Ctrl+Q) to snap with strength.

- **Snap:** Off, Bar, Beat (follows time signature), 1/4, 1/8, 1/16, 1/4
  T, 1/8 T, 1/16 T; triplet grid lines teal.

- **Type chords:** text field accepts F-Dm-Am7-Asus4- (separators: -
  space , \|). Chord types: maj, m, 7, m7, maj7, sus2, sus4, sus, dim,
  aug/+, add9, 6, m6, dim7, m7b5, 9, maj9, m9, 5, 7sus4, slash chords
  (C/E). Live preview chips (unknown chords orange). Each chord ½ / 1 /
  2 bars. PLACE writes notes and the chord lane.

- Touch chord builder: Root buttons C–B + Type buttons + Add / ⌫ /
  length / PLACE.

- **Transpose:** Keys-only or Transpose All (all pitched tracks; drums
  skipped); Oct −, −1, +1, Oct +, reset; chord names update.

- **Force to Key:** root C–B; Chromatic (default), Major, Minor,
  Pentatonic Major, Pentatonic Minor, Chord Tones (+ Allow 2nd / 6th /
  7th). Out-of-key rows hatched; notes snap to nearest allowed (ties go
  down); moved notes get a dashed outline. Chord Tones uses the chord
  playing at that time (green lanes). Applies to drawing, pads in Note
  mode and MIDI input; never drums. Default key comes from NOTEBOOK.

- Swing and Human Feel buttons (same as BUILD).

- Ghost notes from other tracks (dimmed).

### Acceptance

- Typing F-Dm-Am7-Asus4- and PLACE produces F A C / D F A / A C E G / A
  D E.

- Each snap value, including triplets, quantizes correctly (unit tests).

- Force to Key in A minor moves a C# to C or D per nearest rule (unit
  test) and never affects drum tracks.

## M07 — SONG

**Goal:** assemble the song from Patterns, audio and automation.

**Depends on:** M05. **Mockup:** Arrange.dc.html.

### Spec

- Left: Patterns list (color, name, parts summary, length). Buttons: +
  New, Copy, **Re-voice** (dialog lists the Pattern's parts; tap a part
  to cycle its instrument; Create Pattern = same notes, new sounds),
  Edit in BUILD.

- Timeline: bar ruler, Sections lane (Intro/Verse/Chorus… drag to move
  or copy whole sections), Pattern lanes (any Pattern on any lane),
  audio lanes (waveform clips: gain, fades, reverse, trim,
  fit-to-tempo), automation lanes (any knob/fader; draw points).

- Tools: Draw (place selected Pattern), Select, Erase, Slice; snap to
  bar by default.

- Song mini-map; loop range; playhead across all lanes.

- Import audio (WAV/MP3/FLAC/AIFF/OGG) by drag-drop or button.

### Acceptance

- Build a 24-bar song from 5 Patterns plus an audio clip and automation;
  plays exactly as arranged.

- Re-voice creates a Pattern with identical notes and different
  instruments.

- Moving a section moves every clip inside it.

## M08 — CONSOLE + effects framework

**Goal:** analog-style mixer tied to the tracks, and the stock effects.

**Depends on:** M03. **Mockups:** Mixer.dc.html, Reverb.dc.html,
Atmospheric.dc.html, PitchCorrection.dc.html, Vocoder.dc.html.

### CONSOLE spec

- One channel strip per track (named + colored like the track), then
  Return A (reverb), Return B (delay), Master (wider).

- Strip: scribble strip, LC/HC quick-cut buttons (same values as BUILD),
  HIGH/MID/LOW EQ, PAN, SEND A/B, insert list (bypass shown), sidechain
  badge, M/S/● arm, long-throw fader with 0 dB mark, LED meter, dB
  readout, routing (→ DRUMS BUS / MASTER).

- Header: CLEAR ALL MUTES (n), CLEAR SOLOS, DISABLE ALL FX, FADERS TO 0
  dB, SNAPSHOT A/B.

- Scrolls sideways for unlimited tracks.

### Effects framework

- Common PadlabEffect base: parameters, presets (24 per effect, ◂ ▸ +
  heart), state save, bypass, latency reporting.

- One shared panel template (display + quick choices + six knobs).
  Custom faces only for VR.FX effects (GLITCHBOX, ATMOSPHERIC — original
  look), Pitch Correction (tuning meter), Vocoder (talking mouth).

- **v1 effects:** Quick EQ (LC/HC), EQ, Compressor (with sidechain),
  Limiter, Reverb, Delay, Sidechain Ducker, Saturator, Filter,
  GLITCHBOX, ATMOSPHERIC. (Saturator and Filter moved into v1 because
  the Mixer mockup uses them.) Others in M16.

- ATMOSPHERIC: Float, Drift (sync bars or Hz), Orbit, Air Sweep, Shimmer
  (chorus above ~800 Hz), Wah, Mix; lows below the crossover stay
  mono/centered; 24 presets incl. 6 Wah.

### Acceptance

- Every track appears on CONSOLE with its name/color; renaming a track
  updates the strip.

- Disable All FX bypasses every insert and is undoable.

- Each v1 effect has 20+ presets and a heart.

## M09 — AutoMix + FINISH

**Goal:** one-tap mix in 20 styles, then mastering to a loudness target.

**Depends on:** M08. **Read:** AUTOMIX_STYLES.md. **Mockup:**
MixMaster.dc.html.

### AutoMix

- Detect role per track from its instrument (kit piece, bass, harmony,
  pad, lead/vocal, percussion).

- Apply style table (levels, pans, quick EQ, comp, sends, sidechain)
  scaled by Intensity; skip Locked tracks; single undo step; Reset Mix.

- Styles: Pop, Hip-Hop/Trap, R&B, Rock, Metal, Country, Folk, Jazz,
  Latin, Reggaeton, Disco, House, EDM, Techno, Rave, Dubstep, BroStep,
  Orchestral, Symphonic Band, Marching Band.

- A/B: Original vs Mixed + Mastered (level-matched).

### FINISH (master chain)

- Tone EQ, Glue Compressor, Warmth, Stereo Width (bass mono), Limiter
  (true-peak).

- Targets: Spotify/YouTube −14 LUFS, SoundCloud −14 LUFS / −1 dBTP,
  Apple Music −16 LUFS, Loud/Club −9 LUFS; ceiling −1 dBTP.

- Meters: integrated LUFS, true peak.

### Acceptance

- Each style audibly differs and lands within ±1 LU of its target after
  FINISH.

- Locked tracks are untouched; one Ctrl+Z restores the previous mix.

## M10 — BOUNCE

**Goal:** get songs out of PADLAB.

**Depends on:** M09. **Mockup:** Bounce.dc.html.

### v1

- What: Whole Song, Loop Range. Output: Full Mix (stems in v1.1).

- Formats: **WAV 16-bit/44.1 kHz (CD quality) and 24-bit** at 44.1/48/96
  kHz; **MP3 320 kbps** (default, 44.1 kHz; LAME).

- FINISH chain applied to mix; TPDF dither when reducing to 16-bit or
  MP3.

- Save to VAULT folder or this device; file name from NOTEBOOK title;
  ID3 tags (title, artist, key, BPM) + cover art.

- Faster-than-real-time offline render with progress and cancel.

### Later (M16)

FLAC, AIFF, OGG, M4A (AAC/ALAC), MKV pad-lightshow video, MIDI Type 0/1,
FL Studio (experimental), DAWproject, stems, Each Pattern, quick presets
(Share Pack, CD Quality, Hi-Res, SoundCloud, Old-School MIDI), 32-bit
float, 88.2/192 kHz.

### Acceptance

- A bounced WAV nulls against a real-time capture (within dither).

- MP3 320 opens in common players with correct tags.

## M11 — VAULT (cloud sync)

**Goal:** songs and exports available on every device.

**Depends on:** M02. **Mockup:** Cloud.dc.html.

### Step 1 (v1, quick win)

- Default save location chooser; detect local synced folders of Google
  Drive for desktop / OneDrive / Dropbox and offer them. PADLAB writes
  /PADLAB/Projects, Mixes, Masters, Stems, MIDI, Samples, Presets, Notes
  there; the provider's desktop app syncs.

### Step 2 (v1, in-app sign-in)

- OAuth 2.0 with PKCE and loopback redirect (desktop) for Google Drive,
  Microsoft OneDrive (Graph), Dropbox, Box. Sign-in opens the provider's
  own page in the system browser; PADLAB never sees the password. Tokens
  stored with Windows DPAPI / Android Keystore.

- Sync engine: upload on save, download on open, offline queue,
  Wi-Fi-only option (tablets), version history, **never overwrite — keep
  both** on conflicts.

- Recent list across devices (device name stored in song meta).

### Acceptance

- Save on desktop, open on the Latitude tablet within a minute, no data
  loss.

- Simultaneous edits on two devices produce two versions, never a silent
  overwrite.

- Disconnect removes tokens.

## M12 — NOTEBOOK + song key

**Goal:** song info, chords and free notes; the master song key.

**Depends on:** M02. **Mockup:** Notes.dc.html.

### Spec

- Title, Artist, BPM (synced to project tempo, or free) + TAP tempo, Key
  (root + scale), Time Signature, Mix Style.

- Key is the app-wide song key: Force to Key default, Note mode on
  pads/Fire, scale highlights, Pitch Correction. On change, ask: "Change
  key lock only" or "Also move existing notes" (drums excluded).

- Chord progressions per section: text chords → chips, Hear It, Send to
  Piano Grid, Put on Pads; + Add Section; remove.

- Freestyle notes (large text), Insert Song Position stamp \[Bar 9 ·
  Pattern 2 · Chorus\], export TXT / PDF.

- Saved inside the song; synced via VAULT.

### Acceptance

- Changing the key here updates Piano Grid Force to Key and Note mode
  immediately.

- Send to Piano Grid writes the progression as notes.

## M13 — START screen + power-up

**Goal:** the first thing John sees.

**Depends on:** M01, M02, M11. **Mockup:** Start.dc.html; icon
AppIcon.dc.html.

### Spec

- Power-up (~2 s, skippable, respects reduce-animations): chrome
  nameplate drops in, light glint across the VR.FX man, 32-pad diagonal
  color chase.

- NEW SONG (uses selected template), Open, Import (.flp later, .WRK
  later, MIDI now), demo songs.

- Templates: Styles (20, with tempo + kit + AutoMix style), Moods (Late
  Night, Sunday Morning, Stadium, Rainy Drive, Sunrise Run, Campfire),
  **1989 Mode** (16 MIDI tracks, GM only, no FX, green LCD skin,
  "Parts").

- Recent songs as album-cover tiles from all devices (device name
  shown).

### Acceptance

- Launch → power-up → Start in under 3 s on the desktop; skip works.

- Each template opens with its tempo, kit and AutoMix style set.

## M14 — Akai Fire + MIDI controllers

**Goal:** hands-on control.

**Depends on:** M05. **Read:** FIRE_MAP.md; mockup FireMap.dc.html.

### v1

- MIDI input device selection; any keyboard plays the selected track
  (Force to Key applied to pitched tracks).

- MIDI Learn on every knob/fader/button.

- Fire: STEP mode with 4 tracks × 16 steps, pad LEDs in track colors
  with playhead, track scroll, step paging, row mutes (SHIFT = solo),
  transport, count-in 4-3-2-1 on pads, idle breathing, OLED shows
  track/value and the VR.FX man at startup.

- NOTE / DRUM / PERFORM modes in v1.1.

### Acceptance

- Every Fire control in FIRE_MAP.md does what the map says (verified on
  John's unit).

## M15 — LIBRARY + hearts

**Goal:** find any sound fast.

**Depends on:** M04, M08. **Mockup:** Library.dc.html.

### Spec

- Categories with counts: Everything, ♥ Hearted, Generators, VR.FX
  Signature, VST Instruments, Effects, VST Effects, Kits, Samples.
  Search as you type.

- Row: ▶ preview, type tag, name, description, heart, Add (New Track /
  Add to Track / Add to Pad). Details panel: format, presets, runs on
  (Win11 only / Win11 + Android), hearted.

- Hearts are global (sounds, presets, samples) and synced.

- Rescan VST folders.

- Ctrl+K command search reuses the same index.

### Acceptance

- Typing "bass" finds HALO SUBS, GM basses and bass presets instantly.

- Hearting in any screen shows up under ♥ Hearted.

## M16 — After v1 (designed, not yet scheduled)

- **Recording:** arm, input monitoring, latency compensation, count-in
  4-3-2-1 on pads, loop recording into **Take Stack** lanes, swipe to
  comp, punch in/out.

- **Pitch Correction** (tuning meter face; follows song key) and
  **Vocoder** (talking mouth; carrier = any synth track).

- **Remaining stock effects** (Chorus, Flanger, Phaser, Saturation,
  Bitcrusher, Filter, Transient Shaper) on the shared template, 20+
  presets each.

- **VR.FX extras panels:** HALO SUBS glide scope, CONGA LINE drum
  heads + rhythm picker, HALFTIME field + cadences.

- **Imports:** FL Studio .flp (auto stand-ins + report + remembered
  corrections), Cakewalk .WRK, DAWproject.

- **More Bounce formats** (see M10).

- **Sharing:** web player link, timestamped comments, Remix This;
  invites/collaboration with track locks.

- **Touch Mode versions** of Song, Library, Console, Finish, Notebook,
  Bounce, Vault.

- **Android build** for Galaxy Tab S8 Ultra: JUCE Android target, Oboe
  audio, USB MIDI (Fire over USB-C), S Pen pressure → velocity,
  built-ins only (VST tracks use stand-ins or frozen audio).

- **Settings screen**, Undo history panel, Ctrl+K search, hold-?
  shortcut overlay, first-run tour.

- **Freeze / Bounce in place**, Resample, Note Repeat, Fill/Variation,
  Euclidean rhythms, Groove templates, always-on MIDI capture, macro
  knobs.

# 10. Non-functional requirements

| **Area**          | **Requirement**                                                                                                                                           |
|-------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------|
| Audio performance | No dropouts at a 128-sample buffer (≈2.9 ms at 44.1 kHz) with 12 tracks of built-in sounds plus FINISH on the owner's Windows desktop. CPU meter visible. |
| Latency           | Pad-to-sound latency ≤ 10 ms on desktop with ASIO; recording latency compensated automatically.                                                           |
| Timing accuracy   | Sample-accurate scheduling; Bounce output identical to real-time playback (within dither).                                                                |
| Start-up          | Launch to Start screen in under 3 s on the desktop (power-up animation included and skippable).                                                           |
| Responsiveness    | UI interactions respond within 100 ms; playhead and meters at display refresh rate.                                                                       |
| Stability         | No data loss on crash: autosave every 2 minutes and on screen change; crash recovery on next launch; 20 local versions.                                   |
| Undo              | Every user action undoable; unlimited history within a session.                                                                                           |
| Readability       | Minimum 14 px text; labels 15–18 px bold; values 20–30 px; contrast ≥ 4.5:1; shaded boxes behind text on busy backgrounds.                                |
| Touch             | All functions reachable by touch alone; targets ≥ 44 px (48–64 px preferred).                                                                             |
| Scaling           | UI zoom 50–200 %; correct at Windows 100–200 % display scaling and 4K.                                                                                    |
| Accessibility     | Keyboard reachable; screen-reader names on controls; respects reduce-animations.                                                                          |
| Audio quality     | Internal 32/64-bit float; built-in sounds render at the session rate up to 192 kHz; export up to 24-bit/192 kHz.                                          |
| File safety       | Atomic saves; never overwrite on sync conflict (keep both).                                                                                               |
| Security          | OAuth 2.0 with PKCE; tokens in DPAPI/Keystore; PADLAB never sees passwords; no telemetry without opt-in.                                                  |
| Lightweight       | Installer under ~150 MB (procedural sounds instead of large sample libraries).                                                                            |
| Compatibility     | Windows 11 (x64, ARM64 optional); Android 12+ tablets for phase 2.                                                                                        |

# 11. Testing and quality assurance

## Test levels

- **Unit tests** (every module): model round-trip, undo/redo integrity,
  timing and swing math, Force to Key rules, chord parser, quantize per
  snap value, loudness measurement, file format, sync conflict logic.

- **Audio regression tests:** render reference songs offline and compare
  against stored reference renders (null test within tolerance).

- **Integration tests:** plugin load/save, Akai Fire input/LED
  round-trip (on hardware), cloud sync between two machines.

- **Manual acceptance:** each module's checklist, run by the owner on
  the desktop and on the Latitude 7220 tablet with touch only.

## Key automated tests (examples)

| **Test**                        | **Expectation**                                      |
|---------------------------------|------------------------------------------------------|
| Chord parser: F-Dm-Am7-Asus4-   | F A C / D F A / A C E G / A D E                      |
| Force to Key A minor, input C#  | Moves to C (nearest; ties go down); drums unaffected |
| Swing 50 % at 1/16              | Every odd step delayed by half a step's swing amount |
| 200 random edits then 200 undos | Song identical to original                           |
| Save → load                     | JSON identical                                       |
| Bounce vs real time             | Null within dither                                   |
| LUFS meter                      | Within ±0.5 LU of reference files                    |
| AutoMix + FINISH per style      | Within ±1 LU of the style's target                   |

## Test devices

Owner's Win11 desktop; Dell Latitude 7220 (touch only, 1920×1080, 150 %
scaling); Samsung Galaxy Tab S8 Ultra (phase 2); Akai Fire (or the
owner's equivalent controller).

# 12. Roadmap and milestones

## Milestones

| **Milestone**        | **Modules**   | **Result**                                                                                                                                       |
|----------------------|---------------|--------------------------------------------------------------------------------------------------------------------------------------------------|
| **MS1 Foundation**   | M00, M01, M02 | App shell, look and feel, song model, Save/Open, Undo                                                                                            |
| **MS2 Sound**        | M03, M04      | Engine, transport, GM sounds, kits, VR.FX devices, basic Sampler, VST3 hosting                                                                   |
| **MS3 Make beats**   | M05, M12, M13 | BUILD screen, Notebook key, Start screen                                                                                                         |
| **MS4 Write music**  | M06           | Piano Grid with chords, snap, transpose, Force to Key                                                                                            |
| **MS5 Make songs**   | M07           | Song with Patterns, audio and automation                                                                                                         |
| **MS6 Mix & master** | M08, M09      | Console, core effects, AutoMix, Finish                                                                                                           |
| **MS7 Share it**     | M10, M11      | Bounce WAV/MP3, Vault sync                                                                                                                       |
| **MS8 Hands-on**     | M14, M15      | Akai Fire, MIDI Learn, Library and hearts                                                                                                        |
| **v1 release**       | —             | Installer, first-run tour, release notes                                                                                                         |
| **v1.x / v2**        | M16           | Recording & comping, Pitch Correction, Vocoder, remaining effects, imports, more export formats, sharing, Touch versions of all screens, Android |

Each milestone ends with a demo build the owner can install and try.

# 13. Risks and mitigations

| **Risk**                                                 | **Impact**                      | **Mitigation**                                                                                        |
|----------------------------------------------------------|---------------------------------|-------------------------------------------------------------------------------------------------------|
| FL Studio .flp format is undocumented and changes yearly | Import/export breaks            | Import only with stand-ins and a report; export marked experimental; always offer MIDI/WAV/DAWproject |
| VST3 plugins crash the host                              | Lost work                       | Out-of-process scanning; autosave; crash recovery; plugin blacklist                                   |
| Procedural GM sound quality                              | Weak first impression           | Ship all 128 early, then iterate by family; owner listening sessions                                  |
| Cloud sync conflicts                                     | Lost edits                      | Never overwrite; keep both; version history                                                           |
| Android audio latency varies                             | Pads feel slow                  | Oboe low-latency path; per-device latency test                                                        |
| Akai Fire LED/display protocol details                   | Controller lights wrong         | Verify on the real unit; generic MIDI Learn fallback                                                  |
| Licensing (JUCE tier, codecs)                            | Cannot ship/sell                | Decide JUCE tier early; LAME dynamic link; OS AAC encoders                                            |
| Preset names referencing real recordings                 | Trademark/attribution questions | "In the spirit of" labelling; owner review before public release                                      |
| Scope creep                                              | v1 never ships                  | Strict v1 list; everything else in M16                                                                |

# 14. Licensing and legal

- **JUCE:** choose the licence tier that fits how PADLAB will be
  distributed (free, paid, or both) before release; confirm current
  terms on the JUCE website.

- **VST3 SDK:** confirm Steinberg's current VST 3 SDK licence terms;
  JUCE includes VST3 hosting support.

- **MP3:** LAME (LGPL) — link dynamically and include its licence. MP3
  patents have expired.

- **AAC/ALAC:** use the operating system's encoders (Media Foundation /
  MediaCodec) to avoid shipping an AAC encoder.

- **FLAC / Ogg Vorbis:** BSD-style licences; include notices.

- **Fonts:** Michroma and Inter are SIL Open Font License — bundle with
  licence files.

- **Sounds:** built-in sounds are free CC0 / CC-BY recordings (credited
  in the app; CC BY requires it for the piano) or original synthesis;
  never samples of commercial recordings. Approximation presets labelled
  "in the spirit of".

- **Trademarks:** do not use other companies' logos (Image-Line, Akai,
  streaming services) in the UI; describe compatibility in plain words
  ("opens FL Studio project files").

- **Privacy:** cloud sign-in via provider OAuth pages only; no passwords
  stored; telemetry off unless the user opts in.

- This is not legal advice; have a lawyer review before selling PADLAB.

# 15. Build, release and deployment

## Repository and branches

Git repository with main (always releasable) and short-lived feature
branches per module. JUCE as a pinned submodule. Tag every milestone
build.

## Build configurations

Debug, Release, and Release-with-symbols for crash reports. Windows x64
first; ARM64 optional. Android (phase 2) via the JUCE Android target.

## Packaging

- Windows: signed installer (MSIX or a standard installer), installs
  PADLAB plus bundled fonts and sound engine data; optional install of
  the VR.FX VST3 plugins into the standard VST3 folder.

- Code-sign the app and installer to avoid SmartScreen warnings.

- Android: signed APK/AAB.

## Updates

In-app update check (opt-in), release notes on first launch after
update.

## Settings and data locations

- Songs: Vault default location (cloud-synced folder) or
  Documents/PADLAB.

- User presets, hearts and settings: per-user app data folder, synced
  through the Vault.

- Logs and crash reports: local only unless the user sends them.

# 16. Open questions

1.  **HALFTIME vs DRUMLINE**: the plugin face says HALFTIME with modes
    DRUMLINE / PIT + BAND. PADLAB currently uses HALFTIME as the device
    name. Confirm.

2.  **GLITCHBOX and BACKBEAT faces**: no screenshots yet. PADLAB must
    show their existing editors unchanged (with the tile-bar logo).

3.  **Web version**: PADLAB is specified as a native app (Windows 11,
    Android). A browser version would need a different architecture (Web
    Audio, no VST3 hosting, WebMIDI for the Fire) — confirm it is not
    required for v1.

4.  **JUCE licence tier** (he may share/sell PADLAB): check JUCE's
    current licence options and pick one before release. Also confirm
    current VST 3 SDK licence terms.

5.  **Controller model**: Akai Fire or a similar device? Map and LED
    messages must match the real unit.

6.  **First cloud provider** for full in-app sign-in (suggest OneDrive
    or Google Drive first; v1 can also save into the provider's synced
    desktop folder).

7.  **Preset wording**: presets that reference real recordings are
    labelled "in the spirit of" (original approximations, no samples).
    Confirm final wording before public release.

8.  **Distribution**: free download, paid, or both? Affects licence
    choices and installer/updater.

9.  **Android timing**: start the Android build after v1 Windows ships,
    or in parallel?

10. **Minimum Windows audio**: ASIO driver available on John's machines?
    (else WASAPI exclusive).

# Appendix A. Keyboard shortcuts

Rule: standard Windows editing keys always work; where FL Studio has a
well-known key for the same job, PADLAB matches it. Verify FL-compatible
keys against current FL Studio documentation before finalizing (marked
\*).

| **Action**                  | **Keys**                                                             |
|-----------------------------|----------------------------------------------------------------------|
| Play / stop                 | Space                                                                |
| Record                      | R (or Numpad \*)                                                     |
| Undo / Redo                 | Ctrl+Z / Ctrl+Y (also Ctrl+Shift+Z)                                  |
| Cut / Copy / Paste          | Ctrl+X / Ctrl+C / Ctrl+V                                             |
| Select all                  | Ctrl+A                                                               |
| Delete                      | Delete                                                               |
| Duplicate                   | Ctrl+D (also Ctrl+B in Piano Grid \*)                                |
| Quantize                    | Ctrl+Q \*                                                            |
| Save / Save As / Open / New | Ctrl+S / Ctrl+Shift+S / Ctrl+O / Ctrl+N                              |
| Screens                     | F5 SONG \*, F6 BUILD \*, F7 PIANO GRID \*, F9 CONSOLE \*, F8 LIBRARY |
| Piano Grid tools            | P Draw \*, E Select \*, D Erase \*, C Slice \*                       |
| Transpose selection         | Shift+↑/↓ semitone, Ctrl+↑/↓ octave                                  |
| Nudge selection             | ←/→ by snap                                                          |
| Zoom                        | Ctrl+wheel, Ctrl+= / Ctrl+− , Ctrl+0 reset                           |
| Search everything           | Ctrl+K                                                               |
| Shortcut overlay            | hold ?                                                               |
| Clear all mutes             | Ctrl+Alt+M                                                           |
| Disable all FX              | Ctrl+Alt+B                                                           |

Touch Mode: the action bar replaces all of these; long-press =
right-click; two fingers scroll; pinch zooms.

# Appendix B. Akai Fire map

See the printable map mockup assets/mockups/FireMap.dc.html. Behaviour:

| **Control**                  | **PADLAB function**                                                                                                                            |
|------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------|
| 4 knobs + mode button        | Volume, Pan, Filter, Resonance of selected track; mode cycles to effect knobs / instrument macros                                              |
| Screen + Select dial         | Track name and knob values; dial browses LIBRARY, push loads; startup shows the VR.FX man (pixel art)                                          |
| Pattern ▲ ▼                  | Scroll tracks, 4 rows at a time                                                                                                                |
| Grid ◀ ▶                     | Page steps 1–16 ↔ 17–32 (↔ 33–64)                                                                                                              |
| Row buttons (4)              | Mute row; SHIFT + row = solo                                                                                                                   |
| 64 pads                      | STEP: 4 tracks × 16 steps in track colors with playhead. NOTE: keyboard in song key (Force to Key). DRUM: kit pieces. PERFORM: launch Patterns |
| Idle                         | Pads slowly "breathe" in track colors                                                                                                          |
| STEP / NOTE / DRUM / PERFORM | Mode select                                                                                                                                    |
| SHIFT / ALT                  | Second functions (SHIFT+STOP = undo, SHIFT+row = solo, ALT+pad = copy step)                                                                    |
| PLAY / STOP / REC            | Transport; REC count-in lights pads 4-3-2-1                                                                                                    |

Implementation notes

- Talk to the Fire as a class-compliant USB MIDI device. Pad and button
  LEDs and the OLED are driven with device-specific MIDI/SysEx messages;
  use Akai's / Image-Line's published MIDI implementation or
  well-documented community references, and **verify on the real unit**.

- Release the MIDI port when PADLAB loses focus if another app needs it
  (Windows MIDI ports can be exclusive).

- Generic layer: any MIDI controller gets MIDI Learn (right-click /
  long-press any knob → move a hardware control).

- OPEN: confirm John's exact controller model (he has "devices similar
  to the Fire").

# Appendix C. AutoMix styles

AutoMix sets level, pan, EQ, compression, sends and sidechain per track,
using the **role** PADLAB already knows from each track's instrument
(kick, snare, cymbals, percussion, bass, harmony, pad, lead/vocal).
Everything is written to normal CONSOLE controls (fully editable, one
undo step). **Intensity** 0–100 % scales every move. **Locked** tracks
are skipped.

Level offsets are dB relative to a balanced baseline; Rev = send A %; SC
= sidechain duck of bass/pads from kick (dB); Tilt = high-shelf tilt
(dB); Comp = bus/track compression strength; LUFS = default FINISH
target.

| **Style**      | **Kick** | **Snare** | **Cymb** | **Perc** | **Bass** | **Harmony/Pad** | **Lead/Vocal** | **Rev** | **SC** | **Tilt** | **Comp**   | **LUFS** |
|----------------|----------|-----------|----------|----------|----------|-----------------|----------------|---------|--------|----------|------------|----------|
| Pop            | 0        | 0         | −2       | −3       | −1       | −3              | +2             | 18      | 2      | +1.5     | med        | −14      |
| Hip-Hop/Trap   | +1       | 0         | −1       | −4       | +1       | −4              | +2             | 12      | 3      | +1       | med        | −12      |
| R&B            | −1       | −1        | −3       | −4       | 0        | −2              | +2             | 22      | 1      | +0.5     | light      | −14      |
| Rock           | +1       | +1        | −1       | −5       | 0        | 0               | +1             | 15      | 0      | +1       | med        | −12      |
| Metal          | +2       | +1        | −1       | −6       | 0        | +1              | 0              | 10      | 0      | +1.5     | heavy      | −10      |
| Country        | −1       | 0         | −3       | −4       | −1       | 0               | +2             | 20      | 0      | +1       | light      | −14      |
| Folk           | −3       | −2        | −4       | −2       | −2       | +1              | +2             | 15      | 0      | 0        | light      | −16      |
| Jazz           | −3       | −2        | −1       | −2       | 0        | 0               | +1             | 25      | 0      | 0        | very light | −18      |
| Latin          | 0        | −1        | −2       | +1       | 0        | −2              | +1             | 18      | 1      | +1       | light      | −14      |
| Reggaeton      | +1       | +1        | −2       | −1       | +1       | −3              | +2             | 12      | 2      | +1       | med        | −11      |
| Disco          | +1       | 0         | +0.5     | −2       | +1       | −1              | +1             | 20      | 2      | +1.5     | med        | −12      |
| House          | +2       | −1        | 0        | −2       | +1       | −2              | 0              | 18      | 4      | +1       | med        | −10      |
| EDM            | +2       | 0         | −1       | −3       | +1       | −1              | +1             | 20      | 5      | +2       | heavy      | −9       |
| Techno         | +2       | −2        | −1       | −2       | +1       | −3              | −1             | 22      | 4      | 0        | med        | −10      |
| Rave           | +2       | 0         | 0        | −2       | +1       | 0               | 0              | 25      | 4      | +2       | heavy      | −9       |
| Dubstep        | +1       | +1        | −2       | −4       | +2       | −2              | 0              | 15      | 6      | +1       | heavy      | −9       |
| BroStep        | +1       | +1        | −2       | −5       | +3       | −2              | −1             | 12      | 6      | +1.5     | very heavy | −8       |
| Orchestral     | −4       | −4        | −2       | −2       | −1       | +1              | 0              | 30      | 0      | 0        | none       | −20      |
| Symphonic Band | −3       | −2        | −1       | −1       | −1       | +1              | 0              | 26      | 0      | +0.5     | very light | −18      |
| Marching Band  | +1       | +2        | 0        | +1       | 0        | +1              | 0              | 20      | 0      | +1       | light      | −14      |

Pan defaults: kick/snare/bass/lead center; hats +20 %; cymbals spread;
percussion ±30–45 %; pads/strings wide (stereo width 120 %);
Orchestral/Symphonic/Marching use seating-style pans (high voices left,
low voices right, battery center).

Quick EQ defaults by role: low cut 100–200 Hz on non-bass parts;
hats/cymbals 250–300 Hz; pads high cut 8–12 kHz when the style is dark
(Jazz, R&B, Techno).

Every value above is a starting point — keep them in a data file
(assets/automix_styles.json) so they can be tuned without code changes.

# Appendix D. General MIDI reference

PADLAB synthesizes every sound itself (original procedural presets).
Program numbers below are 1-based as shown to users; MIDI messages use
0-based.

## Programs (bank 0)

| **\#** | **Family**           | **Instrument**          |
|--------|----------------------|-------------------------|
| 1      | Piano                | Acoustic Grand Piano    |
| 2      | Piano                | Bright Acoustic Piano   |
| 3      | Piano                | Electric Grand Piano    |
| 4      | Piano                | Honky-tonk Piano        |
| 5      | Piano                | Electric Piano 1        |
| 6      | Piano                | Electric Piano 2        |
| 7      | Piano                | Harpsichord             |
| 8      | Piano                | Clavinet                |
| 9      | Chromatic Percussion | Celesta                 |
| 10     | Chromatic Percussion | Glockenspiel            |
| 11     | Chromatic Percussion | Music Box               |
| 12     | Chromatic Percussion | Vibraphone              |
| 13     | Chromatic Percussion | Marimba                 |
| 14     | Chromatic Percussion | Xylophone               |
| 15     | Chromatic Percussion | Tubular Bells           |
| 16     | Chromatic Percussion | Dulcimer                |
| 17     | Organ                | Drawbar Organ           |
| 18     | Organ                | Percussive Organ        |
| 19     | Organ                | Rock Organ              |
| 20     | Organ                | Church Organ            |
| 21     | Organ                | Reed Organ              |
| 22     | Organ                | Accordion               |
| 23     | Organ                | Harmonica               |
| 24     | Organ                | Tango Accordion         |
| 25     | Guitar               | Acoustic Guitar (nylon) |
| 26     | Guitar               | Acoustic Guitar (steel) |
| 27     | Guitar               | Electric Guitar (jazz)  |
| 28     | Guitar               | Electric Guitar (clean) |
| 29     | Guitar               | Electric Guitar (muted) |
| 30     | Guitar               | Overdriven Guitar       |
| 31     | Guitar               | Distortion Guitar       |
| 32     | Guitar               | Guitar Harmonics        |
| 33     | Bass                 | Acoustic Bass           |
| 34     | Bass                 | Electric Bass (finger)  |
| 35     | Bass                 | Electric Bass (pick)    |
| 36     | Bass                 | Fretless Bass           |
| 37     | Bass                 | Slap Bass 1             |
| 38     | Bass                 | Slap Bass 2             |
| 39     | Bass                 | Synth Bass 1            |
| 40     | Bass                 | Synth Bass 2            |
| 41     | Strings              | Violin                  |
| 42     | Strings              | Viola                   |
| 43     | Strings              | Cello                   |
| 44     | Strings              | Contrabass              |
| 45     | Strings              | Tremolo Strings         |
| 46     | Strings              | Pizzicato Strings       |
| 47     | Strings              | Orchestral Harp         |
| 48     | Strings              | Timpani                 |
| 49     | Ensemble             | String Ensemble 1       |
| 50     | Ensemble             | String Ensemble 2       |
| 51     | Ensemble             | Synth Strings 1         |
| 52     | Ensemble             | Synth Strings 2         |
| 53     | Ensemble             | Choir Aahs              |
| 54     | Ensemble             | Voice Oohs              |
| 55     | Ensemble             | Synth Voice             |
| 56     | Ensemble             | Orchestra Hit           |
| 57     | Brass                | Trumpet                 |
| 58     | Brass                | Trombone                |
| 59     | Brass                | Tuba                    |
| 60     | Brass                | Muted Trumpet           |
| 61     | Brass                | French Horn             |
| 62     | Brass                | Brass Section           |
| 63     | Brass                | Synth Brass 1           |
| 64     | Brass                | Synth Brass 2           |
| 65     | Reed                 | Soprano Sax             |
| 66     | Reed                 | Alto Sax                |
| 67     | Reed                 | Tenor Sax               |
| 68     | Reed                 | Baritone Sax            |
| 69     | Reed                 | Oboe                    |
| 70     | Reed                 | English Horn            |
| 71     | Reed                 | Bassoon                 |
| 72     | Reed                 | Clarinet                |
| 73     | Pipe                 | Piccolo                 |
| 74     | Pipe                 | Flute                   |
| 75     | Pipe                 | Recorder                |
| 76     | Pipe                 | Pan Flute               |
| 77     | Pipe                 | Blown Bottle            |
| 78     | Pipe                 | Shakuhachi              |
| 79     | Pipe                 | Whistle                 |
| 80     | Pipe                 | Ocarina                 |
| 81     | Synth Lead           | Lead 1 (square)         |
| 82     | Synth Lead           | Lead 2 (sawtooth)       |
| 83     | Synth Lead           | Lead 3 (calliope)       |
| 84     | Synth Lead           | Lead 4 (chiff)          |
| 85     | Synth Lead           | Lead 5 (charang)        |
| 86     | Synth Lead           | Lead 6 (voice)          |
| 87     | Synth Lead           | Lead 7 (fifths)         |
| 88     | Synth Lead           | Lead 8 (bass + lead)    |
| 89     | Synth Pad            | Pad 1 (new age)         |
| 90     | Synth Pad            | Pad 2 (warm)            |
| 91     | Synth Pad            | Pad 3 (polysynth)       |
| 92     | Synth Pad            | Pad 4 (choir)           |
| 93     | Synth Pad            | Pad 5 (bowed)           |
| 94     | Synth Pad            | Pad 6 (metallic)        |
| 95     | Synth Pad            | Pad 7 (halo)            |
| 96     | Synth Pad            | Pad 8 (sweep)           |
| 97     | Synth Effects        | FX 1 (rain)             |
| 98     | Synth Effects        | FX 2 (soundtrack)       |
| 99     | Synth Effects        | FX 3 (crystal)          |
| 100    | Synth Effects        | FX 4 (atmosphere)       |
| 101    | Synth Effects        | FX 5 (brightness)       |
| 102    | Synth Effects        | FX 6 (goblins)          |
| 103    | Synth Effects        | FX 7 (echoes)           |
| 104    | Synth Effects        | FX 8 (sci-fi)           |
| 105    | Ethnic               | Sitar                   |
| 106    | Ethnic               | Banjo                   |
| 107    | Ethnic               | Shamisen                |
| 108    | Ethnic               | Koto                    |
| 109    | Ethnic               | Kalimba                 |
| 110    | Ethnic               | Bagpipe                 |
| 111    | Ethnic               | Fiddle                  |
| 112    | Ethnic               | Shanai                  |
| 113    | Percussive           | Tinkle Bell             |
| 114    | Percussive           | Agogo                   |
| 115    | Percussive           | Steel Drums             |
| 116    | Percussive           | Woodblock               |
| 117    | Percussive           | Taiko Drum              |
| 118    | Percussive           | Melodic Tom             |
| 119    | Percussive           | Synth Drum              |
| 120    | Percussive           | Reverse Cymbal          |
| 121    | Sound Effects        | Guitar Fret Noise       |
| 122    | Sound Effects        | Breath Noise            |
| 123    | Sound Effects        | Seashore                |
| 124    | Sound Effects        | Bird Tweet              |
| 125    | Sound Effects        | Telephone Ring          |
| 126    | Sound Effects        | Helicopter              |
| 127    | Sound Effects        | Applause                |
| 128    | Sound Effects        | Gunshot                 |

## Drum map (channel 10)

| **Note** | **Sound**          |
|----------|--------------------|
| 35       | Acoustic Bass Drum |
| 36       | Bass Drum 1        |
| 37       | Side Stick         |
| 38       | Acoustic Snare     |
| 39       | Hand Clap          |
| 40       | Electric Snare     |
| 41       | Low Floor Tom      |
| 42       | Closed Hi-Hat      |
| 43       | High Floor Tom     |
| 44       | Pedal Hi-Hat       |
| 45       | Low Tom            |
| 46       | Open Hi-Hat        |
| 47       | Low-Mid Tom        |
| 48       | Hi-Mid Tom         |
| 49       | Crash Cymbal 1     |
| 50       | High Tom           |
| 51       | Ride Cymbal 1      |
| 52       | Chinese Cymbal     |
| 53       | Ride Bell          |
| 54       | Tambourine         |
| 55       | Splash Cymbal      |
| 56       | Cowbell            |
| 57       | Crash Cymbal 2     |
| 58       | Vibraslap          |
| 59       | Ride Cymbal 2      |
| 60       | Hi Bongo           |
| 61       | Low Bongo          |
| 62       | Mute Hi Conga      |
| 63       | Open Hi Conga      |
| 64       | Low Conga          |
| 65       | High Timbale       |
| 66       | Low Timbale        |
| 67       | High Agogo         |
| 68       | Low Agogo          |
| 69       | Cabasa             |
| 70       | Maracas            |
| 71       | Short Whistle      |
| 72       | Long Whistle       |
| 73       | Short Guiro        |
| 74       | Long Guiro         |
| 75       | Claves             |
| 76       | Hi Wood Block      |
| 77       | Low Wood Block     |
| 78       | Mute Cuica         |
| 79       | Open Cuica         |
| 80       | Mute Triangle      |
| 81       | Open Triangle      |

## Banks

- Bank 0: General MIDI (above).

- Bank 1: VR.FX Signature (HALO SUBS, CONGA LINE, HALFTIME presets).
  Each VR.FX preset stores a **GM fallback program** (HALO SUBS → 39
  Synth Bass 1; CONGA LINE → drum notes 62–64; HALFTIME brass → 62 Brass
  Section, battery → GM kit) so MIDI exports play sensibly elsewhere.

# Appendix E. Screen mockup index

All screens are approved as interactive mockups on the design canvas
(https://claude.ai/artifact/4FGaWwYj4sMGYqPsqjJPRF). The markup files
are included in PADLAB_handoff.zip under assets/mockups and are the
exact reference for colours, sizes and layout.

| **Mockup file**         | **Screen**                                                     | **Module** |
|-------------------------|----------------------------------------------------------------|------------|
| Start.dc.html           | START screen with power-up, templates, 1989 Mode, recent songs | M13        |
| Main.dc.html            | BUILD (desktop)                                                | M05        |
| Touch.dc.html           | BUILD (Touch Mode, tablet)                                     | M05        |
| Arrange.dc.html         | SONG                                                           | M07        |
| PianoRoll.dc.html       | PIANO GRID (desktop)                                           | M06        |
| PianoRollTouch.dc.html  | PIANO GRID (Touch Mode)                                        | M06        |
| Mixer.dc.html           | CONSOLE                                                        | M08        |
| MixMaster.dc.html       | AutoMix and FINISH                                             | M09        |
| Library.dc.html         | LIBRARY                                                        | M15        |
| Bounce.dc.html          | BOUNCE                                                         | M10        |
| Notes.dc.html           | NOTEBOOK                                                       | M12        |
| Cloud.dc.html           | VAULT                                                          | M11        |
| VRFXDevices.dc.html     | VR.FX device window with original plugin faces                 | M04        |
| HaloSubs.dc.html        | HALO SUBS extras (glide scope)                                 | M16        |
| CongaLine.dc.html       | CONGA LINE extras (drum heads, rhythm picker)                  | M16        |
| Drumline.dc.html        | HALFTIME extras (field, cadences)                              | M16        |
| GMSound.dc.html         | GM Sound panel                                                 | M04        |
| Sampler.dc.html         | Sampler                                                        | M04        |
| Atmospheric.dc.html     | ATMOSPHERIC effect                                             | M08        |
| Reverb.dc.html          | Shared stock-effect template                                   | M08        |
| PitchCorrection.dc.html | Pitch Correction                                               | M16        |
| Vocoder.dc.html         | Vocoder                                                        | M16        |
| FireMap.dc.html         | Printable Akai Fire map                                        | M14        |
| AppIcon.dc.html         | App icon in context                                            | M00        |

# Appendix F. Existing VR.FX plugin faces

These editors are shown unchanged inside PADLAB device windows (same
JUCE editor code via vrfx_core). Update their wordmark to the tile-bar
lockup with a real period in VR.FX.

<img src="media/6fcb7ea20b54d1b2651ddeac3c5b27341a0bf3aa.png"
title="/mnt/user-data/uploads/HALO_SUBS_plugin.png"
style="width:6.25in;height:3.52083in"
alt="/mnt/user-data/uploads/HALO_SUBS_plugin.png" />

**HALO SUBS**

<img src="media/6751661c5fc18c1fb8b2319fcf50362f03014cd3.png"
title="/mnt/user-data/uploads/CONGA_LINE_plugin.png"
style="width:6.25in;height:3.52083in"
alt="/mnt/user-data/uploads/CONGA_LINE_plugin.png" />

**CONGA LINE**

<img src="media/1dd04ddf6a5e6c6066b0d9580b2dbbd907cfef91.png"
title="/mnt/user-data/uploads/HALFTIME_drumline.png"
style="width:6.25in;height:3.52083in"
alt="/mnt/user-data/uploads/HALFTIME_drumline.png" />

**HALFTIME, DRUMLINE mode**

<img src="media/5cb483145c6e77ca510158e4d45d897b10fe26ea.png"
title="/mnt/user-data/uploads/HALFTIME_pit_band.png"
style="width:6.25in;height:3.52083in"
alt="/mnt/user-data/uploads/HALFTIME_pit_band.png" />

**HALFTIME, PIT + BAND mode**
