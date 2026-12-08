# W11 — VAULT (files and cloud)

Native spec: M11. Mockup: Cloud.dc.html. Code: `apps/web/src/vault/` (screen, file session, Google Drive, IndexedDB),
`packages/model/src/vault.ts` (file names, sync folders, never-overwrite rule), `apps/web/server/google-oauth.ts` +
`apps/web/functions/api/google/[action].ts` (the one Pages Function, decision 5), `apps/web/public/oauth/google.html`.

## Done
- [x] SAVE / SAVE AS… / OPEN… on this device. Windows Chrome and Edge: real Open and Save dialogs; Ctrl+S writes back to the
      same file (the browser writes a temp file and swaps it in). Android Chrome: no save dialog, so saving downloads the file
- [x] Ctrl+S, Ctrl+Shift+S, Ctrl+O. OPEN also takes MIDI files (imported as a new song, W13)
- [x] Song meta records the device that saved it (`meta.device`); the device name can be changed in VAULT
- [x] Default save location: THIS DEVICE or GOOGLE DRIVE
- [x] Google Drive: sign-in on Google's own page (OAuth 2.0 + PKCE, popup, `drive.file` scope only). The client secret and the
      refresh token never reach page scripts: the Pages Function swaps the code and keeps the refresh token in an HttpOnly,
      SameSite=Strict cookie on /api/google
- [x] /PADLAB/Projects, Mixes, Masters, Stems, MIDI, Samples, Presets, Notes are made on first use
- [x] Never overwrite — keep both: a save updates the Drive file only if nobody changed it since it was opened (Drive `version`);
      otherwise the save becomes "Song (Tab S8 2026-12-08 09.30).padlab" next to it. Exports never replace older ones ("Mix (2).wav")
- [x] Offline queue: a Drive save made offline waits in IndexedDB and uploads when the browser is back online
- [x] BOUNCE → SAVE TO GOOGLE DRIVE (Mixes, or Masters when FINISH mastering is on); NOTEBOOK → SAVE TO DRIVE (Notes)
- [x] Recent songs as album tiles (this device's list, with the device each was saved on); device files reopen with one
      permission tap
- [x] Version history: the last 20 autosaves with the song title in each, RESTORE (the open song is autosaved first)
- [x] DISCONNECT revokes the tokens at Google and clears the cookie
- [x] OneDrive, Dropbox and Box shown as "coming in a later update" (they plug into the same `CloudDrive` interface)

## Acceptance
- [x] Save → new song → open the file back: title and contents return (Playwright, download + file chooser path)
- [x] Two devices editing the same song produce two versions, never a silent overwrite (unit test against `MemoryDrive`)
- [x] Disconnect removes tokens: Google revoke called, cookie cleared (unit test of the Pages Function)
- [x] Same-origin only, fixed return address, secret never sent to the browser (unit tests)
- [ ] Save on desktop, open on the Latitude tablet within a minute — **needs John's Google client ID** (below)

## Setting up Google Drive (John)
1. Google Cloud console → new project "PADLAB" → APIs & Services → enable **Google Drive API**.
2. OAuth consent screen: External, app name PADLAB, scope `.../auth/drive.file` only. While in Testing, add your Google
   account as a test user (no Google review needed for that).
3. Credentials → OAuth client ID → **Web application**.
   - Authorised JavaScript origins: `http://localhost:5173`, `http://localhost:4173`, and the Pages address.
   - Authorised redirect URIs: the same three with `/oauth/google.html` on the end.
4. Local: put these two lines in `apps/web/.env.local` (git ignores it):
   `VITE_GOOGLE_CLIENT_ID=…apps.googleusercontent.com` and `GOOGLE_CLIENT_SECRET=…`
5. Cloudflare Pages → padlab-web → Settings → Variables: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (secret), and the build
   variable `VITE_GOOGLE_CLIENT_ID`. In GitHub Actions add `VITE_GOOGLE_CLIENT_ID` to the build step's environment.

## Later
- OneDrive (Graph), Dropbox, Box — same `CloudDrive` interface, same rules
- Wi-Fi-only option on tablets; recent list across devices (read /PADLAB/Projects from each cloud)
