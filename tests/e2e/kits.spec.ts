import { expect, test } from '@playwright/test';

// Kit Samples: John's own drum samples folder plays the GM kits (the folder picker is stood in for here).
test('a Kit Samples folder: its pieces play the kits, FORGET goes back to PADLAB’s own', async ({ page }) => {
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
  await page.getByRole('button', { name: 'FORGET FOLDER' }).click();
  await expect(page.getByTestId('kit-samples')).toContainText('Off');
  await expect
    .poll(() => page.evaluate(() => (globalThis as unknown as W).padlab.resolve(0)))
    .toBeUndefined();
});
