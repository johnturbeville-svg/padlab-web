import { expect, test } from '@playwright/test';

test('typing F-Dm-Am7-Asus4- and PLACE writes the chords', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /PIANO GRID/ }).click();
  await page.getByLabel('Chords to place').fill('F-Dm-Am7-Asus4-');
  await expect(page.locator('.chipc')).toHaveText(['F', 'Dm', 'Am7', 'Asus4']);
  await page.getByRole('button', { name: 'PLACE' }).click();
  const grid = page.getByTestId('notes');
  await expect(grid).toHaveAttribute('data-notes', '13'); // 3 + 3 + 4 + 3
  await expect(grid).toHaveAttribute('data-chords', 'F Dm Am7 Asus4');
  await page.keyboard.press('Control+z');
  await expect(grid).toHaveAttribute('data-notes', '0');
});

test('unknown chords show orange and are skipped', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /PIANO GRID/ }).click();
  await page.getByLabel('Chords to place').fill('C-Hx-G');
  await expect(page.locator('.chipc.bad')).toHaveText('Hx');
});

test('draw a note with the mouse, then erase it', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /PIANO GRID/ }).click();
  const grid = page.getByTestId('notes');
  const box = (await grid.boundingBox())!;
  const wrap = page.locator('.pg-wrap');
  const wb = (await wrap.boundingBox())!;
  const x = box.x + 30,
    y = Math.max(box.y, wb.y + 80) + 6;
  await page.mouse.click(x, y);
  await expect(grid).toHaveAttribute('data-notes', '1');
  await page.keyboard.press('d');
  await page.mouse.click(x + 2, y);
  await expect(grid).toHaveAttribute('data-notes', '0');
});
