import { expect, test, type Page } from '@playwright/test';

// LIVE PADS (batch 4): kit, chords, note pads, KEYS + PC keyboard, REPEAT / ARP in the engine, recording into the
// Pattern (REPLACE / OVERDUB / FILL GAPS), CAPTURE and a MIDI keyboard.
test.use({ viewport: { width: 1280, height: 800 } });

/* eslint-disable @typescript-eslint/no-explicit-any -- song data read back from the page */
type Dbg = {
  padlab: {
    store: { get(): any; edit(label: string, fn: (d: any) => void): void };
    getEngine(): any;
    midi(bytes: number[]): void;
  };
};
/* eslint-enable @typescript-eslint/no-explicit-any */
const song = (page: Page) => page.evaluate(() => (globalThis as unknown as Dbg).padlab.store.get());
const fired = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as Dbg).padlab.getEngine()?.status().liveCount ?? 0);
const open = async (page: Page) => {
  await page.goto('/?debug');
  await expect(async () => {
    await page.keyboard.press('F2');
    await expect(page.locator('.livepads')).toBeVisible({ timeout: 1000 });
  }).toPass();
};
/** Press and hold a pad with the mouse for `ms`. */
const hold = async (page: Page, name: string, ms: number) => {
  const b = (await page.getByRole('button', { name, exact: true }).first().boundingBox())!; // the grid repeats notes
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
};

test('F2 opens LIVE PADS: the kit, the key’s 8 chords, note pads in the key and KEYS', async ({ page }) => {
  await open(page);
  await expect(page.getByRole('button', { name: 'SNARE', exact: true })).toBeVisible();
  await expect(page.locator('.lp-chord b')).toHaveText(['Am', 'Bdim', 'C', 'Dm', 'Em', 'F', 'G', 'Am']);
  await expect(page.locator('.lp-note')).toHaveCount(32);
  await expect(page.getByRole('button', { name: 'Key C3' })).toBeVisible();
  // a pad lights while it is held
  const b = (await page.getByRole('button', { name: 'Note A3' }).boundingBox())!;
  await page.mouse.move(b.x + 10, b.y + 10);
  await page.mouse.down();
  await expect(page.getByRole('button', { name: 'Note A3' })).toHaveClass(/lit/);
  await expect(page.getByRole('button', { name: 'CRASH 2' })).not.toHaveClass(/lit/); // same note number, but not a drum
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'Note A3' })).not.toHaveClass(/lit/);
});

test('the PC keyboard plays with the Windows map; Z / X change the octave', async ({ page }) => {
  await open(page);
  await page.keyboard.down('s'); // D3
  await expect(page.getByRole('button', { name: 'Key D3' })).toHaveClass(/lit/);
  await page.keyboard.up('s');
  await expect(page.getByRole('button', { name: 'Key D3' })).not.toHaveClass(/lit/);
  await page.keyboard.press('x');
  await expect(page.locator('.lp-oct .pl-lcd-v')).toHaveText('C4');
  await expect(page.getByRole('button', { name: 'Key C4' }).first()).toBeVisible();
  await page.keyboard.press('z');
  await expect(page.locator('.lp-oct .pl-lcd-v')).toHaveText('C3');
});

test('REPEAT retriggers a held pad in the engine; ARP walks a held chord', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Note A3' }).click(); // starts the audio engine
  await expect
    .poll(() => page.evaluate(() => !!(globalThis as unknown as Dbg).padlab.getEngine()))
    .toBe(true);
  await page.getByRole('button', { name: 'REPEAT' }).click();
  const n0 = await fired(page);
  await hold(page, 'SNARE', 700); // 1/16 at 120 BPM = 8 per second
  const n1 = await fired(page);
  expect(n1 - n0).toBeGreaterThanOrEqual(4);
  await page.waitForTimeout(300);
  expect(await fired(page)).toBe(n1); // stops on release
  await page.getByRole('button', { name: 'REPEAT' }).click();
  await page.getByRole('button', { name: 'ARP', exact: true }).click();
  await hold(page, 'Chord Am', 700);
  expect((await fired(page)) - n1).toBeGreaterThanOrEqual(4);
});

