# What John asked for in padlab-web

A checklist to carry over to the browser version in `C:\Dev\PadLab\web` (the one built from the Windows app's own
code). Written 2026-12-13 from docs/PARITY_PLAN.md and the chat. "In C:?" is a first word search of
`C:\Dev\PadLab\src` and `web\apps\padlab\src` on 2026-12-13, not a test: **seen** = the words are there, **not found**
= no trace, **?** = not checked.

Most of the big parity list (docs/PARITY_PLAN.md, answers 1-9) needs no carrying over: the C: version runs the Windows
code, so Windows names, screens and behaviour come with it. This file is the rest.

## 1. Workspace first (2026-12-12, from the Galaxy Z Fold)

| # | Request | In C:? |
|---|---------|--------|
| 1.1 | Buttons hug their words: 32 px tall (36 in Touch Mode), − / + 28 px; controls may go under 44 px ("even if harder to use, that is ok") | ? |
| 1.2 | Touch Mode never makes controls bigger; it only adds the action bar | ? (Touch Mode seen; C: notes say selects become 48 px) |
| 1.3 | BEAT GRID pads shrink with the screen, but less than the − / + buttons; 16 pads fit an open Fold (about 840 x 760) | ? |
| 1.4 | HIDE TOP and HIDE BOTTOM side by side on BEAT GRID, PIANO GRID and SONG; HIDE BOTTOM also folds the bar under the pads, the panels and the app footer | not found (only HIDE PANELS) |
| 1.5 | When the bottom is hidden, the grid grows to fill the space (no blank band) | not found |
| 1.6 | Each BEAT GRID panel (STEP, GROOVE, QUICK EQ, SET ALL, ARP & FX) folds on its own; folded ones sit side by side | ? |
| 1.7 | Folded sections line up side by side everywhere, never stacked (PIANO GRID sections, MIXER EQ / KNOBS / INSERTS) | ? |
| 1.8 | TEMPO / POSITION / KEY / PATTERN readouts ride the top line right of the VR.FX logo and always stay visible | ? |
| 1.9 | SHOWING / PAD ZOOM / LENGTH / RES share one line with KEY / Pattern name / + NEW / COPY | ? |
| 1.10 | E, M, S buttons narrower with a smaller font; less space around the strip's volume knob | ? |
| 1.11 | Labels that change (CLICK ON / OFF) keep their widest width so rows never jump | ? |
| 1.12 | LIVE PADS kit names never overlap on the Fold | ? |
| 1.13 | Readability for older eyes: body 14 px and up, bold labels, shaded plate behind text on busy colours | ? |

## 2. Drums and sounds (2026-12-12 and 13)

| # | Request | In C:? |
|---|---------|--------|
| 2.1 | John's own Kit Samples replace the built-in drums (never shipped with the app: commercial packs) | seen |
| 2.2 | Synthesized drums "as realistically as possible": 27 drum types x 5 choices, picked per track in the sound menu; a drum track sees its own drum's 5 first | not found (the generator is padlab-web tools/drums/make_drums.py, CC0) |
| 2.3 | The 808 choices "buttery clean and pure": no drive, grit or room | not found |
| 2.4 | The sound menu's preview plays exactly the sound the track will play | ? |
| 2.5 | A closed or pedal hat always chokes the open hat, in all cases, on any track, like a real kit | ? (choke seen; all-tracks rule not checked) |
| 2.6 | New songs start the Bass Drum on the punchy kick John liked (padlab-web's Kick 2 · Punch); the recorded acoustic kick sounded hollow | not found |
| 2.7 | The first hit plays the real sound; the sound must not change after the first hit | ? |
| 2.8 | A track that changes sound waits for the new sound to load instead of playing a stand-in | ? |

## 3. FL Studio

| # | Request | In C:? |
|---|---------|--------|
| 3.1 | FL Studio export: every channel is FLEX with the General Midi Library; all drums = Drum Analog Kit; Bass Guitar = a GM bass, and so on for every GM sound | not found ("Drum Analog" absent; FLEX seen) |
| 3.2 | The exported .flp must open cleanly in FL (version tag as ASCII) | ? |
| 3.3 | FL Studio import reads FLEX presets and sample folder names to pick the nearest sound | ? |
| 3.4 | Adopted FL habits (PARITY_PLAN "FL Studio adoptions"): CUT ITSELF, FILL EACH 2 / 4 / 8 STEPS, CLEAR ROW, right-drag erase on one row, Shift+drag duplicate, RANDOMIZE VELOCITY, SPLIT BY TRACK, MAKE UNIQUE, POSITION with MIN:SEC, hints ending in their shortcut, drag an effect to another channel, pop-out MIXER | CUT ITSELF, RANDOMIZE VELOCITY, SPLIT BY TRACK, MAKE UNIQUE, POP OUT: not found; MIN:SEC seen |

## 4. Standing rules

- Names match PADLAB for Windows; never FL Studio's names. The wordmark is `VR.FX` with a real period.
- Chrome and Edge only. Touch first: Dell Latitude 7220, Galaxy Tab S8 Ultra, Galaxy Z Fold.
- Not wanted: FITS HERE / arrangement tips, MELODY STARTER, Smart Play bands, extra guidance beyond "What chord next?"
  (the C: notes list MELODY STARTER and SMARTPLAY as built: ask John before keeping or removing them).
- Akai Fire is set aside; a USB MIDI keyboard is wanted.
- The D: drive is backup only (2026-12-13): never use it. The live Windows source is `C:\Dev\PadLab`.
- Ask John questions one at a time.
