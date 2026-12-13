import { expect, test, type Page } from '@playwright/test';

test.use({ viewport: { width: 1280, height: 1000 } });

const pad = (page: Page, track: string, step: number) =>
  page.getByRole('button', { name: `${track} step ${step}`, exact: true });
const lit = (page: Page, track: string) =>
  page.locator(`[aria-label^="${track} step "][aria-pressed="true"]`);

test('tap pads to make a beat, tap again to delete, undo a hit', async ({ page }) => {
  await page.goto('/');
  for (const s of [1, 9]) await pad(page, 'Bass Drum', s).click();
  for (const s of [5, 13]) await pad(page, 'Snare', s).click();
  for (let s = 1; s <= 16; s += 2) await pad(page, 'Closed Hat', s).click();
  await expect(page.locator('.pl-pad.lit')).toHaveCount(12);
  await pad(page, 'Closed Hat', 3).click(); // a second tap deletes the hit
  await expect(page.locator('.pl-pad.lit')).toHaveCount(11);
  await page.keyboard.press('Control+z');
  await expect(page.locator('.pl-pad.lit')).toHaveCount(12);
  // the tapped step is the one the STEP panel edits
  await pad(page, 'Snare', 5).click();
  await pad(page, 'Snare', 5).click();
  await expect(page.getByRole('region', { name: /^STEP 5 · SNARE/ })).toContainText('100');
  await page.getByRole('button', { name: 'VELOCITY up' }).click();
  await expect(page.getByRole('region', { name: /^STEP 5 · SNARE/ })).toContainText('105');
});

