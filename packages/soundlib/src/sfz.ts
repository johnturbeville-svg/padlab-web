import type { Zone } from './types';
import { noteNumber } from './notes';

export interface SfzRegion {
  sample: string;
  opcodes: Record<string, string>;
}

/**
 * A small SFZ reader for the opcodes PADLAB uses: <control>/<global>/<master>/<group>/<region> inheritance,
 * default_path, #define, #include, sample, key/lokey/hikey/pitch_keycenter, lovel/hivel,
 * seq_length/seq_position, trigger, tune, volume, amplitude, pan, loop_start/loop_end, group/off_by.
 */
export function parseSfz(text: string, readInclude: (path: string) => string = () => ''): SfzRegion[] {
  const expand = (t: string, depth = 0): string =>
    t
      .replace(/\/\/.*$/gm, '')
      .replace(/#include\s+"([^"]+)"/g, (_, p: string) =>
        depth > 8 ? '' : expand(readInclude(p), depth + 1),
      );
  let src = expand(text);
  const defines: Record<string, string> = {};
  src = src.replace(/#define\s+(\$\w+)\s+(\S+)/g, (_, k: string, v: string) => {
    defines[k] = v;
    return '';
  });
  for (const k of Object.keys(defines).sort((a, b) => b.length - a.length))
    src = src.split(k).join(defines[k]!);

  const regions: SfzRegion[] = [];
  const control: Record<string, string> = {};
  let global: Record<string, string> = {},
    master: Record<string, string> = {},
    group: Record<string, string> = {};
  let current: Record<string, string> | null = null;
  let header = '';
  const flush = () => {
    if (header === 'region' && current) {
      const merged = { ...global, ...master, ...group, ...current };
      if (merged.sample)
        regions.push({
          sample: ((control.default_path ?? '') + merged.sample).replace(/\\/g, '/'),
          opcodes: merged,
        });
    }
  };
  // <header> tokens, or opcode=value where a value runs until the next opcode or header (sample names may have spaces).
  const re = /<(\w+)>|(\w+)=((?:(?!\s+\w+=|\s*<)[\s\S])*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    if (m[1]) {
      flush();
      header = m[1];
      if (header === 'global') {
        global = {};
        master = {};
        group = {};
        current = global;
      } else if (header === 'master') {
        master = {};
        group = {};
        current = master;
      } else if (header === 'group') {
        group = {};
        current = group;
      } else if (header === 'control') current = control;
      else current = {};
    } else if (current) {
      current[m[2]!] = m[3]!.trim();
    }
  }
  flush();
  return regions;
}

const num = (v: string | undefined, d: number): number => {
  if (v === undefined) return d;
  const n = noteNumber(v);
  if (n !== null) return n;
  const x = Number(v);
  return Number.isFinite(x) ? x : d;
};

/** SFZ regions → zones. `sampleIndex` maps a sample path to its index in the instrument. */
export function zonesFromSfz(regions: SfzRegion[], sampleIndex: (path: string) => number): Zone[] {
  return regions.map((r) => {
    const o = r.opcodes;
    const key = o.key !== undefined ? num(o.key, 60) : undefined;
    const lokey = key ?? num(o.lokey, 0),
      hikey = key ?? num(o.hikey, 127);
    const amp = o.amplitude !== undefined ? 20 * Math.log10(Math.max(1e-3, Number(o.amplitude) / 100)) : 0;
    const z: Zone = {
      s: sampleIndex(r.sample),
      lokey,
      hikey,
      root: num(o.pitch_keycenter, key ?? lokey),
      lovel: num(o.lovel, 1),
      hivel: num(o.hivel, 127),
      rr: num(o.seq_position, 1),
      rrCount: num(o.seq_length, 1),
      trigger: o.trigger === 'release' ? 'release' : 'attack',
      tune: num(o.tune, 0),
      gainDb: num(o.volume, 0) + amp,
      pan: num(o.pan, 0) / 100,
    };
    if (
      o.loop_start !== undefined &&
      o.loop_end !== undefined &&
      o.loop_mode !== 'no_loop' &&
      o.loop_mode !== 'one_shot'
    ) {
      z.loopStart = num(o.loop_start, 0);
      z.loopEnd = num(o.loop_end, 0);
    }
    if (o.group !== undefined) z.group = num(o.group, 0);
    if (o.off_by !== undefined) z.offBy = num(o.off_by, 0);
    return z;
  });
}
