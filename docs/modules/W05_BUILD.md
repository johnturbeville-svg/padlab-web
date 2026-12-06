# W05 — BUILD screen

Native spec: M05. The pad step sequencer where Patterns are made (`apps/web/src/build/`).

## Done
- [x] Pad grid: 16 steps per page (pages for 2- and 4-bar Patterns), beat groups shaded, 3 px gaps, square pads
- [x] Tap a pad to add/remove a hit; drag across pads to paint several — one undo step per gesture
- [x] New hits use the velocity preset (64 / 100 / 127 or the NEW HITS knob, saved per device); a sound preview plays when stopped
- [x] EDIT A STEP: velocity, chance, ratchet (1–4×), nudge (±50 ms), with ×2 / % marks on the pad
- [x] Track strips: colour chip, name, sound, badges (KIT, LC, HC, FEEL, VST3), M and S; tap to select
- [x] Kit header folds the kit pieces (undoable) and names the kit's current sound
- [x] Pad colours: Track / Random / Velocity
- [x] Playhead lights the current column from the audio clock, without re-rendering the grid
- [x] Inspector: TRACK (name, sound picker — recorded instruments, VR.FX, all 128 GM programs, kits), STEP, GROOVE
      (Swing and Human Feel with ±ms / ±velocity readout), QUICK EQ with curve, INSERT FX placeholder (W08), SET ALL VELOCITIES
- [x] Footer: ▲▼ track scroll, COLORS, CLEAR ALL MUTES (n), CLEAR SOLOS, DISABLE ALL FX (Ctrl+Alt+M / Ctrl+Alt+B) — all undoable
- [x] Touch Mode: grid sizes Overview 32×8 / Standard 16×8 / Big 8×6 / Perform 4×4 finger pads; NEW HITS in the toolbar;
      action bar COPY / PASTE (a track's hits), DUPLICATE (doubles the Pattern), DELETE (step or track)
- [x] Short screens (1280×720): tighter chrome; pads shrink to fit as many tracks as possible (never below 44 px)
- [x] Playwright tests: tap a beat + undo, Clear All Mutes undo, swing saved with the song

## Acceptance
- [ ] Make a 1-bar beat with kick, snare and hats in under a minute using only touch (on the Tab S8 Ultra)
- [x] Swing / Human Feel values save with the song (test); [ ] audibly change timing (listen)
- [x] Clear All Mutes / Disable All FX work and are undoable
- [ ] Works at 100 %, 150 % and on the 1920×1080 tablet — check on the devices

## Known limits
- At 1280×720 (Dell at 150 %) about 5 tracks show at once, not 8: the header, tabs and footer leave ~330 px for the
  grid and pads stay ≥ 44 px for touch. ▲▼ or scrolling reach the rest. 8 rows fit at 1920×1080.
- Perform pads play sounds live; recording what you play comes with recording (W16).
- DISABLE ALL FX currently turns off Quick EQ only — insert effects arrive in W08.
