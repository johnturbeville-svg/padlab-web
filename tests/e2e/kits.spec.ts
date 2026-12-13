import { expect, test } from '@playwright/test';

// Kit Samples: John's own drum samples folder plays the GM kits (the folder picker is stood in for here).
test('a Kit Samples folder: its pieces play the kits, are kept after a reload, FORGET goes back to PADLAB’s own', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const wav = () => {
      const n = 4800,
        b = new DataView(new ArrayBuffer(44 + n * 2));
      const s = (o: number, t: string) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
      s(0, 'RIFF');
      b.setUint32(4, 36 + n * 2, true);
      s(8, 'WAVEfmt ');
      b.setUint32(16, 16, true);
      b.setUint16(20, 1, true);
      b.setUint16(22, 1, true);
      b.setUint32(24, 48000, true);
      b.setUint32(28, 96000, true);
      b.setUint16(32, 2, true);
      b.setUint16(34, 16, true);
      s(36, 'data');
      b.setUint32(40, n * 2, true);
      for (let i = 0; i < n; i++)
        b.setInt16(44 + i * 2, Math.round(8000 * Math.sin(i / 10) * (1 - i / n)), true);
      return new Uint8Array(b.buffer);
    };
    const file = (name: string) => ({ kind: 'file', name, getFile: async () => new File([wav()], name) });
    const dir = (name: string, kids: { name: string }[]) => ({
      kind: 'directory',
      name,
      async *entries() {
        for (const k of kids) yield [k.name, k];
      },
      queryPermission: async () => 'granted',
      requestPermission: async () => 'granted',
    });
    const root = dir('My Drums', [
      file('36 Kick Test v1.wav'),
      file('38 Snare Test v1.wav'),
      dir('Kit 2 808', [file('36 Kick 808 v1.wav')]),
      dir('Extras', [file('Perc Shaker 01.wav')]),
    ]);
    (window as unknown as { showDirectoryPicker: () => Promise<unknown> }).showDirectoryPicker = async () =>
      root;
  });
  await page.goto('/?debug');
  type W = {
    padlab: {
      resolve(i: number): number | undefined;
      store: {
        edit(l: string, f: (d: { tracks: { instrument: { type: string; id: string } }[] }) => void): void;
      };
    };
  };
  // Kit 2 (808) is synthesised until a folder gives it samples
  await page.evaluate(() =>
    (globalThis as unknown as W).padlab.store.edit('808 kick', (d) => {
      d.tracks[0]!.instrument = { type: 'kit', id: 'kit2:36' };
    }),
  );
  await page.getByTestId('play').click(); // starts the engine
  await page.getByTestId('stop').click();
  expect(await page.evaluate(() => (globalThis as unknown as W).padlab.resolve(0))).toBeUndefined();
  await page.keyboard.press('F8');
  await page.getByRole('button', { name: 'CHOOSE FOLDER…' }).click();
  await expect(page.getByTestId('kit-samples')).toContainText(
    '“My Drums”: 3 kit pieces (own folders for Kit 2)',
  );
  await expect
    .poll(() => page.evaluate(() => (globalThis as unknown as W).padlab.resolve(0)))
    .toBeGreaterThan(0);
  // a new song's default kick stands for Kit 1's kick: the folder's own kick replaces it too
  await page.evaluate(() =>
    (globalThis as unknown as W).padlab.store.edit('default kick', (d) => {
      d.tracks[0]!.instrument = { type: 'sampler', id: 'drum-kick-2' };
    }),
  );
  await expect
    .poll(() =>
      page.evaluate(() => {
        const p = (globalThis as unknown as W).padlab;
        return p.resolve(0) !== undefined && p.resolve(0) === p.resolve(1); // the same instrument as the folder's snare
      }),
    )
    .toBe(true);
  // PADLAB kept copies: after a reload they play with no folder to pick or allow
  await page.reload();
  await page.evaluate(() =>
    (globalThis as unknown as W).padlab.store.edit('808 kick', (d) => {
      d.tracks[0]!.instrument = { type: 'kit', id: 'kit2:36' };
    }),
  );
  await page.getByTestId('play').click();
  await page.getByTestId('stop').click();
  await expect
    .poll(() => page.evaluate(() => (globalThis as unknown as W).padlab.resolve(0)))
    .toBeGreaterThan(0);
  await page.keyboard.press('F8');
  await expect(page.getByTestId('kit-samples')).toContainText('“My Drums”: 3 kit pieces');
  await page.getByRole('button', { name: 'FORGET SAMPLES' }).click();
  await expect(page.getByTestId('kit-samples')).toContainText('Off');
  await expect
    .poll(() => page.evaluate(() => (globalThis as unknown as W).padlab.resolve(0)))
    .toBeUndefined();
  await page.reload();
  await expect(page.getByTestId('play')).toBeVisible();
  await page.keyboard.press('F8');
  await expect(page.getByTestId('kit-samples')).toContainText('Off');
});

test('CHOOSE FILES… (tablets): named one-shots like Kick_001.wav become kit pieces', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('play')).toBeVisible(); // F8 only works once the app is up
  await page.keyboard.press('F8');
  await expect(page.getByTestId('kit-samples')).toBeVisible();
  const wav = Buffer.alloc(44 + 960);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + 960, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(48000, 24);
  wav.writeUInt32LE(96000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(960, 40);
  await page.getByTestId('kit-files').setInputFiles(
    ['Kick_001.wav', 'Kick_002.wav', 'Snare_001.wav', 'Riser_001.wav'].map((name) => ({
      name,
      mimeType: 'audio/wav',
      buffer: wav,
    })),
  );
  await expect(page.getByTestId('kit-samples')).toContainText('“4 files”: 2 kit pieces, kept in PADLAB.');
});
