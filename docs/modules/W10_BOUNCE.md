# W10 — BOUNCE

Native spec: M10. Mockup: Bounce.dc.html. Code: `apps/web/src/bounce/`, `apps/web/src/render.ts` (offline render with
progress and cancel), `packages/engine/src/encode.ts` (WAV, MP3, dither, ID3, WAV INFO).

## Done
- [x] What: Whole Song or Loop Range (set in SONG); Full Mix. With no song yet, the current Pattern plays twice
- [x] WAV 16-bit (TPDF dither), 24-bit, 32-bit float at 44.1 / 48 / 96 kHz; MP3 320 (and 256–128) at 44.1 / 48 kHz, dithered to 16-bit first
- [x] Rendered at the file's own sample rate (one render per rate), faster than real time, with progress and CANCEL
- [x] Mastering: FINISH chain to Spotify/YouTube, SoundCloud, Apple Music, Loud/Club, or No mastering; reuses FINISH's match when the
      target is the same, otherwise matches first
- [x] File name from the song title; MP3 ID3v2.3 tags: title, artist, key, BPM, software, cover art (cover.png in the song);
      WAV LIST/INFO title, artist, software
- [x] Quick presets: Share, CD Quality, SoundCloud, Hi-Res; settings remembered in the song (`bounce.lastSettings`)
- [x] Saves to this device (Downloads); links stay on screen to save again
- [x] MP3 encoder (LAME port, LGPL-3.0) loads as its own file only when an MP3 is made, so it can be swapped independently

## Acceptance
- [x] A bounced WAV nulls against a block-by-block render of the same engine — exactly what the live AudioWorklet does — to within
      24-bit rounding (Playwright, synth-only song with Human Feel on). A capture from real speakers is still worth doing once by ear
- [x] MP3 320 opens with correct tags: ffprobe reads 320 kbps, title, artist, TKEY Am, TBPM 120
- [x] Mastered bounce checked independently: ffmpeg's EBU R128 meter reads −14.0 LUFS integrated, −1.4 dBTP (target −14, ceiling −1)

## Later (W11 / W16)
- Save to VAULT (Google Drive) — W11
- FLAC, AIFF, OGG, M4A, MKV pad video, MIDI, FL Studio, DAWproject, stems, Each Pattern, 88.2/192 kHz — W16
