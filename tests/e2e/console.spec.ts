import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 1920, height: 1080 } });

test('every track has a strip with its name; renaming updates it', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /MIXER/ }).click();
  await page.locator('.strip .nm', { hasText: 'Hats' }).dblclick();
  await page.getByLabel('Rename Hats').fill('Shaker');
  await page.keyboard.press('Enter');
  await expect(page.locator('.strip .nm')).toContainText(['Bass Drum', 'Snare', 'Shaker']);
  await expect(page.locator('.strip:not(.ret):not(.master)')).toHaveCount(12);
});

test('add an effect, choose a preset, heart it, and Disable All FX bypasses it (undoable)', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: /MIXER/ }).click();
  await page.getByRole('button', { name: 'Add effect' }).first().click();
  await page.getByRole('button', { name: 'Compressor' }).click();
  await expect(page.getByRole('dialog', { name: /Compressor on Bass Drum/ })).toBeVisible();
  await page.getByRole('button', { name: 'Next preset' }).click();
  await expect(page.getByLabel('Preset', { exact: true })).toHaveValue('Punch Comp');
  await page.getByRole('button', { name: 'Heart Punch Comp' }).click();
  await expect(page.getByRole('button', { name: 'Remove heart from Punch Comp' })).toBeVisible();
  await page.getByRole('button', { name: 'DONE' }).click();
  await expect(page.locator('.ins-i').first()).toHaveText('Punch Comp');
  await page.getByRole('button', { name: 'DISABLE ALL FX' }).click();
  await expect(page.locator('.ins-i.off').first()).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(page.locator('.ins-i.off')).toHaveCount(0);
});

test('mix snapshots A and B keep two different fader settings', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /MIXER/ }).click();
  await page.getByRole('button', { name: 'SNAPSHOT B' }).click();
  await page.getByRole('button', { name: 'FADERS TO 0 dB' }).click();
  const fader = page.getByRole('slider', { name: 'Bass Drum volume' });
  await fader.focus();
  for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowDown'); // −6 dB in B
  await expect(page.locator('.dbro').first()).toHaveText('−6.0 dB');
  await page.getByRole('button', { name: 'SNAPSHOT A' }).click();
  await expect(page.locator('.dbro').first()).toHaveText('0.0 dB');
  await page.getByRole('button', { name: 'SNAPSHOT B' }).click();
  await expect(page.locator('.dbro').first()).toHaveText('−6.0 dB');
});

test('Return A opens its reverb panel and changing a preset is undoable', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /MIXER/ }).click();
  await page.getByRole('button', { name: 'Vocal Plate' }).click();
  await expect(page.getByRole('dialog', { name: /Reverb on Return A/ })).toBeVisible();
  await page.getByLabel('Preset', { exact: true }).selectOption('Big Hall');
  await expect(page.getByLabel('Preset', { exact: true })).toHaveValue('Big Hall');
  await page.getByRole('button', { name: 'DONE' }).click();
  await expect(page.getByRole('button', { name: 'Big Hall' })).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(page.getByRole('button', { name: 'Vocal Plate' })).toBeVisible();
});
