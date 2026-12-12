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

  // START opens on PROJECTS now that there is a song to show (Windows); a new song is on + NEW PROJECT.
  await page.getByRole('button', { name: 'START screen' }).click();
  const card = page.locator('.proj', { hasText: 'Vault Test Song' });
  await expect(card).toContainText('120 BPM · A minor');
  await card.getByRole('button', { name: 'Pin Vault Test Song' }).click();
  await expect(card).toHaveClass(/pinned/);
  await page.getByRole('tab', { name: '+ NEW PROJECT' }).click();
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

test('My Templates: SAVE AS TEMPLATE, then a new song from it keeps the sounds and tempo', async ({
  page,
}) => {
  await page.goto('/?debug');
  await page.evaluate(() =>
    (
      globalThis as unknown as {
        padlab: { store: { edit(l: string, f: (d: { transport: { bpm: number } }) => void): void } };
      }
    ).padlab.store.edit('tempo', (d) => {
      d.transport.bpm = 87;
    }),
  );
  await page.getByRole('button', { name: 'FILE ▾' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'SAVE AS TEMPLATE…' }).click();
  await page.getByLabel('Template name').fill('Slow Jam Kit');
  await page.getByRole('button', { name: /^SOUNDS Tracks/ }).click();
  await page.getByRole('button', { name: 'SAVE TEMPLATE' }).click();
  await page.getByRole('button', { name: 'START screen' }).click();
  await page.getByRole('tab', { name: '+ NEW PROJECT' }).click();
  await page.getByRole('button', { name: 'MY TEMPLATES' }).click();
  await page.locator('.tpl', { hasText: 'Slow Jam Kit' }).click();
  await expect(page.locator('.lcds')).toContainText('87');
  const meta = await page.evaluate(
    () =>
      (
        globalThis as unknown as {
          padlab: { store: { get(): { meta: { title: string; templateSource?: string } } } };
        }
      ).padlab.store.get().meta,
  );
  expect(meta).toMatchObject({ title: 'Untitled Song', templateSource: 'Slow Jam Kit' });
});

test('Time Machine: a milestone brings the song back in one undoable step', async ({ page }) => {
  await page.goto('/?debug');
  type W = {
    padlab: {
      store: {
        get(): { transport: { bpm: number } };
        edit(l: string, f: (d: { transport: { bpm: number } }) => void): void;
      };
    };
  };
  const bpm = () => page.evaluate(() => (globalThis as unknown as W).padlab.store.get().transport.bpm);
  await page.getByRole('button', { name: 'FILE ▾' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'NEW MILESTONE…' }).click();
  await page.getByLabel('Milestone name').fill('Rough mix');
  await page.getByLabel('Milestone notes').fill('before the new drums');
  await page.getByRole('button', { name: 'SAVE MILESTONE' }).click();
  await page.evaluate(() =>
    (globalThis as unknown as W).padlab.store.edit('Faster', (d) => {
      d.transport.bpm = 140;
    }),
  );
  await page.getByRole('button', { name: 'FILE ▾' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'TIME MACHINE…' }).click();
  const tm = page.getByRole('dialog', { name: 'Time Machine' });
  await expect(tm).toContainText('before the new drums');
  await tm.locator('.tm-row', { hasText: 'Rough mix' }).getByRole('button', { name: 'RESTORE' }).click();
  expect(await bpm()).toBe(120);
  await page.keyboard.press('Control+z');
  expect(await bpm()).toBe(140);
});

test('where you left off: opening a song again goes back to its screen', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^PIANO GRID/ }).click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')]);
  const bytes = readFileSync(await dl.path());
  await page.getByRole('button', { name: 'START screen' }).click();
  await page.getByRole('tab', { name: '+ NEW PROJECT' }).click();
  await page.getByTestId('new-song').click();
  await expect(page.locator('.bg-strip').first()).toBeVisible(); // a new song starts on BEAT GRID
  await page.getByRole('button', { name: 'FILE ▾' }).click();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('menuitemcheckbox', { name: /^OPEN/ }).click(),
  ]);
  await chooser.setFiles({
    name: dl.suggestedFilename(),
    mimeType: 'application/octet-stream',
    buffer: bytes,
  });
  await expect(page.getByTestId('notes')).toBeVisible(); // PIANO GRID's note grid
});

test('undo history comes back with the file: Ctrl+Z after opening undoes the last saved step', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^NOTES\s*F11$/ }).click();
  await page.getByTestId('nb-title').fill('Undo Me');
  await page.getByTestId('nb-title').blur();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')]);
  const bytes = readFileSync(await dl.path());
  await page.getByRole('button', { name: 'START screen' }).click();
  await page.getByRole('tab', { name: '+ NEW PROJECT' }).click();
  await page.getByTestId('new-song').click();
  await page.getByRole('button', { name: 'FILE ▾' }).click();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('menuitemcheckbox', { name: /^OPEN/ }).click(),
  ]);
  await chooser.setFiles({ name: 'Undo Me.padlab', mimeType: 'application/octet-stream', buffer: bytes });
  await page.getByRole('button', { name: /^NOTES\s*F11$/ }).click();
  await expect(page.getByTestId('nb-title')).toHaveValue('Undo Me');
  await page.locator('body').click({ position: { x: 5, y: 700 } });
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('nb-title')).toHaveValue('Untitled Song');
});
