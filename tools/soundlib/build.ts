/**
 * Builds the PADLAB sound library: fetches the free sources, keeps what each recipe asks for, trims, loops and
 * encodes to Opus, packs the files and writes manifest.json + CREDITS.md.
 *
 *   pnpm soundlib                 build everything into sound-library/
 *   pnpm soundlib grand-piano     build one or more instruments by id
 *   pnpm soundlib --plan          list recipes and estimated sizes without encoding
 *
 * Needs git and ffmpeg (with libopus) on the PATH. Sources are cached in .soundlib-cache/.
 */
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import {
  LIBRARY_BUDGET_BYTES,
  LIBRARY_FORMAT,
  parseLayerRR,
  pickEven,
  zonesFromFiles,
  type InstrumentEntry,
  type Manifest,
  type SampleRef,
  type Zone,
} from '@padlab/soundlib';
import {
  RECIPES,
  SOURCES,
  type FilesRecipe,
  type KitRecipe,
  type Recipe,
  type Source,
  type SourceId,
} from './recipes';

const ROOT = resolve(import.meta.dirname, '../..');
const CACHE = join(ROOT, '.soundlib-cache');
const OUT = join(ROOT, 'sound-library');
const RATE = 48000;
const PACK_LIMIT = 20 * 1024 * 1024; // Cloudflare Pages serves files up to 25 MiB
const MB = 1024 * 1024;

const args = process.argv.slice(2);
const planOnly = args.includes('--plan');
const only = args.filter((a) => !a.startsWith('--'));

