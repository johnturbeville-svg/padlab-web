/** The screens, their names and F-keys as in PADLAB for Windows (names from John 2026-11-26). */
export const SCREENS = [
  { id: 'build', name: 'BEAT GRID', key: 'F6', module: 'W05' },
  { id: 'arrange', name: 'SONG', key: 'F5', module: 'W07' },
  { id: 'piano', name: 'PIANO GRID', key: 'F7', module: 'W06' },
  { id: 'console', name: 'MIXER', key: 'F9', module: 'W08' },
  { id: 'live', name: 'LIVE PADS', key: 'F2', module: 'W14' },
  { id: 'finish', name: 'FINISH', key: 'F10', module: 'W09' },
  { id: 'library', name: 'SOUNDS', key: 'F8', module: 'W15' },
  { id: 'bounce', name: 'EXPORT', key: 'F12', module: 'W10' },
  { id: 'notebook', name: 'NOTES', key: 'F11', module: 'W12' },
  { id: 'vault', name: 'CLOUD', key: 'F4', module: 'W11' },
] as const;
export type ScreenId = (typeof SCREENS)[number]['id'];
