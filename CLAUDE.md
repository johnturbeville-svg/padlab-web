# PADLAB.Web — instructions for Claude Code

PADLAB.Web is the browser version of **PADLAB by VR.FX**, a pad sequencer and lightweight DAW. It runs in
**Chrome and Edge only** on Windows 11, Android tablets and desktops. Product owner: John.

## Read first

1. `docs/PADLAB_Web_Blueprint.md` — the web blueprint (decisions, module plan W00–W16, engine, storage).
   If it is missing, ask John to export it from the Claude Doc as Markdown into `docs/`.
2. `docs/native/PADLAB_Development_Blueprint.md` — the native blueprint. **Everything in it applies unless the
   web blueprint says otherwise**: names, screens, look, data model, AutoMix table, shortcuts.
3. `docs/modules/W0X_*.md` — the module you are working on.

Start each session with: "Read CLAUDE.md and docs/modules/W0X_….md, then implement it step by step. Build and
test after each step." Report the acceptance checklist results when a module is done.

## Decisions (all settled — do not reopen)

| #   | Decision                                                                                                                                                                                                                                                                               |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | React 18 + TypeScript (strict), Vite                                                                                                                                                                                                                                                   |
| 2   | Chrome and Edge only. No Safari or Firefox work                                                                                                                                                                                                                                        |
| 3   | VR.FX sound code is `vrfx_core` C++ compiled to WebAssembly and run in an AudioWorklet. **Never rewrite VR.FX DSP in TypeScript**                                                                                                                                                      |
| 4   | Same `.padlab` format as native. A VST3 track gets a built-in stand-in on the web, and its original instrument reference + state are kept untouched in `originalInstrument` so the song returns to Windows intact                                                                      |
| 5   | Cloudflare Pages, with one Pages Function only for the Google Drive token exchange. COOP/COEP headers in `apps/web/public/_headers`                                                                                                                                                    |
| 6   | John uses it first; it may go public later — don't block that (privacy page, domain, Google review later)                                                                                                                                                                              |
| 7   | VAULT: Google Drive first (`drive.file` scope only), then OneDrive, Dropbox, Box                                                                                                                                                                                                       |
| —   | Akai Fire (W14) is set aside. A USB MIDI keyboard (Web MIDI) is wanted — docs/PARITY_PLAN.md batch 4                                                                                                                                                                                   |
| 8   | Sound must be modern and realistic: acoustic instruments are **samples** from free CC0/CC-BY libraries (built by `pnpm soundlib`, ≤ 350 MB total, downloaded on first use); electronic sounds come from the synth engine. Never add a sample source that isn't CC0/CC-BY/public domain |

## Golden rules

- **Names match PADLAB for Windows** (John 2026-12-11): BEAT GRID, SONG, PIANO GRID, MIXER, FINISH, SOUNDS, EXPORT,
  NOTES, CLOUD, LIVE PADS; Pattern, Marker, Hearted (♥), Re-voice. Never FL Studio's names. Code ids stay (`build`,
  `console`, `vault`…) and the song file keeps its field names (`blocks`, `blockId`, `arrange`) — rename UI words only.
  The plan for matching Windows feature by feature is `docs/PARITY_PLAN.md`; the live Windows source is `C:\Dev\PadLab` (never the D: drive: backup only, John 2026-12-13); John's requests to carry to its own browser version are in `docs/JOHN_REQUESTS.md`. The wordmark is always `VR.FX` with a real period.
- **Readability ("older eyes"), non-negotiable:** body ≥ 14 px, labels 15–18 px bold, readouts 20–30 px bold,
  text on chrome/gradients/busy colours sits on a shaded plate, contrast ≥ 4.5:1,
  secondary text never dimmer than `#C4C8CE`. Use the tokens in `packages/ui-kit/src/tokens.css`.
