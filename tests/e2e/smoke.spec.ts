import { expect, test } from '@playwright/test';

test('app is cross-origin isolated and the engine starts', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'CLOUD' }).click();
  await expect(page.getByTestId('isolated')).toHaveText('YES');
  await page.getByTestId('start-audio').click();
  await expect(page.getByTestId('engine-mode')).toHaveText(/WASM|FALLBACK/);
  if (process.env.CI) await expect(page.getByTestId('engine-mode')).toHaveText('WASM');
});

test('F-keys switch screens', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /BEAT GRID/ }).waitFor();
  await page.keyboard.press('F7');
  await expect(page.getByRole('button', { name: 'PLACE' })).toBeVisible();
  await page.keyboard.press('F9');
  await expect(page.getByRole('button', { name: 'FADERS TO 0 dB' })).toBeVisible();
});

test('zoom is saved on this device', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await page.reload();
  await expect(page.getByTestId('zoom')).toHaveText('110%');
});
