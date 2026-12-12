import { expect, test, type Page } from '@playwright/test';

// John (2026-12-12): after HIDE BOTTOM there must be no blank band; the work area grows to the bottom of the screen.
const SIZES = [
  { size: 'Latitude', viewport: { width: 1280, height: 720 }, touch: 'off' },
  { size: 'Fold in Touch Mode', viewport: { width: 840, height: 760 }, touch: 'on' },
];
const SCREENS = [
  { key: 'F6', area: '.bg-grid' }, // BEAT GRID
  { key: 'F7', area: '.pgr-box' }, // PIANO GRID
  { key: 'F5', area: '.arr-tl' }, // SONG
];
const gap = (page: Page, q: string) =>
  page.evaluate((s) => innerHeight - document.querySelector(s)!.getBoundingClientRect().bottom, q);

for (const { size, viewport, touch } of SIZES)
  test.describe(size, () => {
    test.use({ viewport });
    test('HIDE BOTTOM: the grid reaches the bottom of the screen', async ({ page }) => {
      await page.addInitScript((t) => localStorage.setItem('padlab.touchMode', t), touch);
      await page.goto('/');
      for (const { key, area } of SCREENS) {
        await page.keyboard.press(key);
        await page.locator(area).waitFor();
        await page.getByRole('button', { name: '▾ HIDE BOTTOM' }).click();
        await expect.poll(() => gap(page, area), { message: `${key} ${area}` }).toBeLessThan(40);
        await page.getByRole('button', { name: '▾ HIDE TOP' }).click();
        await expect.poll(() => gap(page, area), { message: `${key} top folded` }).toBeLessThan(40);
        // both folded: it fills the screen without hanging off it, and the page does not scroll
        await expect.poll(() => gap(page, area)).toBeGreaterThanOrEqual(0);
        expect(
          await page.evaluate(() => document.documentElement.scrollHeight - innerHeight),
        ).toBeLessThanOrEqual(1);
        await page.getByRole('button', { name: '▸ SHOW TOP' }).click();
        await page.getByRole('button', { name: '▸ SHOW BOTTOM' }).click();
      }
    });
  });
