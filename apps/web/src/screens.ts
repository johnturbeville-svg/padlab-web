/** The nine screens and their FL-style F-keys (native Appendix A). */
export const SCREENS = [
  { id: 'build', name: 'BUILD', key: 'F6', module: 'W05' },
  { id: 'arrange', name: 'SONG', key: 'F5', module: 'W07' },
  { id: 'piano', name: 'PIANO GRID', key: 'F7', module: 'W06' },
  { id: 'console', name: 'CONSOLE', key: 'F9', module: 'W08' },
  { id: 'finish', name: 'FINISH', key: '', module: 'W09' },
  { id: 'library', name: 'LIBRARY', key: 'F8', module: 'W15' },
  { id: 'bounce', name: 'BOUNCE', key: '', module: 'W10' },
  { id: 'notebook', name: 'NOTEBOOK', key: '', module: 'W12' },
  { id: 'vault', name: 'VAULT', key: '', module: 'W11' },
] as const;
export type ScreenId = (typeof SCREENS)[number]['id'];
