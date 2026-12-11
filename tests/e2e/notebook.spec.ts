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
  await page.getByRole('button', { name: 'KEY', exact: true }).click();
  await expect(page.getByLabel('Force to Key root')).toHaveValue('0');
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
