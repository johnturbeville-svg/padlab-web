# W03 — Audio engine & transport

Native spec: M03. Web changes: the whole engine is C++ compiled to WebAssembly and runs in one AudioWorklet;
the UI sends song snapshots and reads status through shared memory.

## Done
- [x] `packages/dsp/src/engine/` — sequencer, transport, mixer and meters in C++ (no allocation after `prepare`)
  - 960 PPQ; Block loop and Song mode (ARRANGE clips, Blocks loop inside longer clips, offsetSteps)
  - Song loop range; Song mode stops at the end when loop is off
  - Swing (odd steps + swing% × half a step), Human Feel (±human% × 20 ms, velocity ±human% × 0.15 × 127/100),
    chance and ratchet — all seeded per note from the track id and timeline position, so playback and BOUNCE match
  - Nudge ±50 ms; 80 ms look-ahead queue; triggers split the render at the exact sample
  - Metronome (accent on beat 1) and a one-bar count-in reported as 4-3-2-1
  - Tempo changes keep the playhead in place
  - Per track: quick EQ low cut / high cut, fader, constant-power pan; mute/solo (solo wins)
  - Meters: per-track peak + RMS; master peak, RMS, true peak (4× oversampled), EBU R128 momentary,
    short-term and gated integrated loudness
  - Safety limiter at −1 dBFS on the master until the FINISH chain (W09)
  - **Test voices** (`voices.h`) so it can be heard — replaced by real instruments in W04
- [x] Snapshot format shared by `packages/engine/src/snapshot.ts` and `snapshot.h`; a TypeScript-written fixture
      is parsed by the C++ tests, so the two sides cannot drift apart
- [x] Worklet + bridge: snapshot on every song change (one per frame during drags), transport commands,
      status via SharedArrayBuffer (message fallback without isolation)
- [x] App: PLAY / STOP / Space, BLOCK ↔ SONG, CLICK, COUNT-IN, POSITION (bar.beat.step or COUNT 4…1),
      BLOCK picker; transport check panel on BUILD with four real tracks and the meters
- [x] `build.mjs` uses Emscripten, or Zig's clang as a local fallback (`pip install ziglang`)

## Acceptance
- [x] A 16-step kick pattern at 140 BPM is sample-accurate against the reference timing (native test)
- [x] Swing 50 % and Human Feel give the expected offsets and are repeatable (native test)
- [x] LUFS reads within ±0.5 LU of a calibrated reference tone; true peak catches inter-sample peaks (native test)
- [ ] No dropouts at 128-sample buffers with 12 tracks on the Win11 desktop (check on the device; the
      engine renders about 70× faster than real time in Node with the fixture song)

Run: `pnpm test` (TypeScript, writes the fixture) then `pnpm --filter @padlab/dsp test:native`.

## Snapshot layout (32-bit little-endian words)

Version 2 (W07) has a 12-word header (adds nAudioClips, nAutoLanes, nAutoPoints) and appends audio clips (12 words),
automation lanes (4) and points (2) after the events — see `snapshot.h`. The table below is the version 1 core.
| Part | Words | Fields |
| ---- | ----- | ------ |
| Header | 8 | magic `PDSN`, version 1, bpm (f32), beatsPerBar, nTracks, nBlocks, nClips, nEvents |
| Track | 16 each | kind, flags (audible, swingOn, humanOn, lowCutOn, highCutOn, pitched), gain, pan, swing, human, lowCutHz, highCutHz, stepNote, seed, program, 5 reserved |
| Block | 4 each | lengthSteps, stepsPerBeat, firstEvent, eventCount |
| Clip | 4 each | blockIndex, startBar, lengthBars, offsetSteps |
| Event | 8 each | track, tick, durTicks, pitch, vel, chance, ratchet \| isStep<<8, nudgeMs (i32) — sorted by tick per Block |

Change both sides together and bump the version if the layout changes.

## Later
- Sends, returns and inserts — W08. FINISH chain — W09. Re-voiced Blocks (per-Block instrument) — W04.
- Replace message-based commands with a SharedArrayBuffer ring if command latency becomes noticeable.