// ---------- sources (sparse git checkouts: only the folders a recipe needs are downloaded) ----------
function git(cwd: string, ...a: string[]) {
  return execFileSync('git', a, { cwd, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 28 }).toString();
}
const fileLists = new Map<SourceId, string[]>();
/** The command that makes a generated source, if it is one. */
const madeBy = (id: SourceId): string[] | undefined => (SOURCES[id] as Source).make;
function sourceDir(id: SourceId): string {
  const dir = join(CACHE, id);
  const make = madeBy(id);
  if (make) {
    // Made here: regenerate whenever the generator script changes (its hash is stamped in the folder).
    const stamp = createHash('sha256').update(readFileSync(make[1]!)).digest('hex');
    if (readFileSafe(join(dir, '.stamp')) !== stamp) {
      console.log(`  making ${id} sounds…`);
      rmSync(dir, { recursive: true, force: true });
      execFileSync(make[0]!, [...make.slice(1), dir], { stdio: 'inherit' });
      writeFileSync(join(dir, '.stamp'), stamp);
    }
    return dir;
  }
  if (!existsSync(join(dir, '.git'))) {
    mkdirSync(CACHE, { recursive: true });
    console.log(`  fetching ${id} file list…`);
    execFileSync('git', ['clone', '--depth', '1', '--filter=blob:none', '--sparse', SOURCES[id].repo, dir], {
      stdio: 'ignore',
    });
    git(dir, 'config', 'gc.auto', '0');
  }
  return dir;
}
const readFileSafe = (f: string) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
function listFiles(id: SourceId): string[] {
  if (!fileLists.has(id)) {
    const dir = sourceDir(id);
    fileLists.set(
      id,
      madeBy(id)
        ? readdirSync(dir, { recursive: true, encoding: 'utf8' }).map((f) => f.replaceAll('\\', '/'))
        : git(dir, 'ls-tree', '-r', '--name-only', 'HEAD').split('\n').filter(Boolean),
    );
  }
  return fileLists.get(id)!;
}
/** Downloads exactly these files (non-cone sparse checkout), keeping whatever was already there. */
function checkout(id: SourceId, files: string[]) {
  if (madeBy(id)) return; // made here: every file is already on disk
  const dir = sourceDir(id);
  const current = new Set(git(dir, 'sparse-checkout', 'list').split('\n').filter(Boolean));
  const patterns = files.map((f) => '/' + f.replace(/([*?[\]!#\\ ])/g, '\\$1'));
  const want = patterns.filter((p) => !current.has(p));
  if (!want.length) return;
  console.log(`  downloading ${want.length} files from ${id}…`);
  writeFileSync(join(dir, '.git', 'padlab-sparse.txt'), [...current, ...want].join('\n') + '\n');
  execFileSync('git', ['sparse-checkout', 'set', '--no-cone', '--stdin'], {
    cwd: dir,
    stdio: [openSync(join(dir, '.git', 'padlab-sparse.txt'), 'r'), 'ignore', 'ignore'],
  });
}

// ---------- choosing samples ----------
interface Plan {
  recipe: Recipe;
  files: string[];
  zones: Zone[];
  pieceNorm?: Map<number, { note: number; to: number }>;
}

/** For recipes whose files aren't named by note: fake name (with the detected note) → real path. */
const detected = new Map<string, Map<string, string>>();

function filesOf(r: FilesRecipe): string[] {
  const prefix = r.dir.replace(/\/$/, '') + '/';
  const match = r.match ? new RegExp(r.match) : null;
  return listFiles(r.source).filter(
    (f) => f.startsWith(prefix) && /\.(wav|flac)$/i.test(f) && (!match || match.test(f.slice(prefix.length))),
  );
}

function planFiles(r: FilesRecipe): Plan {
  const names = detected.get(r.id);
  const files = names ? [...names.keys()] : filesOf(r);
  const { zones, used } = zonesFromFiles(files, r);
  return { recipe: r, files: names ? used.map((f) => names.get(f)!) : used, zones };
}

/** YIN pitch estimate (Hz) of a mono signal, or 0 if none is clear. */
export function yin(x: Float32Array, sr: number, minHz: number, maxHz: number): number {
  const maxLag = Math.floor(sr / minHz),
    minLag = Math.max(2, Math.floor(sr / maxHz));
  const W = Math.min(8192, x.length - maxLag - 2);
  if (W < 512) return 0;
  const d = new Float64Array(maxLag + 2);
  for (let tau = 1; tau <= maxLag + 1; tau++) {
    let sum = 0;
    for (let i = 0; i < W; i++) {
      const v = x[i]! - x[i + tau]!;
      sum += v * v;
    }
    d[tau] = sum;
  }
  let run = 0;
  const cm = new Float64Array(maxLag + 2);
  cm[0] = 1;
  for (let tau = 1; tau <= maxLag + 1; tau++) {
    run += d[tau]!;
    cm[tau] = run > 0 ? (d[tau]! * tau) / run : 1;
  }
  let best = -1;
  for (let tau = minLag; tau <= maxLag; tau++)
    if (cm[tau]! < 0.25 && cm[tau]! <= cm[tau + 1]!) {
      best = tau;
      break;
    }
  if (best < 0) {
    let mv = Infinity;
    for (let tau = minLag; tau <= maxLag; tau++)
      if (cm[tau]! < mv) {
        mv = cm[tau]!;
        best = tau;
      }
    if (mv > 0.7) return 0;
  }
  const a = cm[best - 1]!,
    b = cm[best]!,
    c = cm[best + 1]!,
    den = a - 2 * b + c;
  return sr / (best + (den !== 0 ? (0.5 * (a - c)) / den : 0));
}

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** Decodes one file per tuning, finds its pitch, and names every file of that tuning by the detected note. */
function detectPitches(r: FilesRecipe) {
  const groupOf = (f: string) =>
    f
      .replace(/^.*\//, '')
      .replace(/\.(wav|flac)$/i, '')
      .replace(/_vl?\d+|_rr\d+/gi, '');
  const groups = new Map<string, string[]>();
  for (const f of filesOf(r)) groups.set(groupOf(f), [...(groups.get(groupOf(f)) ?? []), f]);
  for (const fs of groups.values()) fs.sort((x, y) => parseLayerRR(y).layer - parseLayerRR(x).layer);
  checkout(
    r.source,
    [...groups.values()].map((fs) => fs[0]!),
  );
  const names = new Map<string, string>();
  for (const [g, fs] of groups) {
    const pcm = decode(join(sourceDir(r.source), fs[0]!), 1);
    // Skip the stick attack; the drum's pitch is clearest a little into the ring.
    const start = Math.round(0.2 * RATE);
    const hz = yin(pcm.subarray(start, start + 20000), RATE, r.detectPitch!.minHz, r.detectPitch!.maxHz);
    if (!hz) {
      console.warn(`  ! ${r.id}: no clear pitch in ${g}, skipped`);
      continue;
    }
    const midi = Math.round(69 + 12 * Math.log2(hz / 440));
    const tag = `${NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;
    for (const f of fs) {
      const { layer, rr } = parseLayerRR(f);
      names.set(`${g.replace(/[A-G]#?\d/g, 'x')}_${tag}_v${layer}_rr${rr}.wav`, f);
    }
    console.log(`  ${g}: ${hz.toFixed(1)} Hz → ${tag}`);
  }
  detected.set(r.id, names);
}

/** Kit samples that are levelled per piece: sample index → piece note and target. */
const pieceNorm = new Map<number, { note: number; to: number }>();

function planKit(r: KitRecipe): Plan {
  pieceNorm.clear();
  const files: string[] = [];
  const zones: Zone[] = [];
  for (const p of r.pieces) {
    const prefix = p.dir.replace(/\/$/, '') + '/';
    const src = p.source ?? r.source;
    const cands = listFiles(src)
      .filter((f) => f.startsWith(prefix) && f.includes(p.match) && /\.(wav|flac)$/i.test(f))
      .map((f) => `${src}::${f}`);
    if (!cands.length) {
      console.warn(`  ! ${r.id}: no samples for note ${p.note} (${p.match})`);
      continue;
    }
    const byLayer = new Map<number, string[]>();
    for (const f of cands) {
      const { layer } = parseLayerRR(f);
      byLayer.set(layer, [...(byLayer.get(layer) ?? []), f]);
    }
    const layers = pickEven(
      [...byLayer.keys()].sort((a, b) => a - b),
      p.maxLayers,
    );
    layers.forEach((layer, li) => {
      const lovel = li === 0 ? 1 : Math.floor((li * 127) / layers.length) + 1;
      const hivel = li === layers.length - 1 ? 127 : Math.floor(((li + 1) * 127) / layers.length);
      const rrs = byLayer
        .get(layer)!
        .sort((a, b) => parseLayerRR(a).rr - parseLayerRR(b).rr)
        .slice(0, p.maxRR);
      rrs.forEach((f, ri) => {
        let s = files.indexOf(f);
        if (s < 0) {
          files.push(f);
          s = files.length - 1;
        }
        const z: Zone = {
          s,
          lokey: p.span ? 0 : p.note,
          hikey: p.span ? 127 : p.note,
          root: p.note,
          lovel,
          hivel,
          rr: ri + 1,
          rrCount: rrs.length,
          trigger: 'attack',
          tune: p.tune ?? 0,
          gainDb: p.gainDb ?? 0,
          pan: 0,
        };
        if (p.group !== undefined) z.group = p.group;
        if (p.offBy !== undefined) z.offBy = p.offBy;
        zones.push(z);
        if (p.normalizeTo !== undefined) pieceNorm.set(s, { note: p.note, to: p.normalizeTo });
      });
    });
  }
  return { recipe: r, files, zones, pieceNorm: new Map(pieceNorm) };
}

const planOf = (r: Recipe) => (r.kind === 'kit' ? planKit(r) : planFiles(r));

/** Seconds kept for a sample whose zone is rooted at `root`. */
function maxSecondsFor(r: Recipe, root: number) {
  const t = Math.min(1, Math.max(0, (root - 21) / (108 - 21)));
  return r.maxSecondsLow + (r.maxSecondsHigh - r.maxSecondsLow) * t;
}

// ---------- audio processing ----------
function decode(file: string, channels: number): Float32Array {
  const raw = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', file, '-ar', String(RATE), '-ac', String(channels), '-f', 'f32le', '-'],
    { maxBuffer: 1 << 30 },
  );
  return new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4).slice();
}

interface Processed {
  pcm: Float32Array;
  frames: number;
  loopStart?: number;
  loopEnd?: number;
}

/** Trim silence, cap the length with a fade, and optionally bake a crossfaded sustain loop. */
export function processSample(
  pcm: Float32Array,
  ch: number,
  maxSeconds: number,
  loop: boolean,
  gainDb = 0,
): Processed {
  const frames = pcm.length / ch;
  const amp = (i: number) => {
    let a = 0;
    for (let c = 0; c < ch; c++) a = Math.max(a, Math.abs(pcm[i * ch + c]!));
    return a;
  };
  let peak = 0;
  for (let i = 0; i < frames; i++) peak = Math.max(peak, amp(i));
  if (peak === 0) return { pcm: new Float32Array(ch * 64), frames: 64 };
  // Start: first sample above −60 dB of the peak, keeping 2 ms before it so the attack is untouched.
  let start = 0;
  while (start < frames && amp(start) < peak * 0.001) start++;
  start = Math.max(0, start - Math.round(0.002 * RATE));
  // End: last sample above −66 dB of the peak.
  let end = frames - 1;
  while (end > start && amp(end) < peak * 0.0005) end--;
  const len = Math.min(end - start + 1, Math.round(maxSeconds * RATE));
  const out = new Float32Array(len * ch);
  const g = Math.pow(10, gainDb / 20);
  for (let i = 0; i < len * ch; i++) out[i] = pcm[start * ch + i]! * g;

  if (loop && len > RATE) {
    // Loop the steady middle: from 40 % to 92 % of the kept length, with a 200 ms equal-power crossfade baked in.
    const ls = Math.round(len * 0.4),
      le = Math.round(len * 0.92),
      xf = Math.min(Math.round(0.2 * RATE), Math.floor((le - ls) / 2));
    for (let i = 0; i < xf; i++) {
      const t = i / xf,
        a = Math.cos((t * Math.PI) / 2),
        b = Math.sin((t * Math.PI) / 2);
      for (let c = 0; c < ch; c++) {
        const dst = (le - xf + i) * ch + c,
          src = (ls - xf + i) * ch + c;
        out[dst] = out[dst]! * a + out[src]! * b;
      }
    }
    return { pcm: out.subarray(0, le * ch), frames: le, loopStart: ls, loopEnd: le };
  }
  // Fade the last 15 % (at most 1.5 s) so cut tails never click.
  const fade = Math.min(Math.round(len * 0.15), Math.round(1.5 * RATE));
  for (let i = 0; i < fade; i++) {
    const k = 1 - i / fade;
    for (let c = 0; c < ch; c++) out[(len - fade + i) * ch + c]! *= k * k;
  }
  return { pcm: out, frames: len };
}

function encodeOpus(pcm: Float32Array, ch: number, kbps: number): Promise<Buffer> {
  return new Promise((ok, fail) => {
    const p = spawn('ffmpeg', [
      '-v',
      'error',
      '-f',
      'f32le',
      '-ar',
      String(RATE),
      '-ac',
      String(ch),
      '-i',
      '-',
      '-c:a',
      'libopus',
      '-b:a',
      `${kbps}k`,
      '-vbr',
      'on',
      '-compression_level',
      '10',
      '-application',
      'audio',
      '-f',
      'ogg',
      '-',
    ]);
    const chunks: Buffer[] = [];
    p.stdout.on('data', (d: Buffer) => chunks.push(d));
    p.on('error', fail);
    p.on('close', (code) =>
      code === 0 ? ok(Buffer.concat(chunks)) : fail(new Error(`ffmpeg exited ${code}`)),
    );
    p.stdin.end(Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength));
  });
}

async function pool<T, R>(items: T[], n: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]!, i);
      }
    }),
  );
  return out;
}

