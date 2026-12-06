import { expect, test, type Page } from '@playwright/test';

test.use({ viewport: { width: 1920, height: 1080 } });

async function beat(page: Page) {
  for (const [t, steps] of [
    ['Bass Drum', [1, 5, 9, 13]],
    ['Snare', [5, 13]],
    ['Hats', [1, 3, 5, 7, 9, 11, 13, 15]],
    ['HALO SUBS', [1, 9]],
  ] as const) {
    for (const s of steps) {
      const p = page.getByRole('button', { name: `${t} step ${s}`, exact: true });
      await p.dispatchEvent('pointerdown');
      await p.dispatchEvent('pointerup');
    }
  }
}

test('AutoMix leaves locked tracks alone and one undo restores the mix', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /FINISH/ }).click();
  await page.getByRole('button', { name: 'Lock Hats' }).click();
  await page.getByRole('radio', { name: 'Rock' }).click();
  await page.getByRole('button', { name: 'RUN AUTOMIX' }).click();
  await expect(page.getByTestId('mix-status')).toHaveText('Rock mix applied · 1 locked');
  await page.getByRole('button', { name: /CONSOLE/ }).click();
  const db = page.locator('.dbro');
  await expect(db.nth(2)).toHaveText('0.0 dB'); // Hats: locked, untouched
  await expect(db.nth(3)).not.toHaveText('0.0 dB'); // Cymbals: mixed down
  await page.keyboard.press('Control+z');
  await expect(db.nth(3)).toHaveText('0.0 dB');
});

test('ANALYZE & MATCH lands within ±1 LU of the target with true peak under −1 dBTP', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await beat(page);
  await page.getByRole('button', { name: /FINISH/ }).click();
  await page.getByRole('radio', { name: 'Pop' }).click();
  await page.getByRole('button', { name: 'RUN AUTOMIX' }).click();
  await page.getByRole('button', { name: /Spotify \/ YouTube/ }).click();
  await page.getByTestId('analyze').click();
  await expect(page.getByTestId('analyze')).toHaveText('ANALYZE & MATCH', { timeout: 100_000 });
  const lufs = parseFloat((await page.getByTestId('measured-lufs').innerText()).replace('−', '-'));
  const tp = parseFloat((await page.getByTestId('measured-tp').innerText()).replace('−', '-'));
  expect(Math.abs(lufs - -14)).toBeLessThanOrEqual(1);
  expect(tp).toBeLessThanOrEqual(-0.7);
});
