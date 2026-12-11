import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// Use the Android-style path (download + file chooser) — Playwright can't drive the Windows Save dialog.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    delete (window as { showOpenFilePicker?: unknown }).showOpenFilePicker;
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  });
});

test('save a song to this device, start another, and open it back', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^NOTES\s*F11$/ }).click();
  await page.getByTestId('nb-title').fill('Vault Test Song');
  await page.getByRole('button', { name: 'CLOUD' }).click();
  await expect(page.getByTestId('vault-where')).toHaveText(/Not saved/);
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'SAVE', exact: true }).click(),
  ]);
  expect(dl.suggestedFilename()).toBe('Vault Test Song.padlab');
  const path = await dl.path();
  const bytes = readFileSync(path);
  expect(bytes.subarray(0, 2).toString()).toBe('PK'); // a zip
  await expect(page.getByTestId('vault-where')).toHaveText(/This device · Vault Test Song\.padlab/);
  await expect(page.getByText('All changes saved.')).toBeVisible();

  // Ctrl+S saves again (downloads on Android-style browsers).
  const [dl2] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')]);
  expect(dl2.suggestedFilename()).toBe('Vault Test Song.padlab');

  // New song from START, then open the file back.
  await page.getByRole('button', { name: 'START screen' }).click();
  await page.getByTestId('new-song').click();
  await page.getByRole('button', { name: 'CLOUD' }).click();
  await expect(page.locator('.vault-title')).toHaveText(/Untitled/);
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'OPEN…' }).click(),
  ]);
  await chooser.setFiles({
    name: 'Vault Test Song.padlab',
    mimeType: 'application/octet-stream',
    buffer: bytes,
  });
  await expect(page.locator('.vault-title')).toHaveText('Vault Test Song');
  await expect(page.locator('.tile-title').first()).toHaveText('Vault Test Song');
});

test('a damaged file gives a plain message', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'CLOUD' }).click();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'OPEN…' }).click(),
  ]);
  await chooser.setFiles({
    name: 'broken.padlab',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('not a song'),
  });
  await expect(page.locator('.vault .hint.warn')).toHaveText(/not a PADLAB song/);
});

test('version history restores an autosaved version', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^NOTES\s*F11$/ }).click();
  await page.getByTestId('nb-title').fill('First Version');
  await page.getByRole('button', { name: 'CLOUD' }).click(); // screen change → autosave
  await page.getByRole('button', { name: /^NOTES\s*F11$/ }).click();
  await page.getByTestId('nb-title').fill('Second Version');
  await page.getByRole('button', { name: 'CLOUD' }).click();
  await expect(page.locator('.vault-title')).toHaveText('Second Version');
  await expect(page.locator('.fileitem', { hasText: 'Second Version' })).toHaveCount(1);
  await page.locator('.fileitem', { hasText: 'First Version' }).first().click();
  await expect(page.locator('.vault-title')).toHaveText('First Version');
});

test('Google Drive says plainly when it is not set up yet', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'CLOUD' }).click();
  await expect(page.locator('.cloud', { hasText: 'Google Drive' })).toContainText(/Not set up yet|CONNECT/);
  await expect(page.locator('.cloud', { hasText: 'OneDrive' })).toContainText('Coming in a later update');
});
