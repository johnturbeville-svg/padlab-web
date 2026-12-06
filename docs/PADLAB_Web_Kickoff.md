# PADLAB.Web — kickoff brief

Attach this file and **PADLAB_Development_Blueprint.docx** to a new chat, then paste the starter message at the bottom.

## What PADLAB.Web is
A browser version of PADLAB by VR.FX. It keeps the same product, names, screens, look and feel, workflow and decisions as the native blueprint (Blocks, BUILD, ARRANGE, PIANO GRID, CONSOLE, FINISH, LIBRARY, BOUNCE, NOTEBOOK, VAULT; shiny black and chrome; large bold "older eyes" readability; VR.FX tile-bar logo with a real period).

Everything in the blueprint applies **except** where this brief says the web changes it.

## What changes on the web
| Area | Native blueprint | PADLAB.Web (proposed) |
|---|---|---|
| Platform | C++ / JUCE app for Windows 11 and Android | Runs in Chrome / Edge on Windows 11, Android tablets and desktops; installable as a Progressive Web App (PWA) |
| UI | JUCE components | TypeScript + React (or similar), Canvas/WebGL for pads, grids and meters |
| Audio engine | JUCE audio graph | Web Audio API with **AudioWorklet** for all real-time DSP |
| DSP code | C++ in `vrfx_core` | Same C++ DSP compiled to **WebAssembly** (Emscripten) and run inside AudioWorklets, so HALO SUBS, CONGA LINE, HALFTIME, BACKBEAT, GLITCHBOX and ATMOSPHERIC sound identical |
| VR.FX device faces | Original JUCE editors | Rebuilt in HTML/CSS/Canvas to match the plugin screenshots |
| Third-party plugins | VST3 hosting | **Not possible in a browser.** Built-in instruments/effects only (optionally Web Audio Modules later) |
| Akai Fire / MIDI | USB MIDI | **Web MIDI API** (Chrome/Edge; SysEx for pad lights and screen needs the user's permission). Safari does not support Web MIDI |
| Latency | ASIO ≈ a few ms | Higher and device-dependent; show a latency test and offer a "low-latency" mode |
| Storage | `.padlab` zip on disk | Same `.padlab` format; working copy in the browser's private storage (OPFS / IndexedDB); open/save files via the File System Access API where available |
| Vault | OAuth from the desktop app | OAuth 2.0 PKCE in the browser for Google Drive, OneDrive, Dropbox, Box; same sync rules (never overwrite, keep both) |
| Bounce | Native encoders | Offline rendering (OfflineAudioContext / WASM engine); WAV in-house; MP3 via a WASM encoder; other formats later |
| Recording | Native audio input | getUserMedia microphone/line input |
| Offline use | Always | PWA with offline caching |

## Version 1 for the web
Same priorities: **BUILD, PIANO GRID, VAULT sync, AutoMix, ARRANGE**, plus a basic CONSOLE, BOUNCE (WAV 16/24-bit, MP3 320), START screen, NOTEBOOK key field, GM sound engine, VR.FX built-in instruments, Undo/Redo, Save/Open.

## Decisions to make first
1. Framework (React + TypeScript suggested) and hosting (static hosting + a small server only for OAuth if a provider needs it).
2. Which browsers are officially supported (suggest Chrome and Edge first; note Safari has no Web MIDI).
3. Whether PADLAB.Web and the native app share one codebase for DSP (recommended: yes, `vrfx_core` → WebAssembly).
4. Whether songs must open in both versions (recommended: yes, same `.padlab` format; VST3 tracks get built-in stand-ins on the web).

## Starter message to paste into the new chat
> I'm building **PADLAB.Web**, a browser version of my PADLAB app. Attached are the full native blueprint (PADLAB_Development_Blueprint.docx) and this kickoff brief. Keep every product, design and naming decision from the blueprint, but apply the web changes in the brief. First, help me settle the "Decisions to make first," then write a PADLAB.Web blueprint with the module list re-planned for the web, starting with project setup.
