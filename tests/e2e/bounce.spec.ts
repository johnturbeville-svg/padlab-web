/* eslint-disable @typescript-eslint/no-explicit-any -- the test pokes the raw wasm exports and the song draft */
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

test.use({ viewport: { width: 1920, height: 1080 }, acceptDownloads: true });

/** A song that uses only built-in synthesis (no sound library), so the browser and Node render identical audio. */
async function synthSong(page: Page) {
  await page.evaluate(() => {
    const w = globalThis as unknown as { padlab: { store: { edit(l: string, f: (d: any) => void): void } } };
    w.padlab.store.edit('Synth-only song', (d) => {
      d.meta.title = 'Null Test';
      d.tracks.forEach((t: any, i: number) => {
        if (t.kitId) t.instrument = { type: 'kit', id: `kit2:${t.kitPiece ?? 36}` };
        else if (t.instrument.type !== 'vrfx')
          t.instrument = { type: 'gm', id: 'gm', program: [81, 39, 5, 90, 82][i % 5] };
      });
      const st = (i: number) => ({ i, vel: 100, chance: 100, ratchet: 1, nudgeMs: 0 });
      d.blocks[0].parts = [
        { trackId: 't1', steps: [0, 4, 8, 12].map(st), notes: [] },
        { trackId: 't3', steps: [2, 6, 10, 14].map(st), notes: [] },
        {
          trackId: 't10',
          steps: [],
          notes: [
            { pitch: 60, start: 0, length: 2, vel: 100 },
            { pitch: 64, start: 2, length: 2, vel: 90 },
          ],
        },
      ];
      d.tracks[2].groove.humanOn = true; // seeded Human Feel must render the same everywhere
      d.arrange.clips = [
        { laneId: 'L1', blockId: d.blocks[0].id, startBar: 0, lengthBars: 2, offsetSteps: 0 },
      ];
    });
  });
}

const read24 = (b: Buffer) => {
  let o = 12;
  while (b.toString('ascii', o, o + 4) !== 'data') o += 8 + b.readUInt32LE(o + 4);
  const n = b.readUInt32LE(o + 4) / 3,
    out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = b.readIntLE(o + 8 + i * 3, 3) / 8388607;
  return out; // interleaved L R
};

test('a bounced WAV nulls against a block-by-block render of the same engine', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/?debug');
  await synthSong(page);
  await page
    .getByRole('button', { name: /EXPORT/ })
    .first()
    .click();
  await page.getByRole('checkbox', { name: 'MP3' }).click(); // WAV only
  await page.getByRole('button', { name: /No mastering/ }).click();
  const dl = page.waitForEvent('download');
  await page.getByTestId('bounce').click();
  const file = await (await dl).path();
  const bounced = read24(readFileSync(file));

  // What the live AudioWorklet does: load the snapshot, play, then pd_process(128) block after block.
  const snap = await page.evaluate(() =>
    (globalThis as unknown as { padlab: { snapshot(sr: number): number[] } }).padlab.snapshot(48000),
  );
  const wasm = readFileSync('apps/web/public/dsp/padlab_dsp.wasm');
  const stub = new Proxy({}, { get: () => () => 0 });
  const ex = new WebAssembly.Instance(new WebAssembly.Module(wasm), {
    wasi_snapshot_preview1: stub,
    env: stub,
  }).exports as any;
  ex._initialize?.();
  ex.pd_init(48000);
  new Uint8Array(ex.memory.buffer, ex.pd_snapshot_buffer(), snap.length).set(snap);
  expect(ex.pd_load_snapshot(snap.length)).toBe(1);
  ex.pd_set_metronome(0);
  ex.pd_set_loop(0, 0, 0);
  ex.pd_play(1, 0, 0, 0);
  const frames = bounced.length / 2;
  let maxDiff = 0,
    peak = 0;
  for (let i = 0; i < frames; i += 128) {
    ex.pd_process(128);
    const L = new Float32Array(ex.memory.buffer, ex.pd_out_left(), 128),
      R = new Float32Array(ex.memory.buffer, ex.pd_out_right(), 128);
    for (let j = 0; j < 128 && i + j < frames; j++) {
      maxDiff = Math.max(
        maxDiff,
        Math.abs(L[j]! - bounced[(i + j) * 2]!),
        Math.abs(R[j]! - bounced[(i + j) * 2 + 1]!),
      );
      peak = Math.max(peak, Math.abs(L[j]!));
    }
  }
  expect(peak).toBeGreaterThan(0.05); // it isn't silence
  expect(maxDiff).toBeLessThan(2 / 8388607); // identical to within 24-bit rounding
});

