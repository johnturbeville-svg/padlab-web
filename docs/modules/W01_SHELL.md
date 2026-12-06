# W01 — Design system & UI shell

Native spec: M01 in `docs/native/PADLAB_Development_Blueprint.md`. Web changes: React components instead of a
JUCE LookAndFeel; zoom is a CSS scale; Touch Mode is detected from the pointer type.

## Done
- [x] Design tokens (`packages/ui-kit/src/tokens.css`) with the exact colours, gradients and fonts
- [x] Components in `@padlab/ui-kit`: ChromeBar, Nameplate, GlossPanel, LcdReadout, ChromeButton, ChromeKnob
      (270° ring, drag, −/+, double-tap to type, arrow keys), PadButton (idle / alt / lit / playhead / selected,
      track or velocity colour), ToggleChip (says ON/OFF; mute, solo, HC, FEEL tones), HeartButton, VrfxBadge
      (70 px, 52 px in Touch Mode), ActionBar, HintProvider + HintBar
- [x] Header: nameplate, VR.FX badge, transport placeholders, TEMPO / POSITION / KEY readouts from the song
- [x] Nine tabs; F5–F9 switch screens; placeholder screens name their module
- [x] UI zoom 50–200 % in 10 % steps, saved per device; footer − / +, Ctrl+wheel, Ctrl+=, Ctrl+−, Ctrl+0
- [x] Touch Mode AUTO / ON / OFF (AUTO = touch screen with no mouse or trackpad); 56–60 px targets and the
      ActionBar (Undo and Redo live; the rest enable as their modules arrive)
- [x] Hint bar: one-line help on hover, or on long-press with touch (`data-hint` on any element)
- [x] Component check panel on BUILD; its tempo, swing, mute and heart are real, undoable song edits

## Acceptance (check on the devices)
- [ ] All 9 tabs switch screens by click, touch and F-keys
- [ ] Header shows the PADLAB nameplate and VR.FX badge on every screen
- [ ] Knob, pad, toggle, LCD and heart match the mockups at 100 % and 150 % zoom
- [ ] Touch Mode works with no keyboard on the Latitude 7220 (1920×1080, 150 % scaling) and the Tab S8 Ultra

## Notes for later modules
- Use `data-hint="…"` for help text; keep it one plain sentence.
- Knob edits: `onBegin={() => store.begin(label)}`, `onChange` → `store.edit(...)`, `onCommit={() => store.commit()}`
  so a drag is one undo step.
