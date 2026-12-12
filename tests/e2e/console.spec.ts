import { expect, test, type Page } from '@playwright/test';

// MIXER (batch 3): PADLAB for Windows' layout + buses, named snapshots, insert MIX, MONO BASS, WHY?, meter styles,
// drag-to-copy effects and the pop-out window.
test.use({ viewport: { width: 1920, height: 1080 } });

/* eslint-disable @typescript-eslint/no-explicit-any -- song data read back from the page */
type Dbg = { padlab: { store: { get(): any; edit(label: string, fn: (d: any) => void): void } } };
/* eslint-enable @typescript-eslint/no-explicit-any */
const song = (page: Page) => page.evaluate(() => (globalThis as unknown as Dbg).padlab.store.get());
const open = async (page: Page, folds = { eq: false, knobs: false, inserts: false }) => {
  await page.goto('/?debug');
  await page.evaluate((f) => localStorage.setItem('padlab.console.folds', JSON.stringify(f)), folds);
  await page.getByRole('button', { name: /^MIXER/ }).click();
};
const strip = (page: Page, key: string) => page.locator(`[data-strip="${key}"]`);

test('every track has a strip with its name; renaming updates it', async ({ page }) => {
  await open(page);
  await page.locator('.mx-nm', { hasText: 'Closed Hat' }).dblclick();
  await page.getByLabel('Rename Closed Hat').fill('Shaker');
  await page.keyboard.press('Enter');
  await expect(page.locator('.mx-nm')).toContainText(['Bass Drum', 'Snare', 'Shaker']);
  await expect(page.locator('.mx-strip[data-strip^="track:"]')).toHaveCount(16);
});

test('add an effect, choose a preset, heart it; E and DISABLE ALL FX turn it off (undoable)', async ({
  page,
}) => {
  await open(page);
  await page.getByRole('button', { name: 'Add an effect to Bass Drum' }).click();
  await page.getByRole('button', { name: 'Compressor' }).click();
  await expect(page.getByRole('dialog', { name: /Compressor on Bass Drum/ })).toBeVisible();
  await page.getByRole('button', { name: 'Next preset' }).click();
  await expect(page.getByLabel('Preset', { exact: true })).toHaveValue('Punch Comp');
  await page.getByRole('button', { name: 'Heart Punch Comp' }).click();
  await expect(page.getByRole('button', { name: 'Remove heart from Punch Comp' })).toBeVisible();
  await page.getByRole('button', { name: 'DONE' }).click();
  const kick = strip(page, `track:${(await song(page)).tracks[0].id}`);
  await expect(kick.locator('.mx-iname').first()).toHaveText('Punch Comp');
  // E glows while an effect is on; tapping it turns them all off
  await expect(kick.getByRole('button', { name: 'Bass Drum effects' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await kick.getByRole('button', { name: 'Bass Drum effects' }).click();
  await expect(kick.locator('.mx-iname.off')).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await page.getByRole('button', { name: 'DISABLE ALL FX' }).click();
  await expect(kick.locator('.mx-iname.off')).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect(kick.locator('.mx-iname.off')).toHaveCount(0);
});

test('named snapshots: save, change the mix, recall, rename', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: /SNAPSHOTS/ }).click();
  await page.getByRole('menuitemcheckbox', { name: 'SAVE THIS MIX AS A NEW SNAPSHOT' }).click();
  await expect(page.locator('.mx-snap')).toContainText('Mix 1');
  const fader = page.getByRole('slider', { name: 'Bass Drum volume' });
  await fader.focus();
  for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowDown');
  await expect(page.locator('.mx-db span').first()).toHaveText('−6.0 dB');
  await page.getByRole('button', { name: /SNAPSHOTS/ }).click();
  await page.getByRole('menuitemcheckbox', { name: /Mix 1$/ }).click();
  await expect(page.locator('.mx-db span').first()).toHaveText('0.0 dB');
  await page.getByRole('button', { name: /SNAPSHOTS/ }).click();
  await page.getByRole('menuitemcheckbox', { name: /RENAME “Mix 1”/ }).click();
  await page.getByRole('dialog', { name: 'RENAME SNAPSHOT' }).getByLabel('Name').fill('Verse');
  await page.keyboard.press('Enter');
  await expect(page.locator('.mx-snap')).toContainText('Verse');
});

test('Return A opens its reverb panel and changing a preset is undoable', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Vocal Plate' }).click();
  await expect(page.getByRole('dialog', { name: /Reverb on RETURN A/ })).toBeVisible();
  await page.getByLabel('Preset', { exact: true }).selectOption('Big Hall');
  await page.getByRole('button', { name: 'DONE' }).click();
  await expect(page.getByRole('button', { name: 'Big Hall' })).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(page.getByRole('button', { name: 'Vocal Plate' })).toBeVisible();
});

