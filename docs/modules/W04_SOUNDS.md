# W04 — Instruments and sounds

Native spec: M04 (GM engine, kits, sampler, VR.FX devices). **Changed by decision 8:** acoustic instruments are
recorded samples from free libraries; electronic sounds are modern synthesis. The library is capped at 350 MB.

## Sound sources
| Sound | How it is made | Source / licence |
| ----- | -------------- | ---------------- |
| Grand piano | Samples, 5 velocity layers, every minor third | Salamander Grand Piano V3 — CC BY 3.0 (credit required) |
| Upright piano, strings, brass, harp, mallets, pipe organ | Samples | VSCO 2 Community Edition — CC0 |
| Harpsichord, vibraphone, tubular bells, kalimba, tenor sax, recorder, harmonica, GM percussion | Samples | VCSL — CC0 |
| Kit 1 · Acoustic | Samples, one stereo mic pair, choke on hi-hats | Virtuosity Drums — CC0 (+ VCSL percussion) |
| Kit 3 · Latin | Samples: cajón kick/snare, congas and bongos as toms, shaker/cabasa/tambourine as hats | VCSL — CC0 (+ Virtuosity cymbals) |
| Timpani | Samples; each tuning's pitch found from the audio at build time | VCSL — CC0 |
| Kit 2 · 808 | Drum synthesis | PADLAB |
| Electric pianos, organs, guitars, basses, synth leads/pads/basses/FX and every other GM program | Synth engine (VA, FM, tonewheel + rotary, modeled strings) | PADLAB |
| HALO SUBS, CONGA LINE | Test voices until `vrfx_core` is added | — |

## Done
- [x] `packages/soundlib`: manifest format, sample-name and SFZ mapping (+ tests)
- [x] `pnpm soundlib`: downloads only the needed files, trims, fades, bakes crossfaded sustain loops, levels each
      instrument, encodes Opus, packs ≤ 20 MB files, enforces the 350 MB cap and per-instrument memory caps,
      writes `manifest.json` and `CREDITS.md`
- [x] `pnpm soundlib:audition`: renders a demo WAV of every instrument through the real engine
- [x] Engine sampler: velocity layers, round robins (repeatable per playback), loops, choke groups,
      cubic interpolation, one-shot drums, exact-sample note-off (+ native tests)
- [x] Synth engine: band-limited oscillators, 7-voice unison, ZDF ladder and SVF, FM electric piano,
      tonewheel organ with rotary, Karplus–Strong guitars/basses, 808 kit; presets for all 128 GM programs
      (+ native tests: every program clean and bounded, tuning within 1 %, 12× real time for 16 unison-pad notes)
- [x] App: downloads the song's instruments on first play, keeps them offline (Cache Storage), Sound Check panel

- [x] Timpani via pitch detection (`detectPitch` in a recipe: 32 of 34 tunings found, C#2–F#3)
- [x] Kit 3 · Latin; Kit 4 falls back to Kit 1 until brush recordings exist
- [x] Credits on the VAULT screen (CC BY attribution for the piano, licences, sources, fonts)
- [x] Decoded audio kept in the browser's private storage: opening a song again went from 9.4 s to 2.5 s

## Library today
28 instruments, **56 MB of 350 MB**. Biggest: grand piano 13.6 MB download, 144 MB of memory when loaded.
Memory, not download size, is the limit: only the instruments a song uses are loaded.

## Still to do
- [ ] Check every instrument by ear (`pnpm soundlib:audition`, then sound-library/audition/*.wav)
- [ ] Kit 4 · Brush (no free brush recordings — may need a paid library with an app licence)
- [ ] First load is still ~9 s (download + decode); could start playing once the middle notes are in
- [ ] Guitars and electric basses are modeled — the weakest family; revisit if a good CC0/CC-BY set turns up
