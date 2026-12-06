# W08 — CONSOLE + effects

Native spec: M08. Mockups: Mixer.dc.html (strips), Reverb.dc.html (shared effect panel), Atmospheric.dc.html.
Code: `apps/web/src/console/`, effect definitions and presets in `packages/engine/src/effects.ts`,
DSP in `packages/dsp/src/engine/effects.h` and the mixer in `engine.cpp` (snapshot v3).

## Done
- [x] Header: CLEAR ALL MUTES (n) / NO MUTES, CLEAR SOLOS, DISABLE ALL FX (bypasses every insert and Quick EQ; sends stay), FADERS TO 0 dB,
      SNAPSHOT A / B (switching keeps the mix you leave and recalls the other) — all undoable
- [x] One strip per track, named and coloured like the track: LC/HC, HIGH/MID/LOW (±12 dB), PAN, SEND A, SEND B, insert list
      (bypassed shown struck through), SC badge, M / S / ● arm, long-throw fader (mockup law, 0 dB mark), 16-LED meter, dB readout, routing
- [x] DRUMS BUS (kit pieces and GM Percussion by default; tap the route button to change), RETURN A (reverb), RETURN B (tempo delay), wider MASTER
      (HIGH, LOW, WIDTH, BAL, inserts)
- [x] Effects with 20–24 presets each and a heart: EQ, Compressor (+ sidechain), Limiter (look-ahead), Reverb (8-line FDN), Delay (tempo-synced,
      ping-pong), Sidechain Ducker, Saturator, Filter (LP/HP/BP + LFO), ATMOSPHERIC (VR.FX: float, drift, orbit, air sweep, shimmer, wah; lows stay mono)
- [x] Shared effect panel: rack ears, PADLAB Stock / VR.FX plate, preset bar ◂ ▸ ♥, live display, quick choices, knobs, power, sidechain key, REMOVE
- [x] Short screens (1280×720): SHOW FADERS / FULL STRIP so faders keep a usable throw
- [x] Engine tests: reverb tail, delay echoes on time, compressor + bypass, ducker on another track's kick, drums bus fader, EQ +12 dB, width 0 = mono, every effect stable
- [x] Playwright: strips follow track names; add effect → preset → heart → Disable All FX → undo; snapshots A/B; return panels

## Acceptance
- [x] Every track appears on CONSOLE with its name/colour; renaming a track updates the strip
- [x] Disable All FX bypasses every insert and is undoable
- [x] Each v1 effect has 20+ presets and a heart
- [ ] Listen: presets sound right on your material

## Fixed along the way
- Wasm memory growth (loading big effects, instruments or audio) left the worklet reading stale buffers: playback looked frozen. Views now refresh whenever memory grows.

## Not yet
- GLITCHBOX and other VR.FX plugins need `vrfx_core`. VST3 inserts from Windows songs are kept and shown, but can't run in the browser.
- Automation of sends and effect knobs; remaining stock effects (Chorus, Flanger, Phaser, Bitcrusher, Transient Shaper, Pitch Correction, Vocoder) are W16.