test('MP3 320 with title, artist, key and tempo tags; cancel stops a bounce', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/?debug');
  await synthSong(page);
  await page
    .getByRole('button', { name: /EXPORT/ })
    .first()
    .click();
  await page.getByRole('checkbox', { name: 'WAV' }).click(); // MP3 only
  await page.getByRole('button', { name: /No mastering/ }).click();
  const dl = page.waitForEvent('download');
  await page.getByTestId('bounce').click();
  const mp3 = readFileSync(await (await dl).path());
  expect(mp3.toString('latin1', 0, 3)).toBe('ID3');
  const tag = mp3.toString('latin1', 0, 400);
  for (const f of ['TIT2', 'TKEY', 'TBPM']) expect(tag).toContain(f);
  expect(tag.replace(/\0/g, '')).toContain('Null Test');
  // Cancel
  await page.getByTestId('bounce').click();
  await page.getByTestId('cancel').click();
  await expect(page.getByTestId('bounce')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('FLAC, Stems (zipped) and the MIDI / FL Studio / REAPER / Ableton / DAWproject project files', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.goto('/?debug');
  await synthSong(page);
  await page
    .getByRole('button', { name: /EXPORT/ })
    .first()
    .click();
  for (const f of ['MP3', 'WAV', 'FLAC', 'MIDI', 'FL Studio', 'REAPER', 'Ableton Live', 'DAWproject'])
    await page.getByRole('checkbox', { name: f, exact: true }).click(); // MP3 / WAV off; FLAC + the projects on
  await page.getByRole('button', { name: /No mastering/ }).click();
  const files = new Map<string, Buffer>();
  page.on('download', (d) => void d.path().then((p) => files.set(d.suggestedFilename(), readFileSync(p))));
  await page.getByTestId('bounce').click();
  await expect(page.getByTestId('done')).toBeVisible({ timeout: 120_000 });
  await expect.poll(() => files.size).toBe(6);
  expect(files.get('Null Test.flac')!.toString('latin1', 0, 4)).toBe('fLaC');
  expect(files.get('Null Test.mid')!.toString('latin1', 0, 4)).toBe('MThd');
  expect(files.get('Null Test.rpp')!.toString('utf8')).toMatch(/^<REAPER_PROJECT/);
  expect(files.get('Null Test.dawproject')!.toString('latin1', 0, 2)).toBe('PK');
  expect(files.get('Null Test.flp')!.toString('latin1', 0, 4)).toBe('FLhd');
  expect(files.get('Null Test.als')!.readUInt16BE(0)).toBe(0x1f8b); // gzip
  // Stems: one FLAC per playing track, in one zip
  files.clear();
  for (const f of ['MIDI', 'FL Studio', 'REAPER', 'Ableton Live', 'DAWproject'])
    await page.getByRole('checkbox', { name: f, exact: true }).click();
  await page.getByRole('button', { name: /^Stems/ }).click();
  await expect(page.locator('.outrow').first()).toContainText('3 stems (zip)');
  await page.getByTestId('bounce').click();
  await expect.poll(() => files.size, { timeout: 150_000 }).toBe(1);
  const zip = files.get('Null Test stems.zip')!;
  // the zip's central directory: entry count and offset from its end record, then each entry's name
  const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  const names: string[] = [];
  for (let k = 0, o = zip.readUInt32LE(eocd + 16); k < zip.readUInt16LE(eocd + 10); k++) {
    const n = zip.readUInt16LE(o + 28);
    names.push(zip.toString('utf8', o + 46, o + 46 + n));
    o += 46 + n + zip.readUInt16LE(o + 30) + zip.readUInt16LE(o + 32);
  }
  expect(names).toHaveLength(3);
  expect(names.every((n) => n.endsWith('.flac'))).toBe(true);
  expect(names[0]).toMatch(/^01 /);
});
