/**
 * A small XML reader for project files (DAWproject, Ableton Live): elements and attributes only, text is ignored.
 * Runs the same in the browser and in tests (no DOMParser). Malformed input never throws past `parseXml`'s caller:
 * it returns what it could read; callers check for the elements they need.
 */
export interface XEl {
  tag: string;
  attrs: Record<string, string>;
  kids: XEl[];
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescape = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) =>
    e[0] === '#'
      ? String.fromCodePoint(
          e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10),
        )
      : (ENT[e] ?? m),
  );

const TOKEN =
  /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/([^\s>]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
const ATTR = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** The document's root element (a synthetic `#root` if there is none). */
export function parseXml(text: string): XEl {
  const root: XEl = { tag: '#root', attrs: {}, kids: [] };
  const stack: XEl[] = [root];
  for (const m of text.matchAll(TOKEN)) {
    if (m[1]) {
      // a closing tag pops back to its element (tolerates a missing close inside)
      const i = stack.map((e) => e.tag).lastIndexOf(m[1]);
      if (i > 0) stack.length = i;
      continue;
    }
    if (!m[2]) continue; // comment, CDATA, declaration
    const el: XEl = { tag: m[2], attrs: {}, kids: [] };
    for (const a of (m[3] ?? '').matchAll(ATTR)) el.attrs[a[1]!] = unescape(a[2] ?? a[3] ?? '');
    stack[stack.length - 1]!.kids.push(el);
    if (!m[4]) stack.push(el);
  }
  return root.kids.length === 1 ? root.kids[0]! : root;
}

/** The first child with this tag. */
export const kid = (e: XEl | undefined, tag: string) => e?.kids.find((k) => k.tag === tag);
/** Every child with this tag. */
export const kidsOf = (e: XEl | undefined, tag: string) => e?.kids.filter((k) => k.tag === tag) ?? [];
/** Follows a path of child tags. */
export const path = (e: XEl | undefined, ...tags: string[]) => tags.reduce((x, t) => kid(x, t), e);
/** Every element with this tag anywhere below. */
export function findAll(e: XEl, tag: string, out: XEl[] = []): XEl[] {
  for (const k of e.kids) {
    if (k.tag === tag) out.push(k);
    findAll(k, tag, out);
  }
  return out;
}
export const num = (e: XEl | undefined, attr: string, fallback = 0) => {
  const v = Number(e?.attrs[attr]);
  return Number.isFinite(v) ? v : fallback;
};
/** Ableton's `<Name Value="…"/>` style: the Value attribute of a child. */
export const valueOf = (e: XEl | undefined, tag: string) => kid(e, tag)?.attrs.Value;
