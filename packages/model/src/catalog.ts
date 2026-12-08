/**
 * LIBRARY (W15): the searchable index of every sound, effect, preset and sample, and the hearts.
 * The app builds the items (it knows the sound library and the effects); search and hearts live here.
 */
export type CatalogCategory =
  'generators' | 'vrfx' | 'vstInstruments' | 'effects' | 'vstEffects' | 'kits' | 'samples';

export const CATEGORY_LABEL: Record<CatalogCategory | 'all' | 'hearted', string> = {
  all: 'Everything',
  hearted: '♥ Hearted',
  generators: 'Generators',
  vrfx: 'VR.FX Signature',
  vstInstruments: 'VST Instruments',
  effects: 'Effects',
  vstEffects: 'VST Effects',
  kits: 'Kits',
  samples: 'Samples',
};

export interface CatalogItem {
  /** Also the heart key: "gm:34", "sampler:violins", "kit:2", "vrfx:halo-subs", "fx:reverb", "preset:reverb:Vocal Plate", "sample:audio/x.wav". */
  key: string;
  category: CatalogCategory;
  /** Short tag shown on the row: SYNTH, RECORDED, KIT, VR.FX, EFFECT, PRESET, SAMPLE, VST3. */
  tag: string;
  name: string;
  desc: string;
  /** Extra words search should match (family, GM group, effect name for presets). */
  keywords?: string;
  format: string;
  runsOn: 'Win11 + Android' | 'Win11 only';
  presets?: number;
  license?: string;
  /** For presets: the effect they belong to. */
  parent?: string;
}

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

/**
 * Search as you type: every word must appear somewhere (name, description, tag, keywords).
 * Best first: name starts with the query, then a word in the name starts with it, then name contains it.
 */
export function searchCatalog(items: CatalogItem[], query: string): CatalogItem[] {
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (!words.length) return items;
  const scored: { item: CatalogItem; score: number; i: number }[] = [];
  items.forEach((item, i) => {
    const name = norm(item.name);
    const hay = `${name} ${norm(item.desc)} ${norm(item.tag)} ${norm(item.keywords ?? '')}`;
    if (!words.every((w) => hay.includes(w))) return;
    const q = words.join(' ');
    let score = 0;
    if (name.startsWith(q)) score += 100;
    else if (name.split(/[\s·/()-]+/).some((w) => w.startsWith(words[0]!))) score += 60;
    else if (name.includes(words[0]!)) score += 40;
    if (item.category !== 'effects' || item.tag !== 'PRESET') score += 5;
    scored.push({ item, score, i });
  });
  return scored.sort((a, b) => b.score - a.score || a.i - b.i).map((s) => s.item);
}

/** Hearts are kept in the song and in the browser profile; LIBRARY shows both. */
export const allHearts = (song: string[], profile: string[]) => [...new Set([...profile, ...song])];

/** The new heart list after a tap. */
export const toggleHeartIn = (list: string[], key: string, on: boolean) =>
  on ? (list.includes(key) ? list : [...list, key]) : list.filter((h) => h !== key);
