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

/** Note geometry on screen, from the song (open with ?debug). */
async function noteBoxes(page: import('@playwright/test').Page) {
  const grid = page.getByTestId('notes');
  const box = (await grid.boundingBox())!;
  const info = await page.evaluate(() => {
    const w = window as unknown as {
      padlab: {
        store: {
          get(): {
            blocks: {
              lengthSteps: number;
              stepsPerBeat: number;
              parts: { trackId: string; notes: { pitch: number; start: number; length: number }[] }[];
            }[];
          };
        };
      };
    };
    const b = w.padlab.store.get().blocks[0]!;
    const part = b.parts.find((p) => p.notes.length);
    return { beats: b.lengthSteps / b.stepsPerBeat, notes: part?.notes ?? [] };
  });
  const ppb = box.width / info.beats;
  return { box, ppb, notes: info.notes };
}

test('stretch a note from either end, move a whole selection, tap a note to delete it', async ({ page }) => {
  await page.goto('/?debug');
  await page.getByRole('button', { name: /PIANO GRID/ }).click();
  const grid = page.getByTestId('notes');
  const wb = (await page.locator('.pg-wrap').boundingBox())!;
  let g = await noteBoxes(page);
  const y = Math.max(g.box.y, wb.y + 80) + 6;
  // Two notes: at beat 1 and beat 2.
  await page.mouse.click(g.box.x + g.ppb * 1 + 4, y);
  await page.mouse.click(g.box.x + g.ppb * 2 + 4, y + 40);
  await expect(grid).toHaveAttribute('data-notes', '2');
  g = await noteBoxes(page);
  const first = g.notes.find((n) => n.start === 1)!;
  const len0 = first.length;
  // Drag the right edge out by one beat.
  const rx = g.box.x + (first.start + first.length) * g.ppb - 3;
  await page.mouse.move(rx, y);
  await page.mouse.down();
  await page.mouse.move(rx + g.ppb / 2, y, { steps: 4 });
  await page.mouse.move(rx + g.ppb, y, { steps: 4 });
  await page.mouse.up();
  g = await noteBoxes(page);
  expect(g.notes.find((n) => n.start === 1)!.length).toBeCloseTo(len0 + 1, 5);
  // Drag the left edge back by half a beat: start moves earlier, end stays.
  const lx = g.box.x + 1 * g.ppb + 3;
  await page.mouse.move(lx, y);
  await page.mouse.down();
  await page.mouse.move(lx - g.ppb / 4, y, { steps: 3 });
  await page.mouse.move(lx - g.ppb / 2, y, { steps: 3 });
  await page.mouse.up();
  g = await noteBoxes(page);
  const stretched = g.notes.find((n) => Math.abs(n.start - 0.5) < 1e-6)!;
  expect(stretched.length).toBeCloseTo(len0 + 1.5, 5);
  // Ctrl+A then drag one note: both move right by one beat together.
  const before = g.notes.map((n) => n.start).sort();
  await page.keyboard.press('Control+a');
  const mx = g.box.x + (stretched.start + stretched.length / 2) * g.ppb;
  await page.mouse.move(mx, y);
  await page.mouse.down();
  await page.mouse.move(mx + g.ppb / 2, y, { steps: 4 });
  await page.mouse.move(mx + g.ppb, y, { steps: 4 });
  await page.mouse.up();
  g = await noteBoxes(page);
  expect(g.notes.map((n) => n.start).sort()).toEqual(before.map((s) => s + 1));
  // Tap a note again (no drag) to delete it; one undo brings it back.
  const n2 = g.notes.find((n) => n.start === 3)!;
  await page.mouse.click(g.box.x + (n2.start + n2.length / 2) * g.ppb, y + 40);
  await expect(grid).toHaveAttribute('data-notes', '1');
  await page.keyboard.press('Control+z');
  await expect(grid).toHaveAttribute('data-notes', '2');
});
