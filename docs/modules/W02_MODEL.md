# W02 — Song model, file format, Undo, autosave

Native spec: M02 and "Data model and song file". Web changes: TypeScript + Immer patches for undo; fflate for the
zip; autosave in the browser's private storage (OPFS).

## Done (`packages/model`)
- [x] `types.ts` — song.json shape, field names identical to native
- [x] `song.ts` — new song: 12 default tracks, Kit 1, one 1-bar Block, 120 BPM, A minor
- [x] `store.ts` — SongStore: one undo manager; `edit(label, recipe)`; `begin/commit/cancel` transactions so a
      drag is one step; labels for the Undo history; `revision` counter; `songKey()` as the key service
- [x] `file.ts` — `.padlab` read/write (song.json, notebook.txt, audio/, samples/, cover.png kept byte-for-byte);
      unknown fields survive; clear errors for damaged, non-PADLAB or newer-version files
- [x] Decision 4 — a VST3 track opens with a built-in stand-in; `originalInstrument` keeps the plugin + state and
      is written back as `instrument` on save (stand-in stored as `webStandIn`), so Windows gets it intact
- [x] `autosave.ts` — Autosaver: every 2 minutes, on screen change and when the tab is hidden, only if something
      changed; last 20 versions kept; temp-file-then-replace writes; `findRecovery()` for crash recovery;
      persistent-storage request after the first edit
- [x] App: recovery banner on launch (CONTINUE THIS SONG / START A NEW SONG); undo/redo buttons with labels;
      Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z

## Acceptance
- [x] Round-trip: edit everything → save → reopen → identical (unit test)
- [x] 200 random edits then 200 undos returns to the original song (unit test)
- [x] Unknown fields and VST3 plugins survive open → save (unit tests)
- [ ] Closing the tab mid-session offers the autosave on the next launch — check in Chrome and Edge on each device

## Not yet (comes with its module)
- Open / Save As dialogs and Ctrl+S with the File System Access API — W11 VAULT (local save first)
- Version history panel UI — W11
- Undo history panel UI — W01 polish or W05
