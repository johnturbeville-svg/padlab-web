import { expect, test } from '@playwright/test';

// The fake microphone (a beep) stands in for an audio interface.
test.use({
  launchOptions: {
    executablePath: process.env.PW_CHROMIUM || undefined,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  },
  permissions: ['microphone'],
});

type Dbg = { padlab: { store: { get(): any } } }; // eslint-disable-line @typescript-eslint/no-explicit-any

test('arm an audio row, loop 2 bars, ● REC and PLAY: every pass becomes a take', async ({ page }) => {
  await page.goto('/?debug');
  await page.getByRole('button', { name: 'Bass Drum step 1', exact: true }).click();
  await page.getByRole('button', { name: /SONG/ }).first().click();
  const r = (await page.locator('[data-row="b0"]').boundingBox())!;
  const ru = (await page.locator('.tl-bars.ruler').boundingBox())!,
    w = ru.width / 256;
  await page.mouse.click(r.x + 5, r.y + 10);
  await page.mouse.click(r.x + w + 5, r.y + 10);
  await page.getByRole('button', { name: '+ AUDIO ROW' }).click();
  await page.mouse.move(ru.x + 5, ru.y + 10);
  await page.mouse.down();
  await page.mouse.move(ru.x + 2 * w + 2, ru.y + 10, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByTestId('loop-lcd')).toHaveText('1-2');
  await page.getByRole('button', { name: 'Record arm Audio 1' }).click();
  await expect(page.locator('.arr-status')).toContainText('armed');
  await page.getByTestId('rec').click();
  await page.getByRole('button', { name: /PLAY/ }).first().click();
  await page.waitForTimeout(8600); // two passes of 2 bars at 120 BPM, and a bit
  await page.getByTestId('stop').click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (globalThis as unknown as Dbg).padlab.store
            .get()
            .arrange.lanes.find((l: { type: string }) => l.type === 'audio').takes?.length ?? 0,
      ),
    )
    .toBeGreaterThanOrEqual(2);
  const lane = await page.evaluate(() =>
    (globalThis as unknown as Dbg).padlab.store
      .get()
      .arrange.lanes.find((l: { type: string }) => l.type === 'audio'),
  );
  expect(lane.takes[0].startBar).toBeCloseTo(0, 2);
  expect(lane.takes[0].lengthBars).toBeCloseTo(2, 1);
  await page.getByRole('button', { name: 'Takes on Audio 1' }).click();
  await expect(page.locator('[data-kind="take"]')).toHaveCount(lane.takes.length);
});