test('+ NEW BUS from a track: the track goes there; the bus has its own fader and effects', async ({
  page,
}) => {
  await open(page);
  const s0 = await song(page);
  const bass = s0.tracks.find((t: { name: string }) => t.name === 'Bass Guitar');
  await strip(page, `track:${bass.id}`).locator('.mx-route').click();
  await page.getByRole('menuitemcheckbox', { name: '+ NEW BUS' }).click();
  const s1 = await song(page);
  expect(s1.console.buses.map((b: { name: string }) => b.name)).toEqual(['BUS 1']);
  expect(s1.tracks.find((t: { id: string }) => t.id === bass.id).route).toBe(`bus:${s1.console.buses[0].id}`);
  await expect(strip(page, `track:${bass.id}`).locator('.mx-route')).toHaveText('→ BUS 1');
  const bus = strip(page, `bus:${s1.console.buses[0].id}`);
  await expect(bus.locator('.mx-sb')).toHaveText('1 tracks');
  await bus.getByRole('slider', { name: 'BUS 1 volume' }).focus();
  await page.keyboard.press('ArrowDown');
  expect((await song(page)).console.buses[0].fader).toBe(-0.5);
  await bus.getByRole('button', { name: 'BUS 1 menu' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'REMOVE BUS' }).click();
  expect((await song(page)).tracks.find((t: { id: string }) => t.id === bass.id).route).toBe('master');
});

test('drag an effect onto another strip copies it with its settings; MIX from the slot menu', async ({
  page,
}) => {
  await open(page);
  await page.evaluate(() =>
    (globalThis as unknown as Dbg).padlab.store.edit('fx', (d) => {
      d.tracks[0].inserts.push({
        type: 'stock',
        id: 'delay',
        bypass: false,
        preset: 'Slap',
        params: { time: 30 },
      });
    }),
  );
  const s = await song(page);
  const from = page.locator(`[data-strip="track:${s.tracks[0].id}"] .mx-iname`).first();
  const to = strip(page, `track:${s.tracks[2].id}`);
  const a = (await from.boundingBox())!,
    b = (await to.boundingBox())!;
  await page.mouse.move(a.x + 20, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + 200, { steps: 10 });
  await page.mouse.up();
  const t2 = (await song(page)).tracks[2];
  expect(t2.inserts).toEqual([
    { type: 'stock', id: 'delay', bypass: false, preset: 'Slap', params: { time: 30 } },
  ]);
  await expect(page.getByRole('dialog')).toHaveCount(0); // a drag never opens the effect
  // right-click the slot: MIX 50 %
  await to.locator('.mx-iname').first().click({ button: 'right' });
  await page.getByRole('menuitemcheckbox', { name: 'MIX 50 %' }).click();
  expect((await song(page)).tracks[2].inserts[0].mix).toBe(0.5);
  await expect(to.locator('.mx-mix')).toHaveText(' 50%');
});

test('MONO BASS on the master; AutoMix explains itself in WHY?', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'MONO BASS' }).click();
  expect((await song(page)).console.master.monoBass).toBe(true);
  await expect(page.getByRole('button', { name: 'AUTOMIX: WHY?' })).toHaveCount(0);
  await page.getByRole('button', { name: /^FINISH/ }).click();
  await page.getByRole('button', { name: 'RUN AUTOMIX' }).click();
  await expect.poll(async () => (await song(page)).finish.applied ?? '', { timeout: 30000 }).not.toBe('');
  await page.getByRole('button', { name: /^MIXER/ }).click();
  await page.getByRole('button', { name: 'AUTOMIX: WHY?' }).click();
  const why = page.getByRole('dialog', { name: 'What AutoMix did' });
  await expect(why.locator('h3').first()).toHaveText('Bass Drum');
  await expect(why).toContainText('Level');
});

test('the MASTER METER style is picked from its title and kept', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'LARGE LED ▾' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'STEREO SCOPE' }).click();
  await expect(page.locator('.mx-mm-c')).toHaveAttribute('data-style', 'scope');
  await page.reload();
  await page.getByRole('button', { name: /^MIXER/ }).click();
  await expect(page.getByRole('button', { name: 'STEREO SCOPE ▾' })).toBeVisible();
});

test('POP OUT puts the MIXER in its own window that follows the song; BRING BACK returns it', async ({
  page,
}) => {
  await open(page);
  const [win] = await Promise.all([
    page.waitForEvent('popup'),
    page.getByRole('button', { name: /POP OUT/ }).click(),
  ]);
  await expect(page.getByText('THE MIXER IS IN ITS OWN WINDOW')).toBeVisible();
  await expect(win.locator('.mx-strip[data-strip^="track:"]')).toHaveCount(16);
  // an edit in the main window shows up there at once
  await page.evaluate(() =>
    (globalThis as unknown as Dbg).padlab.store.edit('rename', (d) => {
      d.tracks[0].name = 'Big Kick';
    }),
  );
  await expect(win.locator('.mx-nm').first()).toHaveText('Big Kick');
  // and an edit there is in the song (and undoable from the main window)
  await win.getByRole('button', { name: 'Mute Big Kick' }).click();
  expect((await song(page)).tracks[0].mute).toBe(true);
  await page.keyboard.press('Control+z');
  expect((await song(page)).tracks[0].mute).toBe(false);
  // menus open in the MIXER window
  await win.getByRole('button', { name: /SNAPSHOTS/ }).click();
  await expect(win.locator('.pl-menu')).toBeVisible();
  await win.keyboard.press('Escape');
  await win.getByRole('button', { name: 'BRING BACK' }).click();
  await expect(page.locator('.mx-strip[data-strip^="track:"]')).toHaveCount(16);
});
