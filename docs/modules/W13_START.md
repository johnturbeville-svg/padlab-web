# W13 — START screen, power-up and the installable app

Native spec: M13. Mockups: Start.dc.html, AppIcon.dc.html. Code: `apps/web/src/start/`, `packages/model/src/templates.ts`,
`packages/model/src/midi.ts`, `apps/web/server/sw-plugin.ts` (writes dist/sw.js), `apps/web/public/manifest.webmanifest`.

## Done
- [x] Power-up (~2 s): chrome nameplate drops in, a glint crosses the VR.FX man, 32 pads chase diagonally in track colours.
      Tap or any key skips it; skipped entirely when Windows "reduce animations" is on
- [x] START at launch (can be turned off on START); the PADLAB nameplate in the header goes back to START
- [x] NEW SONG from a template: 20 Styles (one per AutoMix style: tempo, kit and AutoMix style, plus a one-bar starter beat),
      6 Moods (Late Night, Sunday Morning, Stadium, Rainy Drive, Sunrise Run, Campfire — also set the key), and
      **1989 Mode** (16 General MIDI tracks, no effects, green LCD skin, Patterns called Parts)
- [x] OPEN A SONG…, OPEN FROM CLOUD (VAULT), IMPORT MIDI…, DEMO SONG (Late Night Demo, laid out in SONG)
- [x] MIDI import: channel 10 → kit tracks (one per drum piece, as steps), other channels → GM tracks with their program;
      cut into 4-bar Patterns, repeats share one Pattern, laid out in SONG; tempo and time signature from the file
- [x] Crash recovery (CONTINUE THIS SONG) and recent songs as album tiles on START
- [x] Installable app: manifest with 192/512 and maskable icons, standalone window, opens .padlab files when installed
      ("Open with PADLAB" on Windows)
- [x] Offline: the service worker caches the app, engine and fonts (the sound library keeps its own cache); a new version waits
      until you tap UPDATE NOW, which autosaves first. Checks for updates every hour
- [x] INSTALL PADLAB button on START when the browser offers it

## Acceptance
- [x] Launch → power-up → START in under 3 s; skip works; reduce-animations skips it (Playwright)
- [x] Each template opens with its tempo, kit and AutoMix style set (unit test for all 26; Playwright for Hip-Hop/Trap)
- [x] 1989 Mode: 16 tracks, PART label, green LCD skin (Playwright)
- [x] MIDI import (unit tests + Playwright); manifest and service worker cache the wasm engine and the app page (Playwright)
- [ ] Install on the Latitude and the Tab S8 and open offline — device check for John

## Later
- FL Studio (.flp) and Cakewalk (.WRK) import (W16); demo songs beyond the one built in