test('SHIFT + drag draws a run in one row, as one undo step', async ({ page }) => {
  await page.goto('/');
  const a = (await pad(page, 'Closed Hat', 1).boundingBox())!;
  const z = (await pad(page, 'Closed Hat', 8).boundingBox())!;
  await page.keyboard.down('Shift');
  await page.mouse.move(a.x + 5, a.y + 5);
  await page.mouse.down();
  await page.mouse.move(z.x + 5, z.y + 5, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await expect(lit(page, 'Closed Hat')).toHaveCount(8);
  await page.keyboard.press('Control+z');
  await expect(lit(page, 'Closed Hat')).toHaveCount(0);
});

test('LENGTH, select all, copy and paste at the ruler cursor', async ({ page }) => {
  await page.goto('/');
  for (const s of [1, 5, 9, 13]) await pad(page, 'Bass Drum', s).click();
  await expect(page.getByRole('button', { name: 'Pattern length' })).toContainText('2 BARS'); // the starter's length
  await page.getByRole('button', { name: 'Show more bars' }).click(); // 2 bars on screen
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+c');
  const r = (await page.getByLabel('Step ruler').boundingBox())!;
  await page.mouse.click(r.x + r.width - 4, r.y + 10); // the last step…
  await page.mouse.click(r.x + r.width / 2 + 4, r.y + 10); // …then bar 2, step 1
  await page.keyboard.press('Control+v');
  await expect(page.getByRole('button', { name: 'Pattern length' })).toContainText('3 BARS');
  await expect(page.getByText(/Pasted\. The Pattern is 3 bars now/)).toBeVisible();
});

test('RES: 1/8 keeps hits that fit and moves the others to the pad before', async ({ page }) => {
  await page.goto('/');
  for (const s of [1, 2, 3]) await pad(page, 'Closed Hat', s).click();
  await page.getByRole('button', { name: 'Step size' }).click();
  await page.getByRole('menuitemcheckbox', { name: '1/8', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Step size' })).toContainText('1/8');
  await expect(lit(page, 'Closed Hat')).toHaveCount(2); // steps 1 and 3 land on 1/8 pads 1 and 2; step 2 joins pad 1
});

test('track ⋯ menu removes a track (undoable); + ADD TRACK picks a sound', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Crash track menu' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'REMOVE TRACK' }).click();
  await expect(page.locator('.bg-strip', { hasText: 'Crash' })).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(page.locator('.bg-strip', { hasText: 'Crash' })).toHaveCount(1);
  await page.getByRole('button', { name: '+ ADD TRACK' }).click();
  await page.getByLabel('Search sounds').fill('vibraphone');
  await page.locator('.sp-item', { hasText: 'Vibraphone' }).first().getByRole('button').first().click(); // tap = hear it
  await expect(page.locator('.sp-hear')).toContainText('Hearing: Vibraphone');
  await page.getByRole('dialog').getByRole('button', { name: 'APPLY' }).click();
  const vib = page.locator('.bg-strip', { hasText: 'Vibraphone' });
  await expect(vib).toHaveCount(1);
  // the new track took its place in John's order (beside the Bells), not the bottom of the list
  const names = await page.locator('.bg-strip .nm b').allTextContents();
  expect(Math.abs(names.indexOf('Vibraphone') - names.indexOf('Bells'))).toBe(1);
});

test('the first hit plays the real sound: the engine starts with the song’s sounds already in it', async ({
  page,
}) => {
  // needs the built sound library (`pnpm soundlib`); CI builds it in another job, so this runs on a dev machine
  const pack = await page.request.get('/sounds/drum-kick-2-1.pack');
  test.skip(!pack.ok() || (pack.headers()['content-type'] ?? '').includes('html'), 'no sound library built');
  await page.goto('/?debug');
  await pad(page, 'Snare', 1).click();
  type W = { padlab: { getEngine(): unknown; resolve(i: number): number | undefined } };
  const slots = await page.waitForFunction(() => {
    const p = (globalThis as unknown as W).padlab;
    return p.getEngine() ? [p.resolve(0) ?? -1, p.resolve(1) ?? -1] : null; // read the moment the engine appears
  });
  expect((await slots.jsonValue())!.every((s) => s >= 0)).toBe(true); // Bass Drum and Snare: no stand-ins
  // a newly picked sound is in the engine before the track switches to it
  await page.locator('.bg-strip', { hasText: 'Snare' }).first().locator('.txt').click({ button: 'right' });
  await page.getByLabel('Search sounds').fill('snare 3');
  await page.locator('.sp-item', { hasText: 'Snare 3 · Fat' }).getByRole('button').first().dblclick();
  type S = { padlab: W['padlab'] & { store: { get(): { tracks: { instrument: { id: string } }[] } } } };
  const slot = await page.waitForFunction(() => {
    const p = (globalThis as unknown as S).padlab;
    const i = p.store.get().tracks.findIndex((t) => t.instrument.id === 'drum-snare-3');
    return i < 0 ? null : [p.resolve(i) ?? -1]; // read the moment the track has the new sound
  });
  expect((await slot.jsonValue())![0]).toBeGreaterThanOrEqual(0);
});

test('drum tracks list their own PADLAB drums first; any track can take one', async ({ page }) => {
  await page.goto('/');
  const pick = async (track: string) =>
    page.locator('.bg-strip', { hasText: track }).first().locator('.txt').click({ button: 'right' });
  await pick('Bass Drum');
  const first = page.locator('.sp-list section').first();
  await expect(first.locator('h3')).toHaveText('Drums · Kick');
  await expect(first.locator('.sp-item')).toHaveCount(5);
  // tapping one previews that very sound: its own samples are fetched, not a stand-in's
  const fetched = page.waitForRequest(/\/sounds\/drum-kick-3-\d+\.pack/);
  await first.locator('.sp-item', { hasText: 'Kick 3 · Deep' }).getByRole('button').first().click();
  await fetched;
  await first.locator('.sp-item', { hasText: 'Kick 5 · 808' }).getByRole('button').first().dblclick();
  await pick('Bass Drum'); // the track keeps its name and now plays Kick 5
  await expect(page.locator('.sp-now')).toHaveText('Now: Kick 5 · 808');
  await page.keyboard.press('Escape');
  // a piano track becomes a snare: named after it, filed with the snares
  await pick('Acoustic Grand Piano');
  await page.getByLabel('Search sounds').fill('snare 2');
  await page.locator('.sp-item', { hasText: 'Snare 2 · Funk' }).getByRole('button').first().dblclick();
  await expect(page.locator('.bg-strip .nm b', { hasText: 'Snare 2 · Funk' })).toBeVisible(); // once it can play
  const names = await page.locator('.bg-strip .nm b').allTextContents();
  expect(names.indexOf('Snare 2 · Funk')).toBeLessThan(names.indexOf('Closed Hat'));
});

test('CUT ITSELF is on for the 808 and bass to start with, and the track menu turns it off', async ({
  page,
}) => {
  await page.goto('/');
  const cut = page.getByRole('menuitemcheckbox', { name: /CUT ITSELF/ });
  await page.getByRole('button', { name: 'Sub / 808 track menu' }).click();
  await expect(cut).toHaveAttribute('aria-checked', 'true');
  await cut.click();
  await page.getByRole('button', { name: 'Sub / 808 track menu' }).click();
  await expect(cut).toHaveAttribute('aria-checked', 'false');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Acoustic Grand Piano track menu' }).click();
  await expect(cut).toHaveAttribute('aria-checked', 'false'); // chords ring on
});

test('Clear All Mutes is one undoable step', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Mute Bass Drum' }).click();
  await page.getByRole('button', { name: 'Mute Snare' }).click();
  await page.getByRole('button', { name: 'CLEAR ALL MUTES' }).click();
  await expect(page.getByRole('button', { name: 'Mute Bass Drum' })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('button', { name: 'Mute Snare' })).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Control+z');
  await expect(page.getByRole('button', { name: 'Mute Snare' })).toHaveAttribute('aria-pressed', 'true');
});

test('BEAT TOOLS: Euclid on a track, FILL makes a new Pattern', async ({ page }) => {
  await page.goto('/');
  await page.locator('.bg-strip', { hasText: 'Closed Hat' }).locator('.txt').click();
  await page.getByRole('button', { name: 'BEAT TOOLS' }).click();
  await page.getByRole('button', { name: 'PRESETS ▾' }).click();
  await page.getByRole('menuitemcheckbox', { name: /^Tresillo/ }).click();
  await page.getByRole('button', { name: 'APPLY TO CLOSED HAT' }).click();
  await expect(lit(page, 'Closed Hat')).toHaveCount(6); // 3 against 8, twice in the bar on screen
  await page.getByRole('button', { name: 'FILL', exact: true }).click();
  await expect(page.getByLabel('Pattern name')).toHaveValue(/ Fill$/);
});

test('views: PERFORM shows 16 finger pads, PADS ONLY hides the panels', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'SET ALL VELOCITIES' })).toBeVisible();
  await page.keyboard.press('Alt+2');
  await expect(page.getByRole('region', { name: 'SET ALL VELOCITIES' })).toHaveCount(0);
  await page.keyboard.press('Alt+8');
  await expect(page.locator('.fpad')).toHaveCount(16);
  await page.getByRole('button', { name: '1 FULL' }).click();
  await expect(page.getByRole('button', { name: /HIDE BOTTOM/ })).toBeVisible();
});

