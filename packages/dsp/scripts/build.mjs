// Builds padlab_dsp.wasm and copies it to apps/web/public/dsp/.
// 1. Emscripten (the supported toolchain, used in CI).
// 2. Zig's clang (`zig` on PATH, or `python -m ziglang`) as a quick local fallback — same C++ sources.
// 3. Neither: warn and exit 0. The app then reports ENGINE: FALLBACK and stays silent.
import { execSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pkg = resolve(here, '..');
const build = resolve(pkg, 'build');
const outDir = resolve(pkg, '../../apps/web/public/dsp');
const out = resolve(outDir, 'padlab_dsp.wasm');
const useVrfx = process.env.PADLAB_USE_VRFX_CORE === '1' ? 'ON' : 'OFF';
const run = (c) => execSync(c, { stdio: 'inherit', cwd: pkg });
const has = (cmd, args = ['--version']) =>
  spawnSync(cmd, args, { stdio: 'ignore', shell: process.platform === 'win32' }).status === 0;
mkdirSync(outDir, { recursive: true });

if (has('emcmake', ['cmake', '--version'])) {
  run(`emcmake cmake -S . -B "${build}" -DCMAKE_BUILD_TYPE=Release -DPADLAB_USE_VRFX_CORE=${useVrfx}`);
  run(`cmake --build "${build}" --config Release`);
  copyFileSync(resolve(build, 'padlab_dsp.wasm'), out);
  console.log(`[padlab/dsp] Emscripten build → ${out} (vrfx_core: ${useVrfx})`);
  process.exit(0);
}

const zig = has('zig', ['version'])
  ? 'zig'
  : has('python3', ['-m', 'ziglang', 'version'])
    ? 'python3 -m ziglang'
    : has('python', ['-m', 'ziglang', 'version'])
      ? 'python -m ziglang'
      : null;
if (zig) {
  if (useVrfx === 'ON') {
    console.error('[padlab/dsp] PADLAB_USE_VRFX_CORE needs Emscripten.');
    process.exit(1);
  }
  const src = readFileSync(resolve(pkg, 'src/padlab_dsp.cpp'), 'utf8');
  const exports = [...src.matchAll(/PD_EXPORT [^(]*?(\w+)\(/g)].map((m) => `-Wl,--export=${m[1]}`).join(' ');
  run(
    `${zig} c++ -target wasm32-wasi -O3 -msimd128 -fno-exceptions -std=c++20 -mexec-model=reactor -Iinclude -Isrc ` +
      `src/padlab_dsp.cpp src/engine/engine.cpp ${exports} -Wl,--initial-memory=33554432 -o "${out}"`,
  );
  console.log(`[padlab/dsp] Zig build → ${out} (use Emscripten for releases)`);
  process.exit(0);
}

console.warn('\n[padlab/dsp] No Emscripten or Zig found — skipping the WebAssembly build.');
console.warn('[padlab/dsp] Install the Emscripten SDK (see README) and run `pnpm build:dsp`.\n');
if (!existsSync(out)) console.warn('[padlab/dsp] The app will report ENGINE: FALLBACK and play no sound.\n');