// ---------- build one instrument ----------
async function buildInstrument(plan: Plan): Promise<InstrumentEntry> {
  const r = plan.recipe;
  if (!plan.files.length) throw new Error(`${r.id} has no samples — check its dir/match in recipes.ts.`);
  const split = (f: string): [SourceId, string] =>
    f.includes('::') ? (f.split('::') as [SourceId, string]) : [r.source, f];
  const bySource = new Map<SourceId, string[]>();
  for (const f of plan.files) {
    const [src, path] = split(f);
    bySource.set(src, [...(bySource.get(src) ?? []), path]);
  }
  for (const [src, paths] of bySource) checkout(src, paths);
  const rootOf = (s: number) => plan.zones.find((z) => z.s === s)?.root ?? 60;

  const encoded = await pool(plan.files, 6, async (f, s) => {
    const [src, path] = split(f);
    const pcm = decode(join(sourceDir(src), path), r.channels);
    const p = processSample(pcm, r.channels, maxSecondsFor(r, rootOf(s)), !!r.loop, r.gainDb);
    return { opus: await encodeOpus(p.pcm, r.channels, r.kbps), p };
  });

  const packs: { file: string; bytes: number }[] = [];
  const samples: SampleRef[] = [];
  let buf: Buffer[] = [],
    size = 0;
  const flush = () => {
    if (!size) return;
    const file = `${r.id}-${packs.length + 1}.pack`;
    writeFileSync(join(OUT, file), Buffer.concat(buf));
    packs.push({ file, bytes: size });
    buf = [];
    size = 0;
  };
  encoded.forEach(({ opus }, s) => {
    if (size && size + opus.length > PACK_LIMIT) flush();
    samples.push({
      pack: packs.length,
      offset: size,
      bytes: opus.length,
      frames: encoded[s]!.p.frames,
      channels: r.channels,
    });
    buf.push(opus);
    size += opus.length;
  });
  flush();

  // Levelling: bring the loudest layer to the target peak (whole instrument), or each re-sourced kit piece on its own.
  const peakDb = (s: number) => {
    let pk = 0;
    for (const v of encoded[s]!.p.pcm) pk = Math.max(pk, Math.abs(v));
    return 20 * Math.log10(pk || 1e-9);
  };
  const median = (xs: number[]) => {
    const a = [...xs].sort((x, y) => x - y);
    return a[Math.floor(a.length / 2)] ?? 0;
  };
  const topZones = (zs: Zone[]) => zs.filter((z) => z.hivel === 127);
  const ownLevel = new Set(plan.pieceNorm?.keys() ?? []);
  const mainZones = plan.zones.filter((z) => !ownLevel.has(z.s));
  const target = r.normalizeTo ?? -8;
  const mainGain = mainZones.length ? target - median(topZones(mainZones).map((z) => peakDb(z.s))) : 0;
  const pieceGain = new Map<number, number>();
  for (const [s, { note, to }] of plan.pieceNorm ?? []) {
    if (pieceGain.has(note)) continue;
    pieceGain.set(
      note,
      to - median(topZones(plan.zones.filter((z) => z.root === note)).map((z) => peakDb(z.s))),
    );
    void s;
  }
  const zones = plan.zones.map((z) => {
    const p = encoded[z.s]!.p;
    const lift = ownLevel.has(z.s) ? (pieceGain.get(z.root) ?? 0) : mainGain;
    const out: Zone = { ...z, gainDb: Math.round((z.gainDb + lift) * 10) / 10 };
    return p.loopStart !== undefined ? { ...out, loopStart: p.loopStart, loopEnd: p.loopEnd } : out;
  });
  const ramBytes = encoded.reduce((n, e) => n + e.p.frames * r.channels * 2, 0);
  const src = SOURCES[r.source];
  return {
    id: r.id,
    name: r.name,
    family: r.family,
    gm: r.gm,
    ...(r.kit ? { kit: r.kit } : {}),
    ...(r.piece ? { piece: r.piece } : {}),
    source: src.url,
    license: src.license,
    credit: src.credit,
    envelope: r.envelope,
    velCurve: r.velCurve,
    packs,
    samples,
    zones,
    ramBytes,
  };
}

