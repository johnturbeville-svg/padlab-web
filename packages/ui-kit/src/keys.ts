/**
 * Every keyboard shortcut in one list (John, from FL Studio's hint panel): a hint ends with its key through
 * withKey(), so the key a hint names is always the one that works.
 */
export const KEYS = {
  play: 'Space',
  record: 'R',
  undo: 'Ctrl+Z',
  redo: 'Ctrl+Y',
  save: 'Ctrl+S',
  saveAs: 'Ctrl+Shift+S',
  open: 'Ctrl+O',
  importMidi: 'Ctrl+Shift+I',
  commands: 'Ctrl+K',
  uiZoom: 'Ctrl+= / Ctrl+−',
  clearMutes: 'Ctrl+Alt+M',
  fxOff: 'Ctrl+Alt+B',
  draw: 'P',
  select: 'E',
  erase: 'D',
  slice: 'C',
  selectAll: 'Ctrl+A',
  copy: 'Ctrl+C',
  cut: 'Ctrl+X',
  paste: 'Ctrl+V',
  duplicate: 'Ctrl+B',
  delete: 'Delete',
  quantize: 'Ctrl+Q',
  randomVel: 'Alt+R',
  makeUnique: 'Ctrl+G',
  zoomWheel: 'Ctrl+wheel',
} as const;
export type KeyName = keyof typeof KEYS;
export const withKey = (hint: string, k: KeyName) => `${hint} (${KEYS[k]})`;
