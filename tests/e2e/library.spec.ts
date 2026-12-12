import { expect, test } from '@playwright/test';

test('typing "bass" finds HALO SUBS, GM basses and bass presets', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /SOUNDS/ }).click();
  await page.getByLabel('Search the library').fill('bass');
  const rows = page.locator('.lib-row');
  await expect(rows.filter({ hasText: 'HALO SUBS' })).toHaveCount(1);
  await expect(rows.filter({ hasText: 'Electric Bass (finger)' })).toHaveCount(1);
  await expect(rows.filter({ hasText: 'Bass Even' })).toHaveCount(1);
  await expect(rows.filter({ hasText: 'Grand Piano' })).toHaveCount(0);
});

test('hearting in another screen shows under ♥ Hearted, and SOUNDS adds a new track', async ({ page }) => {
  await page.goto('/');
  await page.locator('.bg-strip', { hasText: 'Piano' }).first().locator('.txt').click({ button: 'right' });
  await page
    .locator('.sp-item.on')
    .getByRole('button', { name: /^Heart / })
    .click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('F8');
  await page.getByRole('button', { name: /♥ Hearted/ }).click();
  const row = page.locator('.lib-row').first();
  await expect(page.locator('.lib-row')).toHaveCount(1);
  await row.click();
  await expect(page.getByTestId('lib-detail')).toContainText('HEARTED');
  await page.getByRole('button', { name: /Everything/ }).click();
  await page.getByLabel('Search the library').fill('Cello');
  await page.locator('.lib-row', { hasText: 'Cello' }).first().getByRole('button', { name: 'ADD' }).click();
  await page.getByRole('button', { name: '+ NEW TRACK' }).click();
  await page.keyboard.press('F6');
  await expect(page.locator('.bg-strip', { hasText: 'Cello' })).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect(page.locator('.bg-strip', { hasText: 'Cello' })).toHaveCount(0);
});

test('effects and presets go on a track; ▶ previews a sound', async ({ page }) => {
  await page.goto('/');
  // the F-keys work once the app has started (a key pressed during the first paint can be missed)
  await expect(async () => {
    await page.keyboard.press('F8');
    await expect(page.getByLabel('Search the library')).toBeVisible({ timeout: 1000 });
  }).toPass();
  await page.getByLabel('Search the library').fill('vocal plate');
  await page.locator('.lib-row', { hasText: 'Vocal Plate' }).first().click();
  await page.getByLabel('Track').selectOption({ label: 'Sustained Strings' });
  await page.getByRole('button', { name: 'ADD TO SUSTAINED STRINGS' }).click();
  await expect(page.locator('.pl-hintbar')).toContainText(/Added Reverb “Vocal Plate” to Sustained Strings/);
  await page.getByLabel('Search the library').fill('acoustic grand');
  const play = page.getByRole('button', { name: 'Preview Acoustic Grand Piano' });
  await play.click();
  await expect(play).toHaveText('■');
});

test('Ctrl+K searches everything from any screen', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('Control+k');
  await page.getByLabel('Search everything').fill('notes');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: '+ ADD SECTION' })).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.getByLabel('Search everything').fill('halo');
  await page.locator('.cmd-item', { hasText: '808 sub bass' }).click();
  await expect(page.getByTestId('lib-detail')).toContainText('HALO SUBS');
});
