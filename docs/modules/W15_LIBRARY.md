# W15 — LIBRARY + hearts

Native spec: M15. Mockup: Library.dc.html. Code: `apps/web/src/library/`, `packages/model/src/catalog.ts`.

## Done
- [x] Categories with counts: Everything, ♥ Hearted, Generators (recorded instruments + all 128 GM synth sounds), VR.FX
      Signature (HALO SUBS, CONGA LINE, ATMOSPHERIC; HALFTIME, BACKBEAT, GLITCHBOX marked Windows-only until vrfx_core),
      VST Instruments (the song's VST3s, which play stand-ins here), Effects (each effect and its 20+ presets), VST Effects,
      Kits, Samples (the song's audio)
- [x] Search as you type; every word must match; name matches first
- [x] Row: ▶ preview (rendered offline, the song isn't touched), type tag, name, description, ♥, ADD
- [x] Details: type, format, presets, runs on (Win11 + Android / Win11 only), licence, hearted; + NEW TRACK, PUT ON <track>,
      USE ON KIT TRACKS, effects/presets ADD TO <track> or MASTER — all undoable
- [x] Hearts are global: kept in the song (they travel and sync with it) and in this browser's profile. Hearting the track's
      sound in BUILD or a preset in CONSOLE shows up under ♥ Hearted
- [x] Ctrl+K searches everything from any screen (screens, commands, and the same LIBRARY index)

## Acceptance
- [x] Typing "bass" finds HALO SUBS, GM basses and bass presets (unit test + Playwright)
- [x] Hearting in another screen shows up under ♥ Hearted (Playwright)

## Not on the web
- Rescan VST folders: VST plugins run in the Windows app only