// ---------- main ----------
async function main() {
  const recipes = only.length ? RECIPES.filter((r) => only.includes(r.id)) : RECIPES;
  if (!recipes.length) throw new Error(`No recipe called ${only.join(', ')}`);
  mkdirSync(OUT, { recursive: true });

  if (!planOnly) for (const r of recipes) if (r.kind === 'files' && r.detectPitch) detectPitches(r);
  const plans = recipes.map((r) => {
    const p = planOf(r);
    console.log(
      `${r.id.padEnd(18)} ${String(p.files.length).padStart(4)} samples  ${String(p.zones.length).padStart(4)} zones`,
    );
    return p;
  });
  if (planOnly) return;

  const manifestPath = join(OUT, 'manifest.json');
  const old: Manifest | null = existsSync(manifestPath)
    ? JSON.parse(readFileSync(manifestPath, 'utf8'))
    : null;
  const built = new Map((old?.instruments ?? []).map((i) => [i.id, i]));

  for (const plan of plans) {
    const t0 = Date.now();
    const entry = await buildInstrument(plan);
    const dl = entry.packs.reduce((n, p) => n + p.bytes, 0);
    console.log(
      `✓ ${entry.id}: ${(dl / MB).toFixed(1)} MB download, ${(entry.ramBytes / MB).toFixed(0)} MB in memory, ${((Date.now() - t0) / 1000).toFixed(0)} s`,
    );
    if (entry.ramBytes > plan.recipe.ramMB * MB)
      throw new Error(
        `${entry.id} needs ${(entry.ramBytes / MB).toFixed(0)} MB of memory; its cap is ${plan.recipe.ramMB} MB. Lower maxLayers/maxRR/maxSeconds.`,
      );
    built.set(entry.id, entry);
  }

  // Keep recipe order; drop instruments whose recipe was removed.
  const instruments = RECIPES.map((r) => built.get(r.id)).filter((x): x is InstrumentEntry => !!x);
  const totalBytes = instruments.reduce((n, i) => n + i.packs.reduce((m, p) => m + p.bytes, 0), 0);
  if (totalBytes > LIBRARY_BUDGET_BYTES)
    throw new Error(`Library is ${(totalBytes / MB).toFixed(0)} MB — over the 350 MB cap.`);
  const manifest: Manifest = {
    format: LIBRARY_FORMAT,
    built: new Date().toISOString(),
    budgetBytes: LIBRARY_BUDGET_BYTES,
    totalBytes,
    instruments,
  };
  writeFileSync(manifestPath, JSON.stringify(manifest));

  const credits = [
    '# PADLAB sound library — credits',
    '',
    'PADLAB plays these recordings, trimmed and re-encoded. Thank you to their makers.',
    '',
  ];
  for (const [id, s] of Object.entries(SOURCES)) {
    const used = instruments.filter((i) => i.source === s.url).map((i) => i.name);
    if (used.length)
      credits.push(`## ${id}`, '', s.credit, '', `Source: ${s.url}`, '', `Used for: ${used.join(', ')}.`, '');
  }
  writeFileSync(join(OUT, 'CREDITS.md'), credits.join('\n'));

  // Remove packs no instrument uses any more.
  const live = new Set(instruments.flatMap((i) => i.packs.map((p) => p.file)));
  for (const f of readdirSync(OUT)) if (f.endsWith('.pack') && !live.has(f)) unlinkSync(join(OUT, f));

  console.log(
    `\nLibrary: ${instruments.length} instruments, ${(totalBytes / MB).toFixed(1)} MB of ${LIBRARY_BUDGET_BYTES / MB} MB.`,
  );
}

main().catch((e) => {
  console.error(`\n✗ ${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