test('HIDE BOTTOM folds the bar, the panels and the footer; the pads reach the bottom', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '▾ HIDE BOTTOM' }).click();
  await expect(page.getByRole('button', { name: '+ ADD TRACK' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'SET ALL VELOCITIES' })).toHaveCount(0);
  await expect(page.locator('.foot')).toBeHidden();
  await page.keyboard.press('F5'); // SONG keeps its footer
  await expect(page.locator('.foot')).toBeVisible();
  await page.keyboard.press('F6'); // back to BEAT GRID
  await page.getByRole('button', { name: '▸ SHOW BOTTOM' }).click();
  await expect(page.getByRole('button', { name: '+ ADD TRACK' })).toBeVisible();
  await expect(page.locator('.foot')).toBeVisible();
});

test('swing settings save with the song', async ({ page }) => {
  await page.goto('/');
  await page.locator('.bg-strip', { hasText: 'Closed Hat' }).locator('.txt').click();
  await page.getByRole('button', { name: 'SWING OFF' }).click();
  await page.getByRole('button', { name: 'Swing up' }).click();
  await page.keyboard.press('F5'); // screen change → autosave
  await page.keyboard.press('F6');
  await page.waitForTimeout(800);
  await page.reload();
  await page.getByRole('button', { name: 'CONTINUE THIS SONG' }).click();
  await page.locator('.bg-strip', { hasText: 'Closed Hat' }).locator('.txt').click();
  await expect(page.getByRole('button', { name: 'SWING ON' })).toBeVisible();
  await expect(page.getByRole('region', { name: /^GROOVE · CLOSED HAT/ })).toContainText('35%');
});

