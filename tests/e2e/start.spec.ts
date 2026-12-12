import { expect, test } from '@playwright/test';

// These tests open PADLAB the way John sees it: START at launch.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('started')) {
      localStorage.setItem('padlab.showStart', '1');
      localStorage.removeItem('padlab.splash');
      sessionStorage.setItem('started', '1');
    }
  });
});

test('power-up plays, can be skipped, and START opens a template with its tempo, kit and style', async ({
  page,
}) => {
  const t0 = Date.now();
  await page.goto('/');
  await expect(page.getByTestId('powerup')).toBeVisible();
  await page.getByTestId('powerup').click();
  await expect(page.getByTestId('powerup')).toBeHidden();
  await expect(page.getByTestId('new-song')).toBeVisible();
  expect(Date.now() - t0).toBeLessThan(3000);
  await page.getByRole('radio', { name: /Hip-Hop\/Trap/ }).click();
  await page.getByTestId('new-song').click();
  await expect(page.locator('.lcds')).toContainText('140');
  await page.getByRole('button', { name: /^NOTES\s*F11$/ }).click();
  await expect(page.getByLabel('Mix style')).toHaveValue('Hip-Hop/Trap');
  await page.getByRole('button', { name: /BEAT GRID/ }).click();
  await expect(page.locator('.bg-strip', { hasText: 'Bass Drum' })).toContainText('Kit 2 · 808');
});

test('reduce animations skips the power-up', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.getByTestId('new-song')).toBeVisible();
  await expect(page.getByTestId('powerup')).toHaveCount(0);
});

test('1989 Mode: 16 GM tracks, Parts and green LCDs', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.getByRole('button', { name: '1989 MODE' }).click();
  await page.getByTestId('new-song').click();
  await expect(page.locator('.bg-strip')).toHaveCount(16);
  await expect(page.locator('.pl-lcd', { hasText: 'PART' })).toBeVisible();
  await expect(page.locator('html')).toHaveClass(/mode-1989/);
});

test('demo song opens on SONG; START AT LAUNCH can be turned off', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.getByRole('button', { name: 'START AT LAUNCH: ON' }).click();
  await page.getByRole('button', { name: 'DEMO SONG' }).click();
  await expect(page.locator('.clip')).toHaveCount(3);
  await page.reload();
  await expect(page.getByTestId('new-song')).toHaveCount(0);
});

test('import a MIDI file', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  // Format 0, 480 PPQ, 100 BPM: kick + snare on channel 10 and a piano note.
  const trk = [
    0,
    0xff,
    0x51,
    3,
    0x09,
    0x27,
    0xc0, // 600000 µs = 100 BPM
    0,
    0x99,
    36,
    110,
    0,
    0x90,
    60,
    100,
    0x83,
    0x60,
    0x89,
    36,
    0,
    0,
    0x99,
    38,
    100,
    0x83,
    0x60,
    0x89,
    38,
    0,
    0,
    0x80,
    60,
    0,
    0,
    0xff,
    0x2f,
    0,
  ];
  const head = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 1, 0xe0];
  const body = [0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, trk.length, ...trk];
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'IMPORT A PROJECT…' }).click(),
  ]);
  await chooser.setFiles({
    name: 'Groove.mid',
    mimeType: 'audio/midi',
    buffer: Buffer.from([...head, ...body]),
  });
  await expect(page.getByRole('dialog', { name: 'Import report' })).toContainText('3 notes at 100 BPM');
  await page.getByRole('button', { name: 'OK' }).click();
  await expect(page.locator('.clip')).toHaveCount(1);
  await expect(page.locator('.lcds')).toContainText('100');
  await page.keyboard.press('F6');
  await expect(page.locator('.bg-strip')).toHaveCount(6); // the starter's 5 kit pieces + the piano channel
  await expect(page.locator('.bg-strip', { hasText: 'Acoustic Grand Piano' })).toHaveCount(1);
});

test('the app can be installed: manifest and offline service worker', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const manifest = await (await page.request.get('/manifest.webmanifest')).json();
  expect(manifest.short_name).toBe('PADLAB');
  expect(manifest.icons.some((i: { sizes: string }) => i.sizes === '512x512')).toBe(true);
  const sw = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    return reg.active?.scriptURL ?? '';
  });
  expect(sw).toMatch(/\/sw\.js$/);
  const cached = await page.evaluate(async () => {
    const keys = await caches.keys();
    const c = await caches.open(keys.find((k) => k.startsWith('padlab-app-'))!);
    return (await c.keys()).map((r) => new URL(r.url).pathname);
  });
  expect(cached).toContain('/dsp/padlab_dsp.wasm');
  expect(cached).toContain('/');
});

test('without START at launch: the splash loads the sounds, then WHAT DO YOU WANT TO DO? on BEAT GRID', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('padlab.showStart', '0'));
  await page.goto('/');
  await expect(page.getByTestId('powerup')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /LOADING SOUNDS|SOUNDS READY/ })).toBeVisible();
  await expect(page.getByTestId('powerup')).toBeHidden({ timeout: 12_000 }); // leaves by itself
  const box = page.getByRole('group', { name: 'What do you want to do?' });
  await expect(box).toBeVisible();
  await box.getByRole('button', { name: /FROM A TEMPLATE/ }).click();
  await expect(page.getByTestId('new-song')).toBeVisible(); // START's + NEW PROJECT page
  await page.getByTestId('new-song').click();
  await expect(box).toHaveCount(0);
});
