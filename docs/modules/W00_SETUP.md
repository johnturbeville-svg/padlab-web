# W00 — Project setup

Goal: an empty PADLAB.Web that builds, tests and deploys, with the WebAssembly sound code compiling from the
same `vrfx_core` source as the native app.

## Already done in the starter

- [x] pnpm workspace with `apps/web` and `packages/{model,engine,dsp,ui-kit}`
- [x] Vite + React + TypeScript (strict); ESLint, Prettier, Vitest, Playwright config
- [x] COOP/COEP isolation headers on the dev and preview servers and in `apps/web/public/_headers`
- [x] `packages/dsp`: CMake + Emscripten build of a standalone `padlab_dsp.wasm` with a C API
- [x] `packages/engine`: AudioWorklet that loads the WebAssembly; fallback tone if it is missing
- [x] Design tokens from the native Design System chapter; Michroma and Inter self-hosted as woff2
- [x] Unit tests for the chord typer and Force to Key acceptance cases (7 passing)
- [x] CI workflow: lint, typecheck, unit tests, DSP + web build, Playwright in Chrome and Edge, deploy job

## Still to do (in order)

1. Add `vrfx_core` as a submodule at `vendor/vrfx_core`.
   **On hold (John 2026-12-12):** padlab-web is a public repository and stays public for now, so the VR.FX source
   (`modules/vrfx_core`, plain C++ engines, ~4,800 lines) is not copied in. HALO SUBS / CONGA LINE keep their stand-ins.
2. **Spike:** split HALO SUBS's DSP into the `vrfx_dsp::Device` interface (`packages/dsp/include/vrfx_dsp/device.h`)
   inside `vrfx_core`, using only `juce_core`/`juce_dsp` or small stand-ins. The native VST3 must still build.
3. Point `packages/dsp/CMakeLists.txt` at those sources (the `PADLAB_USE_VRFX_CORE` block), build with
   `PADLAB_USE_VRFX_CORE=1 pnpm build:dsp`, and have the engine's HALO SUBS track call it instead of the W03 test voice.
4. Write a null test: render the same HALO SUBS note natively and from the WebAssembly build; they must match
   within rounding. Record the result in CLAUDE.md.
5. Decide the W03 worklet approach (manual instantiation, as now, or Emscripten's audio-worklet mode) and record it.
6. Create the Cloudflare Pages project `padlab-web`, add the `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`
   repository secrets, push to `main`, and check `crossOriginIsolated` is true on the live site.

## Acceptance

- [ ] `pnpm dev` opens the app; `pnpm build` produces a static site with no errors.
- [ ] `crossOriginIsolated` is true on the dev server and on the deployed site (ISOLATED reads YES).
- [ ] A HALO SUBS note from the WebAssembly build (ENGINE reads WASM) plays in Chrome and Edge on the Win11
      desktop, the Dell Latitude 7220 and the Galaxy Tab S8 Ultra.
- [ ] The same note from the native plugin and the web build matches within rounding (null test).
- [ ] CI is green on a clean clone.
