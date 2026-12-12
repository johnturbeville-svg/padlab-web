import { expect, test } from '@playwright/test';

test('a progression goes to PIANO GRID as notes and chord marks', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^NOTES\s*F11$/ }).click();
  await page.getByRole('button', { name: '+ ADD SECTION' }).click();
  await page.getByLabel('Verse chords').fill('Am F C G Xyz');
  await expect(page.locator('.nb-chip')).toHaveText(['Am', 'F', 'C', 'G', 'Xyz']);
  await expect(page.locator('.nb-chip.bad')).toHaveText('Xyz');
  await page.getByRole('button', { name: 'SEND TO PIANO GRID' }).click();
  const grid = page.getByTestId('notes');
  await expect(grid).toHaveAttribute('data-chords', 'Am F C G');
  await expect(grid).toHaveAttribute('data-notes', '12');
});

test('changing the key moves notes when asked, and Force to Key follows at once', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^NOTES\s*F11$/ }).click();
  await page.getByRole('button', { name: '+ ADD SECTION' }).click();
  await page.getByLabel('Verse chords').fill('Am F');
  await page.getByRole('button', { name: 'SEND TO PIANO GRID' }).click();
  await page.getByRole('button', { name: /^NOTES\s*F11$/ }).click();
  await page.getByRole('button', { name: 'Key C', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Change the song key' })).toBeVisible();
  await page.getByRole('button', { name: 'ALSO MOVE EXISTING NOTES' }).click();
  await expect(page.getByTestId('nb-key')).toHaveText('C minor');
  await expect(page.getByLabel('Verse chords')).toHaveValue('Cm G#');
  await expect(page.locator('.lcds')).toContainText('C MIN');
  await page.keyboard.press('F7');
  await expect(page.getByTestId('notes')).toHaveAttribute('data-chords', 'Cm G#');
  await expect(page.getByLabel('Force to Key root')).toContainText(/^ROOT ▾\s*C$/);
  // One undo puts the key and the notes back.
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('notes')).toHaveAttribute('data-chords', 'Am F');
});

test('key lock only leaves the notes alone; tap tempo sets the BPM', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^NOTES\s*F11$/ }).click();
  await page.getByRole('button', { name: '+ ADD SECTION' }).click();
  await page.getByLabel('Verse chords').fill('Am');
  await page.getByRole('button', { name: 'SEND TO PIANO GRID' }).click();
  await page.getByRole('button', { name: /^NOTES\s*F11$/ }).click();
  await page.getByRole('button', { name: 'MAJOR' }).click();
  await page.getByRole('button', { name: 'CHANGE KEY LOCK ONLY' }).click();
  await expect(page.getByTestId('nb-key')).toHaveText('A major');
  await expect(page.getByLabel('Verse chords')).toHaveValue('Am');
  const tap = page.getByRole('button', { name: 'TAP' });
  for (let i = 0; i < 5; i++) {
    await tap.click();
    await page.waitForTimeout(400);
  }
  const bpm = Number(await page.getByTestId('nb-bpm').textContent());
  expect(bpm).toBeGreaterThan(120);
  expect(bpm).toBeLessThan(175);
});

test('notes: insert the song position and export TXT', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^NOTES\s*F11$/ }).click();
  await page.getByLabel('Notes').fill('Idea: ');
  await page.getByRole('button', { name: 'INSERT POSITION' }).click();
  await expect(page.getByLabel('Notes')).toHaveValue(/Idea: \[Bar 1 · Pattern 1\]/);
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'EXPORT TXT' }).click(),
  ]);
  expect(dl.suggestedFilename()).toBe('Untitled Song notes.txt');
});

test('songwriting desk: an idea dragged onto a card, chords over the words, formatted notes, lyric sheet PDF', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^NOTES\s*F11$/ }).click();
  await page.getByRole('button', { name: '+ ADD SECTION' }).click();
  await page.getByLabel('Verse chords').fill('Am F');
  await page.getByLabel('Verse lyrics').fill('[Am]When the [F]night falls');
  await page.getByLabel('New idea').fill('city lights like rain');
  await page.getByRole('button', { name: '+ IDEA' }).click();
  // drag the idea by its grip onto the Verse card
  const grip = (await page.getByRole('button', { name: /^Drag “city lights/ }).boundingBox())!;
  const card = (await page.locator('[data-section="0"]').boundingBox())!;
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(card.x + 40, card.y + 20, { steps: 8 });
  await page.mouse.up();
  const view = page.getByRole('button', { name: 'Verse lyrics with chords. Tap to edit.' });
  await expect(view.locator('.nb-seg b')).toHaveText(['Am', 'F']);
  await expect(view).toContainText('city lights like rain');
  await expect(page.locator('.nb-ideas li')).toHaveCount(0);
  await expect(page.locator('.nb-stat', { hasText: 'WORDS' })).toContainText('8');
  // NOTES: formatted once DONE
  await page.getByLabel('Notes').fill('# To do\n- fix the **bridge**');
  await page.getByRole('button', { name: 'DONE' }).click();
  const rich = page.getByRole('button', { name: 'Notes, formatted. Tap to edit.' });
  await expect(rich.locator('.nb-rich-h')).toHaveText('To do');
  await expect(rich.locator('b')).toHaveText('bridge');
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'LYRIC SHEET PDF' }).click(),
  ]);
  expect(dl.suggestedFilename()).toBe('Untitled Song lyrics.pdf');
});