test('FREEZE plays the track from a render; UNFREEZE brings the instrument back', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('/');
  for (const s of [1, 9]) await pad(page, 'Bass Drum', s).click();
  await page.getByRole('button', { name: 'Bass Drum track menu' }).click();
  await page.getByRole('menuitemcheckbox', { name: /^FREEZE/ }).click();
  await expect(
    page.locator('.bg-strip', { hasText: 'Bass Drum' }).locator('.badge', { hasText: 'FROZEN' }),
  ).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Bass Drum track menu' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'UNFREEZE' }).click();
  await expect(
    page.locator('.bg-strip', { hasText: 'Bass Drum' }).locator('.badge', { hasText: 'FROZEN' }),
  ).toHaveCount(0);
});

test('MUTATE tries one version at a time; BACK puts the drums back', async ({ page }) => {
  await page.goto('/');
  for (const s of [1, 5, 9, 13]) await pad(page, 'Bass Drum', s).click();
  for (const s of [5, 13]) await pad(page, 'Snare', s).click();
  for (let s = 1; s <= 16; s += 2) await pad(page, 'Closed Hat', s).click();
  const before = await page.locator('.pl-pad.lit').count();
  await page.getByRole('button', { name: 'BEAT TOOLS' }).click();
  await page.getByRole('button', { name: 'WILD' }).click();
  await page.getByRole('button', { name: 'WILD' }).click(); // the first try is undone first
  await page.getByRole('button', { name: 'BACK' }).click();
  await expect(page.locator('.pl-pad.lit')).toHaveCount(before);
  await expect(page.getByRole('button', { name: 'KEEP' })).toBeDisabled();
});

test('EDIT SOUND: double-click a track; drums get TUNE and DECAY, the synth also GLIDE; RESET ALL', async ({
  page,
}) => {
  await page.goto('/?debug');
  type Dbg = { padlab: { store: { get(): { tracks: { id: string; sound?: Record<string, number> }[] } } } };
  const sound = (id: string) =>
    page.evaluate(
      (i) => (globalThis as unknown as Dbg).padlab.store.get().tracks.find((t) => t.id === i)!.sound,
      id,
    );
  await page.locator('.bg-strip', { hasText: 'Bass Drum' }).locator('.txt').dblclick();
  const dlg = page.getByRole('dialog', { name: 'Edit sound: Bass Drum' });
  await expect(dlg.getByRole('slider')).toHaveCount(2);
  const tune = dlg.getByRole('slider', { name: 'TUNE Bass Drum' });
  await tune.focus();
  for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowUp');
  expect((await sound('t1'))!.tune).toBeCloseTo(1);
  await expect(dlg.locator('.es-k.changed .es-v')).toHaveText('+1 st');
  await page.keyboard.press('Control+z');
  expect((await sound('t1'))!.tune).toBeCloseTo(0.9);
  await dlg.getByRole('button', { name: 'RESET ALL' }).click();
  expect(await sound('t1')).toBeUndefined();
  await dlg.getByRole('button', { name: 'CLOSE' }).click();
  // the Pad plays on the synth: GLIDE is there too
  await page.getByRole('button', { name: 'Pad track menu' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'EDIT SOUND...' }).click();
  await expect(page.getByRole('dialog', { name: 'Edit sound: Pad' }).getByRole('slider')).toHaveCount(6);
});

test('each panel folds on its own; folded panels sit side by side and stay folded', async ({ page }) => {
  await page.goto('/');
  await page
    .getByRole('region', { name: /^GROOVE · / })
    .getByRole('button', { name: /^▾ GROOVE/ })
    .click();
  await page
    .getByRole('region', { name: /^QUICK EQ · / })
    .getByRole('button', { name: /^▾ QUICK EQ/ })
    .click();
  await expect(page.getByRole('region', { name: /^GROOVE · / })).toHaveCount(0);
  const groove = (await page.getByRole('button', { name: '▸ GROOVE' }).boundingBox())!;
  const eq = (await page.getByRole('button', { name: '▸ QUICK EQ' }).boundingBox())!;
  expect(Math.abs(groove.y - eq.y)).toBeLessThan(2); // one row
  await expect(page.getByRole('region', { name: 'SET ALL VELOCITIES' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: '▸ GROOVE' })).toBeVisible();
  await page.getByRole('button', { name: '▸ GROOVE' }).click();
  await expect(page.getByRole('region', { name: /^GROOVE · / })).toBeVisible();
});
