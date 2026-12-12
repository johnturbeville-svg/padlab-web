import { expect, test, type Page } from '@playwright/test';

// FILE menu, IMPORT MIDI into this song, drag & drop, other programs' projects (PARITY_PLAN batch 6).

/** A one-track MIDI file: a C-E-G arpeggio on channel 1 (program 0), quarter notes at 480 PPQ. */
function midi(): Buffer {
  const ev = [
    0, 0x90, 60, 100, 0x83, 0x60, 0x80, 60, 0, 0, 0x90, 64, 100, 0x83, 0x60, 0x80, 64, 0, 0, 0x90, 67, 100,
    0x83, 0x60, 0x80, 67, 0, 0, 0xff, 0x2f, 0,
  ];
  const head = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 1, 0xe0];
  return Buffer.from([...head, 0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, ev.length, ...ev]);
}
/* eslint-disable @typescript-eslint/no-explicit-any -- song data read back from the page */
const song = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as { padlab: { store: { get(): any } } }).padlab.store.get());
/* eslint-enable @typescript-eslint/no-explicit-any */

test('FILE ▾ IMPORT MIDI adds the file to this song as a new Pattern on ROW 1, one undo step', async ({
  page,
}) => {
  await page.goto('/?debug');
  const before = (await song(page)).blocks.length;
  await page.getByRole('button', { name: 'FILE ▾' }).click();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('menuitemcheckbox', { name: /^IMPORT MIDI/ }).click(),
  ]);
  await chooser.setFiles({ name: 'Arp.mid', mimeType: 'audio/midi', buffer: midi() });
  const report = page.getByRole('dialog', { name: 'Import report' });
  await expect(report).toContainText('1 new Pattern (1 bar) placed on ROW 1');
  await expect(report).toContainText('Played on tracks you had'); // the starter's unused piano plays it
  await page.getByRole('button', { name: 'OK' }).click();
  const s = await song(page);
  expect(s.blocks).toHaveLength(before + 1);
  expect(s.blocks.at(-1).name).toBe('Arp 1');
  await page.keyboard.press('Control+z');
  expect((await song(page)).blocks).toHaveLength(before);
});

test('a MIDI file dropped on the window is imported into this song', async ({ page }) => {
  await page.goto('/?debug');
  const bytes = [...midi()];
  await page.evaluate((b) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(b)], 'Dropped.mid', { type: 'audio/midi' }));
    for (const type of ['dragenter', 'dragover', 'drop'])
      document.body.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, bytes);
  await expect(page.getByRole('dialog', { name: 'Import report' })).toContainText('DROPPED.MID');
  expect((await song(page)).blocks.at(-1).name).toBe('Dropped 1');
});

test('OPEN takes a REAPER project as a new song and says what came across', async ({ page }) => {
  // the plain file chooser (as on Android): Playwright can't answer Chrome's Open dialog
  await page.addInitScript(() => delete (window as { showOpenFilePicker?: unknown }).showOpenFilePicker);
  await page.goto('/');
  const rpp = `<REAPER_PROJECT 0.1 "7.0" 0
  TEMPO 96 4 4
  <TRACK
    NAME "Strings"
    <ITEM
      POSITION 0
      LENGTH 2.5
      <SOURCE MIDI
        HASDATA 1 960 QN
        E 0 90 3c 60
        E 3840 80 3c 00
      >
    >
  >
>`;
  await page.getByRole('button', { name: 'FILE ▾' }).click();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('menuitemcheckbox', { name: /^OPEN/ }).click(),
  ]);
  await chooser.setFiles({ name: 'Film.rpp', mimeType: 'text/plain', buffer: Buffer.from(rpp) });
  const report = page.getByRole('dialog', { name: 'Import report' });
  await expect(report).toContainText('REAPER project, 96.0 BPM');
  await expect(report).toContainText('Strings → String Ensemble 1');
  await page.getByRole('button', { name: 'OK' }).click();
  await expect(page.locator('.lcds')).toContainText('96');
});
