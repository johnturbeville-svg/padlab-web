# W17 — PADLAB for Android (APK)

Native spec: platform table in chapter 5 ("Android, phase 2"). Code: `apps/android/` (Kotlin shell),
`apps/web/src/platform.ts` (the web half of the bridge), `.github/workflows/android.yml` (build + release).

## What it is
An installable Android app for the Galaxy Tab S8 Ultra that runs the **same PADLAB.Web build** — every screen, the C++
engine as WebAssembly in an AudioWorklet, and the whole sound library — bundled inside the APK. No hosting, no
internet: it works offline from the first launch. Songs are the same `.padlab` files as Windows and the web.

Chosen over a full JUCE rebuild for Android (the native blueprint's phase 2) so the tablet gets every finished module now;
a JUCE Android app can still come later and would open the same songs.

## How it works
- `AppAssetServer.kt` serves `assets/www/` (the web `dist/`, minus `sw.js`) at **https://appassets.androidplatform.net/**
  with the same COOP/COEP headers as Cloudflare Pages, so the page is cross-origin isolated, and `assets/www/sounds/`
  (manifest + Opus packs, stored uncompressed) at `/sounds/`.
- `PadlabBridge.kt` is `window.PadlabAndroid`: `saveBegin / saveChunk / saveEnd` (base64 chunks → Android's
  **Save to…** picker, one at a time; result as a `padlab-saved` event), `print` (NOTEBOOK → Android print / Save as PDF),
  `version`.
- `platform.ts` turns every `<a download href="blob:…">` (SAVE, Ctrl+S, BOUNCE, NOTEBOOK exports) into a bridge save,
  and makes `hasFilePicker / hasSavePicker` false in the APK so Open and Save always use Android's pickers.
- **Open with PADLAB**: `.padlab` files from Files, Drive or email arrive as a VIEW intent; the shell serves the file
  once at `/__padlab/launch` and fires `padlab-launch`.
- Immersive full screen, screen kept awake, padding for the camera notch, Back = Esc then "press again to leave".
- No service worker and no INSTALL button in the APK (it's already installed).

## Build
CI does it: `.github/workflows/android.yml` runs on pushes to `main` and `android/**`, builds the engine, the web app and
the sound library (cached), then `gradle assembleRelease` in `apps/android`, and publishes a GitHub release
`android-v1.0.<run>` with `PADLAB-1.0.<run>.apk` (main = latest release; branches = pre-release).

Locally (Android Studio or the SDK installed): `pnpm build && pnpm soundlib`, then `cd apps/android && gradle assembleRelease`.
`bundlePadlab` copies `apps/web/dist` and `sound-library/` into the APK and warns if the wasm or packs are missing.

**Signing:** `apps/android/keystore/padlab-sideload.keystore` (password `android`) is a sideload key kept in the repo so
every build installs over the last one and keeps the songs on the tablet. It is not for the Play Store: for that, create
a private upload key and pass it with `PADLAB_KEYSTORE`, `PADLAB_KEYSTORE_PASSWORD`, `PADLAB_KEY_ALIAS`,
`PADLAB_KEY_PASSWORD` (repository secrets).

## Install on the tablet
Open https://github.com/johnturbeville-svg/padlab-web/releases in Chrome on the Tab S8 Ultra, tap the newest
`PADLAB-….apk`, then Open. The first time, allow "Install unknown apps" for Chrome. Later versions install over it.

## Done
- [x] APK bundles the app, the wasm engine and all 28 library instruments (≈ 62 MB)
- [x] Cross-origin isolated, engine runs as WASM, sound library served from the APK (checked in Chrome against a copy
      of the shell's file server with the same headers)
- [x] SAVE / Ctrl+S, BOUNCE (WAV + MP3, queued), NOTEBOOK print go through the bridge (Playwright script, fake bridge)
- [x] Open with PADLAB opens a launched `.padlab`
- [x] Unit tests for the bridge's chunking and cancel (`apps/web/src/platform.test.ts`)
- [x] VAULT explains that Google Drive isn't in the Android app yet

## Acceptance (device checks for John)
- [ ] Installs on the Tab S8 Ultra; power-up and START appear full screen; header clear of the camera notch
- [ ] PLAY sounds right with no dropouts; pads respond to touch; S Pen taps work as touches
- [ ] SAVE → Save to… → Files; reopen it with OPEN A SONG… and from the Files app (Open with PADLAB)
- [ ] BOUNCE WAV + MP3 saved; NOTEBOOK PRINT / PDF opens Android's print dialog
- [ ] A newer APK installs over the old one and the autosaved song is still there

## Later
- Google Drive in the APK: sign in through a Chrome Custom Tab once PADLAB.Web is hosted (the token exchange needs the
  Pages Function), then OneDrive, Dropbox, Box
- Akai Fire over USB-C (W14): Android's MIDI API through the bridge, or Web MIDI if the WebView offers it
- Lower latency: an Oboe (AAudio) output path for the native engine
- S Pen pressure → velocity
- Play Store: private upload key, privacy page, store listing
