# PADLAB.Web by VR.FX

Pad sequencer and lightweight DAW in the browser — Chrome and Edge on Windows 11, Android tablets and desktops.

## First-time setup (Windows 11)

1. Install **Node.js 22 LTS** from nodejs.org, then in a terminal: `npm install -g pnpm@9`
2. Install **Git**, and **CMake** (or the Visual Studio C++ tools, which include it).
3. Install the **Emscripten SDK** (for the VR.FX sound code):
   ```
   git clone https://github.com/emscripten-core/emsdk.git C:\emsdk
   cd C:\emsdk
   emsdk install latest
   emsdk activate latest --permanent
   ```
   Open a new terminal afterwards so `emcmake` is on the PATH.
4. In this folder:
   ```
   git init
   git submodule add <your vrfx_core repo URL> vendor/vrfx_core
   pnpm install
   pnpm build:dsp
   pnpm dev
   ```
5. Open http://localhost:5173 in Chrome or Edge. ISOLATED should read YES, and ENGINE should read WASM after you
   press PLAY.

Quick alternative while you set up Emscripten: `pip install ziglang`, then `pnpm build:dsp` builds the engine with Zig.
Without either, the app still opens but ENGINE reads FALLBACK and there is no sound.

5b. Press **PLAY** (or Space). The BUILD screen's transport check has four real tracks to tap in a beat.

## Sound library

Unzip `padlab-sound-library.zip` into this folder (it creates `sound-library/`), or build it yourself with
`pnpm soundlib` (needs git and ffmpeg: `winget install Gyan.FFmpeg`). The dev server serves it at `/sounds/`.
For the live site, upload `sound-library/` to its own Cloudflare Pages project (or R2) and set `VITE_SOUNDS_URL`.

## Android app

PADLAB for Android is the same app bundled into an APK (`apps/android`, docs/modules/W17_ANDROID.md). Every push to
`main` builds one: on the tablet, open this repository's **Releases** page in Chrome and install the newest
`PADLAB-….apk`.

## Working with Claude Code

Open this folder in Claude Code and start with:
"Read CLAUDE.md and docs/modules/W00_SETUP.md, then finish W00 step by step. Build and test after each step."

## Hosting

Cloudflare Pages, project `padlab-web`. The CI workflow builds on GitHub and deploys `main` once the repository
secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` are set.

Fonts: Michroma and Inter, SIL Open Font License (see `assets/fonts/`).
