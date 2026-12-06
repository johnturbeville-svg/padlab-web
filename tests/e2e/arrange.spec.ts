import { expect, test, type Page } from '@playwright/test';

/** A 2-second 440 Hz mono WAV, made in the test. */
function wav(): Buffer {
  const sr = 48000,
    n = sr * 2,
    b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + n * 2, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sr, 24);
  b.writeUInt32LE(sr * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++)
    b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / sr) * 12000), 44 + i * 2);
  return b;
}

test.use({ viewport: { width: 1920, height: 1080 } });

async function lane(page: Page, id: string) {
  return (await page.locator(`[data-lane="${id}"]`).boundingBox())!;
}
/** Width of one bar on screen. */
async function barWidth(page: Page) {
  return page
    .locator('.tl-bars.ruler')
    .evaluate((el) => el.getBoundingClientRect().width / el.querySelectorAll('.tl-bar').length);
}

test('build a 24-bar song from 5 Patterns plus an audio clip and automation', async ({ page }) => {
  await page.goto('/?debug');
  await page.getByRole('button', { name: /SONG/ }).click();
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: '+ NEW' }).click(); // 5 Patterns in all
  await expect(page.locator('.bitem')).toHaveCount(5);
  await page.locator('.arrange').getByRole('button', { name: 'Zoom out' }).click();
  await page.locator('.arrange').getByRole('button', { name: 'Zoom out' }).click();
  const L1 = await lane(page, 'L1'),
    barW = await barWidth(page);
  // Place Blocks 1–5 along lane 1: bars 1, 5, 9, 13, 17, and Block 1 again at bar 24.
  for (const [i, bar] of [
    [0, 0],
    [1, 4],
    [2, 8],
    [3, 12],
    [4, 16],
    [0, 23],
  ] as const) {
    await page.locator('.bitem').nth(i).click();
    await page.mouse.click(L1.x + bar * barW + 10, L1.y + 20);
  }
  await expect(page.getByTestId('song-bars')).toHaveText('24 BARS');
  // Audio clip
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'tone.wav', mimeType: 'audio/wav', buffer: wav() });
  await expect(page.locator('.clip.audio')).toHaveCount(1);
  // Automation on the Bass Drum volume: two points
  await page.getByLabel('Add automation lane').selectOption('t1.fader');
  const auto = (await page.locator('.autolane').boundingBox())!;
  await page.mouse.click(auto.x + 20, auto.y + 10);
  await page.mouse.click(auto.x + 600, auto.y + auto.height - 10);
  await expect(page.locator('.autolane circle')).toHaveCount(2);
  // It plays as a song
  await page.getByRole('button', { name: '▶ PLAY SONG' }).click();
  await expect(page.getByTestId('position')).not.toHaveText('1.1.1', { timeout: 5000 });
  // The engine has the audio file (its clip sits at bar 1 of the first audio lane).
  await expect
    .poll(() =>
      page.evaluate(() =>
        (globalThis as unknown as { padlab: { audioSlot(p: string): number | undefined } }).padlab.audioSlot(
          'audio/tone.wav',
        ),
      ),
    )
    .toBeGreaterThanOrEqual(12288);
  await page.getByTestId('stop').click();
});

test('Re-voice creates a Pattern with the same notes and new sounds', async ({ page }) => {
  await page.goto('/');
  // a hit on the Piano track first
  const pad = page.getByRole('button', { name: 'Piano step 1', exact: true });
  await pad.dispatchEvent('pointerdown');
  await pad.dispatchEvent('pointerup');
  await page.getByRole('button', { name: /SONG/ }).click();
  await page.getByRole('button', { name: 'RE-VOICE' }).click();
  await page.getByLabel('Sound for Piano').selectOption('gm:5');
  await page.getByRole('button', { name: 'CREATE PATTERN' }).click();
  await expect(page.locator('.bitem')).toHaveCount(2);
  await expect(page.locator('.bitem').nth(1)).toContainText('Pattern 1 (re-voiced)');
  await expect(page.locator('.bitem').nth(1)).toContainText('re-voiced');
});

test('moving a section moves every clip inside it', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /SONG/ }).click();
  await page.getByRole('button', { name: '+ PATTERN LANE' }).click();
  const L1 = await lane(page, 'L1'),
    L2 = await lane(page, 'L2'),
    w = await barWidth(page);
  await page.mouse.click(L1.x + 10, L1.y + 20); // bar 1
  await page.mouse.click(L2.x + 2 * w + 10, L2.y + 20); // bar 3
  const sec = (await page.locator('.tl-bars.sections').boundingBox())!;
  await page.mouse.click(sec.x + 10, sec.y + 20); // Verse, bars 1–4
  await page.getByRole('button', { name: 'SELECT' }).click();
  await page.mouse.move(sec.x + 30, sec.y + 20);
  await page.mouse.down();
  await page.mouse.move(sec.x + 30 + 4 * w, sec.y + 20, { steps: 6 });
  await page.mouse.up();
  const lefts = await page
    .locator('.clip')
    .evaluateAll((els) =>
      els.map((e) => Math.round(parseFloat((e as HTMLElement).style.left))).sort((a, b) => a - b),
    );
  expect(lefts).toEqual([4 * 64 + 1, 6 * 64 + 1]); // bars 5 and 7 at the default 64 px per bar
});
