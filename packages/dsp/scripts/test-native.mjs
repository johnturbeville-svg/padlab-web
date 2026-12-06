// Native engine tests (W03 acceptance). Uses CMake + CTest when available, else a C++ compiler directly.
import { execSync, spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const pkg = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const run = (c) => execSync(c, { stdio: 'inherit', cwd: pkg });
const has = (cmd) =>
  spawnSync(cmd, ['--version'], { stdio: 'ignore', shell: process.platform === 'win32' }).status === 0;
const fixtures = resolve(pkg, 'tests/fixtures').replace(/\\/g, '/');

if (has('cmake')) {
  run('cmake -S . -B build-native -DPADLAB_BUILD_TESTS=ON -DCMAKE_BUILD_TYPE=Release');
  run('cmake --build build-native --config Release');
  run('ctest --test-dir build-native -C Release --output-on-failure');
} else {
  const cxx = ['g++', 'clang++'].find(has);
  if (!cxx) {
    console.error('Install CMake or a C++ compiler to run the native engine tests.');
    process.exit(1);
  }
  run(
    `${cxx} -std=c++20 -O2 -Wall -Wextra -Iinclude -Isrc -DPADLAB_FIXTURES="\\"${fixtures}\\"" tests/engine_test.cpp src/engine/engine.cpp -o build-native-test`,
  );
  run(process.platform === 'win32' ? 'build-native-test.exe' : './build-native-test');
}