test('● REC in PATTERN mode records the pads into the Pattern, one undo step per pass', async ({ page }) => {
  await open(page);
  await page.evaluate(() =>
    (globalThis as unknown as Dbg).padlab.store.edit('empty', (d) => {
      d.blocks[0].parts = [];
    }),
  );
  await page.getByRole('button', { name: 'Note A3' }).click(); // engine on, once the song's sounds are in it
  await page.waitForFunction(() =>
    (globalThis as unknown as { padlab: { getEngine(): unknown } }).padlab.getEngine(),
  );
  await page.keyboard.press('r');
  await expect(page.getByTestId('rec')).toHaveClass(/on/);
  await page.keyboard.press('Space');
  await page.waitForTimeout(400);
  for (let k = 0; k < 4; k++) {
    await hold(page, 'SNARE', 60);
    await page.waitForTimeout(200);
  }
  await hold(page, 'Note C4', 300);
  await page.keyboard.press('Space'); // STOP ends the pass
  await expect
    .poll(async () => {
      const s = await song(page);
      return s.blocks[0].parts.reduce(
        (n: number, p: { steps: unknown[]; notes: unknown[] }) => n + p.steps.length + p.notes.length,
        0,
      );
    })
    .toBeGreaterThanOrEqual(3);
  const s = await song(page);
  const snare = s.tracks.find((t: { name: string }) => t.name === 'Snare');
  expect(
    s.blocks[0].parts.find((p: { trackId: string }) => p.trackId === snare.id).steps.length,
  ).toBeGreaterThanOrEqual(2);
  await page.keyboard.press('r');
  await expect(page.getByTestId('rec')).not.toHaveClass(/on/);
  await page.keyboard.press('Control+z');
  await expect(page.locator('.pl-hintbar')).toContainText(/Undone: Record into Pattern 1 \(pass \d\)/);
});

test('arming REC on a Pattern with notes asks how; right-click ● REC sets the mode and quantize', async ({
  page,
}) => {
  await open(page);
  await page.evaluate(() =>
    (globalThis as unknown as Dbg).padlab.store.edit('a note', (d) => {
      d.blocks[0].parts.push({
        trackId: d.tracks[9].id,
        steps: [],
        notes: [{ pitch: 60, start: 0, length: 1, vel: 90 }],
      });
    }),
  );
  await page.keyboard.press('r');
  await expect(page.locator('.pl-menu')).toContainText('has notes. Record how?');
  await page.getByRole('menuitemcheckbox', { name: /REPLACE/ }).click();
  await expect(page.locator('.lp-head')).toContainText('REPLACE');
  await page.keyboard.press('r'); // off again
  await page.getByTestId('rec').click({ button: 'right' });
  await page.getByRole('menuitemcheckbox', { name: /FILL GAPS/ }).click();
  await page.getByTestId('rec').click({ button: 'right' });
  await page.getByRole('menuitemcheckbox', { name: /QUANTIZE 1\/32/ }).click();
  await expect(page.locator('.lp-head')).toContainText('FILL GAPS · 1/32');
});

test('CAPTURE turns what was just played into a new Pattern', async ({ page }) => {
  await open(page);
  for (const n of ['Note A3', 'Note C4', 'Note E4', 'Note A4']) await hold(page, n, 120);
  await page.getByRole('button', { name: 'CAPTURE' }).click();
  const s = await song(page);
  const b = s.blocks.at(-1);
  expect(b.name).toBe('Captured 1');
  expect(b.parts.flatMap((p: { notes: { pitch: number }[] }) => p.notes.map((n) => n.pitch))).toEqual([
    57, 60, 64, 69,
  ]);
  await expect(page.locator('.pl-hintbar')).toContainText('Captured 4 notes');
});

test('a MIDI keyboard plays the LIVE PADS track; the sustain pedal holds notes', async ({ page }) => {
  await open(page);
  const midi = (b: number[]) => page.evaluate((x) => (globalThis as unknown as Dbg).padlab.midi(x), b);
  const e4 = page.getByRole('button', { name: 'Note E4' }).first();
  await midi([0x90, 64, 100]);
  await expect(e4).toHaveClass(/lit/);
  await midi([0xb0, 64, 127]); // pedal down
  await midi([0x80, 64, 0]);
  await expect(e4).toHaveClass(/lit/);
  await midi([0xb0, 64, 0]); // pedal up
  await expect(e4).not.toHaveClass(/lit/);
  // with the DRUMS showing, MIDI notes are kit pieces (GM drum map)
  await page.getByRole('button', { name: /VIEW/ }).click();
  await page.getByRole('menuitemcheckbox', { name: 'DRUMS' }).click();
  await midi([0x90, 38, 100]);
  await expect(page.getByRole('button', { name: 'SNARE', exact: true })).toHaveClass(/lit/);
  await midi([0x90, 38, 0]);
});
