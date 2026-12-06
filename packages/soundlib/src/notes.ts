const DYN = ['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff'];

const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** "C#4" → 61, "Bb2" → 46, "A0" → 21 (C4 = 60). Returns null if it is not a note. */
export function noteNumber(name: string): number | null {
  const m = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(name);
  if (!m) return null;
  let pc = PC[m[1]!.toUpperCase()]!;
  if (m[2] === '#') pc++;
  if (m[2] === 'b') pc--;
  return (Number(m[3]) + 1) * 12 + pc;
}

export interface ParsedName {
  note: number;
  layer: number;
  rr: number;
  release: boolean;
}

/** Layer and round robin only (drum pieces get their note from the recipe). */
export function parseLayerRR(file: string): { layer: number; rr: number } {
  const base = file.replace(/^.*[\\/]/, '');
  const v = /(?:^|_)vl?(\d+)(?:_|\.|$)/i.exec(base),
    r = /(?:^|_)rr(\d+)/i.exec(base);
  if (v) return { layer: Number(v[1]), rr: r ? Number(r[1]) : 1 };
  // Dynamics words ("wood_click_pp.wav", "agogoBell3_ff_2.wav") sort soft → loud; a trailing _n is the round robin.
  const parts = base.replace(/\.[a-z0-9]+$/i, '').split(/[_\s-]+/);
  const d = parts.findIndex((p) => DYN.includes(p.toLowerCase()));
  if (d >= 0)
    return {
      layer: 100 + DYN.indexOf(parts[d]!.toLowerCase()),
      rr: r ? Number(r[1]) : /^\d$/.test(parts[d + 1] ?? '') ? Number(parts[d + 1]) : 1,
    };
  return { layer: 1, rr: r ? Number(r[1]) : 1 };
}

/**
 * Reads note, velocity layer and round robin from a sample file name such as
 * "VlnEns_susVib_E4_v2.wav", "UR1_C4_mf_RR2.wav", "LLVln_Pizz_G4_p_RR2.wav" or "susvib_E1_v3_1.wav".
 * `layer` is a sortable number: v1 < v2 …, or pp < p < mp < mf < f < ff.
 */
export function parseSampleName(file: string): ParsedName | null {
  const base = file.replace(/^.*[\\/]/, '').replace(/\.(wav|flac|ogg|aif+)$/i, '');
  const parts = base.split(/[_\s-]+/);
  let note: number | null = null,
    layer = 0,
    rr = 1,
    release = false;
  for (const p of parts) {
    const n = noteNumber(p);
    if (n !== null && note === null) {
      note = n;
      continue;
    }
    let m: RegExpExecArray | null;
    if ((m = /^vl?(\d+)$/i.exec(p))) layer = Number(m[1]);
    else if ((m = /^([A-G]#?)(-?\d)v(\d+)$/.exec(p)) && note === null) {
      note = noteNumber(m[1]! + m[2]!);
      layer = Number(m[3]);
    } else if ((m = /^rr(\d+)$/i.exec(p))) rr = Number(m[1]);
    else if (DYN.includes(p.toLowerCase())) layer = 100 + DYN.indexOf(p.toLowerCase());
    else if (/^rel(ease)?$/i.test(p)) release = true;
    else if (note !== null && /^\d$/.test(p)) rr = Number(p);
  }
  return note === null ? null : { note, layer, rr, release };
}
