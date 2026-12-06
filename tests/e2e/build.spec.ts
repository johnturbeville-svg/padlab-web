import { expect, test, type Page } from '@playwright/test';

/** A tap: pointer down on the pad, pointer up again. */
async function tap(page: Page, track: string, step: number) {
  const p = page.getByRole('button', { name: `${track} step ${step}`, exact: true });
  await p.dispatchEvent('pointerdown');
  await p.dispatchEvent('pointerup');
}

test('make a 1-bar beat by tapping pads, then undo a hit', async ({ page }) => {
  await page.goto('/');
  for (const s of [1, 9]) await tap(page, 'Bass Drum', s);
  for (const s of [5, 13]) await tap(page, 'Snare', s);
  for (let s = 1; s <= 16; s += 2) await tap(page, 'Hats', s);
  await expect(page.locator('.pl-pad.lit')).toHaveCount(12);
  await page.keyboard.press('Control+z');
  await expect(page.locator('.pl-pad.lit')).toHaveCount(11);
});

test('Clear All Mutes is one undoable step', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Mute Bass Drum' }).click();
  await page.getByRole('button', { name: 'Mute Snare' }).click();
  await expect(page.getByRole('button', { name: /CLEAR ALL MUTES \(2\)/ })).toBeVisible();
  await page.getByRole('button', { name: /CLEAR ALL MUTES/ }).click();
  await expect(page.getByRole('button', { name: 'Mute Bass Drum' })).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Control+z');
  await expect(page.getByRole('button', { name: /CLEAR ALL MUTES \(2\)/ })).toBeVisible();
});

test('swing settings save with the song', async ({ page }) => {
  await page.goto('/');
  await page.locator('.tstrip', { hasText: 'Hats' }).click();
  await page.getByRole('button', { name: 'SWING OFF' }).click();
  await page.getByRole('button', { name: 'SWING up' }).click();
  await page.keyboard.press('F5'); // screen change → autosave
  await page.keyboard.press('F6');
  await page.waitForTimeout(800);
  await page.reload();
  await page.getByRole('button', { name: 'CONTINUE THIS SONG' }).click();
  await page.locator('.tstrip', { hasText: 'Hats' }).click();
  await expect(page.getByRole('button', { name: 'SWING ON' })).toBeVisible();
  await expect(page.locator('.pl-knob', { hasText: 'SWING' }).locator('.pl-knob-lcd')).toHaveText('31%');
});
