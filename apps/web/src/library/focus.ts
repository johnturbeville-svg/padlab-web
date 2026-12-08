/** Ctrl+K hands LIBRARY a search and a selected item to show when it opens. */
let pending: { key?: string; query?: string } | null = null;
export const setLibraryFocus = (f: { key?: string; query?: string }) => {
  pending = f;
};
export const takeLibraryFocus = () => {
  const f = pending;
  pending = null;
  return f;
};
