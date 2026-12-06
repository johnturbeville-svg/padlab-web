# W09 — AutoMix + FINISH

Native spec: M09. Mockup: MixMaster.dc.html. Code: `packages/model/src/automix.ts` (roles, 20 styles),
`apps/web/src/finish/`, `apps/web/src/render.ts` (offline render + loudness match), FINISH chain in
`packages/dsp/src/engine/effects.h` (snapshot v4), loudness meter `packages/engine/src/loudness.ts`.

## Done
- [x] AutoMix: role per track (kick, snare, hats, cymbals, percussion, sub, bass, keys, guitar, strings, brass, pad, lead, vocal, effects);
      20 styles with the mockup's descriptions set level, pan, strip EQ, sends, low cuts, compressors and the kick sidechain pump;
      Intensity scales it; Locked tracks untouched; one undo step; re-running replaces AutoMix's own inserts; RESET MIX restores the original
- [x] FINISH chain in the engine: Tone EQ → Glue Compressor → Warmth → Stereo Width (bass mono below 150 Hz) → gain → true-peak limiter (−1 dBTP)
- [x] Targets: Spotify/YouTube −14, SoundCloud −14 / −1 dBTP, Apple Music −16, Loud/Club −9 LUFS
- [x] ANALYZE & MATCH: renders the song silently, faster than real time, in an OfflineAudioContext with its own engine; measures integrated LUFS
      (BS.1770, checked against reference tones) and true peak; adjusts the gain into the limiter until within 0.4 LU (up to 4 passes)
- [x] A · ORIGINAL / B · MIXED + MASTERED: A plays the pre-AutoMix mix, unmastered, level-matched — a listening aid, not an edit
- [x] Offline rendering is the base for BOUNCE (W10)

## Acceptance
- [x] Lands within ±1 LU of the target after FINISH (Playwright: −14 target → −14.2 LUFS, −1.3 dBTP)
- [x] Locked tracks are untouched; one Ctrl+Z restores the previous mix (Playwright)
- [ ] Each style audibly differs — listen

## Notes
- Matching an 18-bar song took about 20 s (5 renders). Long songs will take longer; the button shows each pass.
- At 1280×720 FINISH scrolls; RUN AUTOMIX is below the style grid.