- **Workspace first** (John 2026-12-12): buttons hug their words (`--touch` 32 px, 36 in Touch Mode; − / + `--small`
  28 px), every control ≥ 24 px; BEAT GRID pads shrink with the screen but stay bigger than the − / + buttons. Touch Mode
  adds the action bar, never bigger controls. BEAT GRID, PIANO GRID and SONG all have HIDE TOP + HIDE BOTTOM side by side
  (`useFolds` / `FoldButtons` in apps/web/src/folds.tsx; HIDE BOTTOM takes the app footer too); other fold buttons sit
  side by side as well (each BEAT GRID panel's ▾ title / ▸ button, PIANO GRID sections, MIXER EQ / KNOBS / INSERTS).
  The TEMPO / POSITION / KEY / PATTERN readouts always ride the top line beside the logo (they slide sideways on a phone); labels that change (CLICK ON / OFF) keep their widest width so rows never jump.
- **Touch first:** everything must work by touch alone on the Dell Latitude 7220 (1280×720 CSS px at 150 %),
  the Galaxy Tab S8 Ultra and a folding phone (Galaxy Z Fold, about 840×760 open).
- **Audio thread:** inside the worklet's `process()` and the C++ `process()`: no allocation, no locks, no I/O,
  no `postMessage` per block. Memory in the WebAssembly module never grows.
- **Repeatable sound:** 960 PPQ; Swing and Human Feel are seeded per note exactly as on native, so playback,
  BOUNCE and the Windows app sound the same.
- **Song format:** never rename or drop song.json fields; unknown fields must survive a load/save round trip.
- Every user action is undoable and saved in the song: change the song only through `store.edit(label, recipe)`
  (labels are plain English, e.g. "Set velocity 100 on all tracks"); wrap drags in `store.begin()`/`store.commit()`.
- Help text goes in `data-hint` (shown in the hint bar). Unit-test non-UI logic.
- Self-host everything (fonts, scripts, wasm): the isolation headers block cross-origin assets.

## Commands

| Command                                 | What it does                                                                                                    |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `pnpm install`                          | Install everything (Node 22, pnpm 9)                                                                            |
| `pnpm dev`                              | Dev server at http://localhost:5173 with isolation headers                                                      |
| `pnpm build:dsp`                        | Build `padlab_dsp.wasm` with Emscripten → `apps/web/public/dsp/` (skips with a warning if `emcmake` is missing) |
| `pnpm build`                            | DSP + web build → `apps/web/dist`                                                                               |
| `pnpm preview`                          | Serve the production build at http://localhost:4173                                                             |
| `pnpm test`                             | Vitest unit tests                                                                                               |
| `pnpm typecheck` / `pnpm lint`          | TypeScript and ESLint                                                                                           |
| `pnpm e2e`                              | Playwright smoke tests in Chrome and Edge (needs `pnpm build` first)                                            |
| `pnpm --filter @padlab/dsp test:native` | C++ engine tests: timing, swing, Human Feel, LUFS, sampler, synth                                               |
| `pnpm --filter @padlab/web test`        | Tests for the Google sign-in Pages Function                                                                     |
| `pnpm soundlib [id …]`                  | Build the sound library into `sound-library/` (needs git, ffmpeg, python3 + numpy/scipy); `--plan` previews    |
| `pnpm soundlib:audition [id …]`         | Render demo WAVs of library instruments through the engine                                                      |
| `PADLAB_USE_VRFX_CORE=1 pnpm build:dsp` | Build with the VR.FX devices from `vendor/vrfx_core`                                                            |

## Layout

```
apps/web/            Vite + React app (screens, PWA); server/ + functions/ = the Google sign-in Pages Function
packages/model/      song types, SongStore + undo, .padlab read/write, autosave, chord typer, Force to Key (+ tests)
packages/engine/     AudioWorklet processor + main-thread bridge
packages/dsp/        CMake/Emscripten build → padlab_dsp.wasm; vrfx_dsp interface
packages/soundlib/    sound library manifest types, sample-name / SFZ mapping
tools/soundlib/       library build (recipes.ts = what's in it) and audition renderer
tools/drums/          PADLAB drums: make_drums.py synthesizes 27 drum types x 5 choices (CC0, no recordings)
sound-library/        built library (manifest.json, CREDITS.md, *.pack), served at /sounds/ in dev
packages/ui-kit/     design tokens + ChromeBar, Nameplate, LcdReadout, ChromeButton, GlossPanel
vendor/vrfx_core/    git submodule (same repo as the native app) — add in W00
assets/              brand art, app icon, source fonts + OFL licences
docs/                blueprints, kickoff brief, module specs
tests/e2e/           Playwright
```

## Engine contract

`padlab_dsp.wasm` is a standalone module (no JS glue, no imports). The worklet instantiates it from bytes in
`processorOptions`, copies song snapshots into `pd_snapshot_buffer()` and calls `pd_load_snapshot(bytes)`;
transport is `pd_play / pd_stop / pd_set_block / pd_set_loop / pd_set_metronome`; FINISH listening checks `pd_set_monitor(flags)` (1 mono, 2 small speaker, 4 mix only; live only); live pads use
`pd_note_on(track, pitch, vel)` and Note Repeat / ARP `pd_repeat_pitch / pd_repeat_start / pd_repeat_stop` (8 engine-timed slots; fired notes in the status ring at `ST.live`); audio comes from `pd_process(frames)` and status (playhead, meters) from
`pd_status()` — layout in `engine.h` (StatusIndex) and `protocol.ts` (ST). The snapshot layout (v2: + audio clips, automation) is in
packages/dsp/src/engine/snapshot.h (v3 console + inserts, v4 FINISH chain (flags 1 on, 2 EQ, 4 glue, 8 warmth, 16 width, 32 limiter, 64 MULTIBAND, 128 SOFT CLIP), v5 clips in ticks + send / master automation, v6 user buses 1–8 (owner 66 + k, route 2 + k), insert MIX, MONO BASS, mid SWEEP); change `snapshot.ts` and `snapshot.h` together.
MIXER: strip keys `track:<id>` / `return:A|B` / `drums` / `bus:<id>` / `master` (`insertsOf`, `stripName` in packages/model/src/console.ts); bus peaks in status are 0 drums, 1–2 returns, 3 + k user bus k; the master's left / right output feeds `engine.analysers` for the MASTER METER. POP OUT draws the MIXER into a second window through a React portal (apps/web/src/console/popout.tsx), so it shares the store, Undo and the engine.
SONG recording: the `padlab-recorder` processor (same worklet module) copies its input into a shared ring stamped with the song tick; `apps/web/src/arrange/recorder.ts` drains it and writes takes.
Track words 18–23 = EDIT SOUND (tune, attack+1, decay scale, sustain+1, release+1, glide+1; 0 = the sound's own). Track flags (snapshot word): 1 audible, 2 swing, 4 human, 8 low cut, 16 high cut, 32 pitched, 64 CUT ITSELF (a new note fades the track's earlier voices; `cutsItself` in packages/model/src/families.ts). New songs = the 16-track Windows starter, except the Bass Drum plays PADLAB's Kick 2 · Punch (John 2026-12-13); `regroup` (same file) keeps John's track order and family colours inside the edit that adds a track or changes a sound.
FREEZE: an event with flag bit 9 plays audio clip `pitch` (a Pattern render); audio clips with flag bit 1 are those renders and never start from the song timeline. Track kinds: 20 = library sampler (program = engine slot), 21 = synth (program = GM program), 22 = 808 kit, 0–12 = test voices (still used for HALO SUBS / CONGA LINE until `vrfx_core`). Library instruments load through `pd_alloc / pd_set_sample / pd_load_instrument` (layout in `sampler.h`).
Kit Samples (apps/web/src/kitSamples.ts): John's own drums (a folder, or files on a tablet; GM-numbered names or one-shots like `Kick_001.wav`) are copied into the browser's origin private file system and become `user-kit-N` sampler instruments that `resolverFor` picks before the library — they replace the built-in drums, new songs' default kick (`STARTER_KICK`) included. Never ship them (commercial packs). Project exports (packages/engine/src/projectExport.ts) all start from `placements()` / `exportSong()`; the Ableton writer fills `alsTemplate.ts` (regenerate with tools/als/make_template.py); the FL Studio writer makes every channel FLEX with a "General Midi Library" preset (drums Drum Analog Kit, GM tracks their GM preset, `GM_FLEX`) from `flexTemplate.ts` (regenerate with tools/flp/make_flex_template.py over FL projects that use those presets). Its version text (event 199) is ASCII.

## Module status

| Module                                      | Status                                                                                                                                                                     |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| W00 Project setup                           | Built — vrfx_core held back: this repo is public and John keeps it so for now (2026-12-12), so the VR.FX source stays out; device checks open (docs/modules/W00_SETUP.md)  |
| W01 Design system & UI shell                | Built — device checks pending (docs/modules/W01_SHELL.md)                                                                                                                  |
| W02 Song model, file format, Undo, autosave | Built (docs/modules/W02_MODEL.md)                                                                                                                                          |
| W03 Audio engine & transport                | Built — desktop dropout test pending (docs/modules/W03_ENGINE.md)                                                                                                          |
| W04 Instruments                             | Built — 28 library instruments + 135 PADLAB drums (27 types x 5, synthesized; the 808s pure) + synth for every GM program; starter song, families, sound picker audition, icons, CUT ITSELF (PARITY_PLAN batch 5); by-ear check pending  |
| W05 BUILD                                   | Rebuilt to the Windows BEAT GRID (PARITY_PLAN batch 1) — device checks pending (docs/modules/W05_BUILD.md)                                                                 |
| W06 PIANO GRID                              | Rebuilt to the Windows PIANO GRID (PARITY_PLAN batch 1) — device checks pending (docs/modules/W06_PIANO_GRID.md)                                                           |
| W07 SONG                                    | Rebuilt to the Windows SONG (PARITY_PLAN batch 2) incl. takes — listen + mic check pending (docs/modules/W07_ARRANGE.md)                                                   |
| W08 CONSOLE                                 | Rebuilt to the Windows MIXER (PARITY_PLAN batch 3) incl. buses, snapshots, MONO BASS, pop-out — listen check pending (docs/modules/W08_CONSOLE.md)                         |
| W09 FINISH                                  | Built + FINISH pro (MULTIBAND, SOFT CLIP, Podcast / CD targets, MONO CHECK, SMALL SPEAKER, MIX ONLY; batch 7) — listen check pending                                       |
| W10 BOUNCE                                  | Built — MP3, WAV, FLAC, AIFF, stems; MIDI / FL Studio (FLEX channels) / REAPER / Ableton / DAWproject (batches 6, 8); .flp opens in FL, sound check pending; .als unopened |
| W11 VAULT                                   | Built — Google Drive needs John's client ID; device checks pending (docs/modules/W11_VAULT.md)                                                                             |
| W12 NOTEBOOK + song key                     | Built + songwriting desk (lyrics with chords, IDEAS, stats, formatted notes, lyric sheet PDF; batch 7)                                                                     |
| W13 START + install                         | Built — PROJECTS / + NEW PROJECT, pins, where you left off, My Templates, Time Machine, FILE menu + importers (batch 6); install/offline device check pending              |
| W15 LIBRARY + hearts                        | Built (docs/modules/W15_LIBRARY.md)                                                                                                                                        |
| W14 LIVE PADS + MIDI                        | LIVE PADS, PC keyboard, USB MIDI (Web MIDI), Note Repeat / ARP, recording into Patterns, CAPTURE (PARITY_PLAN batch 4); Akai Fire set aside                                |
| W16 Later features                          | Not scheduled                                                                                                                                                              |

## Reference

Prototype 0.1 (all nine screens, plain JS): https://claude.ai/artifact/C1j3kLzCfEyExwEbeeh8km — use it for layouts
and behaviour, not as code to copy.
