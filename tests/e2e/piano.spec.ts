import { expect, test, type Page } from '@playwright/test';

test.use({ viewport: { width: 1280, height: 1200 } });

type N = { pitch: number; start: number; length: number; vel: number; forcedFrom?: number };

/** Screen geometry of the note grid (from its data- attributes) and the notes of the shown track (?debug). */
async function geo(page: Page) {
  const cv = page.getByTestId('notes');
  const box = (await cv.boundingBox())!;
  const a = async (k: string) => Number(await cv.getAttribute(`data-${k}`));
  const g = {
    box,
    top: await a('top'),
    ppb: await a('ppb'),
    scroll: await a('scroll'),
    rowh: await a('rowh'),
    nay: await a('nay'),
  };
  const notes: N[] = await page.evaluate(() => {
    const w = window as unknown as {
      padlab: { store: { get(): { blocks: { parts: { trackId: string; notes: N[] }[] }[] } } };
    };
    return w.padlab.store.get().blocks[0]!.parts.find((p) => p.trackId === 't7')?.notes ?? [];
  });
  const at = (beat: number, pitch: number) => ({
    x: box.x + 84 + (beat - g.scroll) * g.ppb,
    y: box.y + g.nay + (g.top - pitch) * g.rowh + g.rowh / 2,
  });
  return { ...g, notes, at };
}
async function open(page: Page) {
  await page.goto('/?debug');
  await page.getByRole('button', { name: /PIANO GRID/ }).click();
  await expect(page.getByLabel('Instrument')).toContainText('Bass Guitar'); // the first non-drum GM track, as on Windows
}

test('type chords, see their notes, PLACE CHORDS fills the track and the chord lane', async ({ page }) => {
  await open(page);
  await page.getByLabel('Chords to place').fill('F-Dm-Am7-Asus4-');
  await expect(page.locator('.pgr-chip')).toHaveText([
    'F = F A C',
    'Dm = D F A',
    'Am7 = A C E G',
    'Asus4 = A D E',
  ]);
  await page.getByRole('button', { name: 'PLACE CHORDS' }).click();
  const grid = page.getByTestId('notes');
  await expect(grid).toHaveAttribute('data-notes', '13'); // 3 + 3 + 4 + 3
  await expect(grid).toHaveAttribute('data-chords', 'F Dm Am7 Asus4');
  await expect(page.getByLabel('Pattern length')).toContainText('4 BARS');
  await page.keyboard.press('Control+z');
  await expect(grid).toHaveAttribute('data-notes', '0');
});

test('unknown chords show orange and are skipped', async ({ page }) => {
  await open(page);
  await page.getByLabel('Chords to place').fill('C-Hx-G');
  await expect(page.locator('.pgr-chip.bad')).toHaveText('Hx ?');
  await page.getByRole('button', { name: 'PLACE CHORDS' }).click();
  await expect(page.getByTestId('notes')).toHaveAttribute('data-chords', 'C G');
});

test('draw a note, erase it with the Erase tool', async ({ page }) => {
  await open(page);
  const g = await geo(page);
  const q = g.at(1.05, g.top - 4);
  await page.mouse.click(q.x, q.y);
  await expect(page.getByTestId('notes')).toHaveAttribute('data-notes', '1');
  await page.keyboard.press('d');
  await page.mouse.click(q.x + 4, q.y);
  await expect(page.getByTestId('notes')).toHaveAttribute('data-notes', '0');
});

test('stretch a note from either end, move a whole selection, tap a note to delete it', async ({ page }) => {
  await open(page);
  let g = await geo(page);
  const p1 = g.top - 4,
    p2 = g.top - 7;
  for (const [b, p] of [
    [1, p1],
    [2, p2],
  ] as const) {
    const q = g.at(b + 0.05, p);
    await page.mouse.click(q.x, q.y);
  }
  g = await geo(page);
  expect(g.notes.map((n) => [n.start, n.length])).toEqual([
    [1, 1],
    [2, 1],
  ]);
  // the right edge of note 1 out to beat 2.5
  let a = g.at(1.97, p1),
    b = g.at(2.5, p1);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await page.mouse.up();
  g = await geo(page);
  expect(g.notes[0]).toMatchObject({ start: 1, length: 1.5 });
  // the left edge back to beat 0.5: the start moves, the end stays
  a = g.at(1.02, p1);
  b = g.at(0.5, p1);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await page.mouse.up();
  g = await geo(page);
  expect(g.notes[0]).toMatchObject({ start: 0.5, length: 2 });
  // Ctrl+A, then drag one note: every note moves one beat right and two keys up together
  await page.keyboard.press('Control+a');
  a = g.at(1.5, p1);
  b = g.at(2.5, p1 + 2);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 8 });
  await page.mouse.up();
  g = await geo(page);
  expect(g.notes.map((n) => [n.pitch, n.start])).toEqual([
    [p1 + 2, 1.5],
    [p2 + 2, 3],
  ]);
  // a tap on a note (no drag) deletes it; one undo brings it back
  const t = g.at(3.5, p2 + 2);
  await page.mouse.click(t.x, t.y);
  await expect(page.getByTestId('notes')).toHaveAttribute('data-notes', '1');
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('notes')).toHaveAttribute('data-notes', '2');
});

test('copy notes and paste them at the ruler cursor; the Pattern grows', async ({ page }) => {
  await open(page);
  const g = await geo(page);
  for (const b of [0, 1, 2]) {
    const q = g.at(b + 0.05, g.top - 4 - b);
    await page.mouse.click(q.x, q.y);
  }
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+c');
  const r = g.at(8, g.top); // the ruler at the end of the starter's 2 bars
  await page.mouse.click(r.x - 2, g.box.y + 12);
  await page.keyboard.press('Control+v');
  await expect(page.getByTestId('notes')).toHaveAttribute('data-notes', '6');
  await expect(page.getByLabel('Pattern length')).toContainText('4 BARS'); // Ctrl+A copied all 2 bars
});

test('TRANSPOSE moves the track and Reset brings it back; Force to Key moves notes into the key', async ({
  page,
}) => {
  await open(page);
  const g = await geo(page);
  let black = g.top - 4;
  while (![1, 3, 6, 8, 10].includes(black % 12)) black--;
  const q = g.at(0.05, black);
  await page.mouse.click(q.x, q.y);
  const p0 = (await geo(page)).notes[0]!.pitch;
  await page.getByRole('button', { name: '+1', exact: true }).click();
  await page.getByRole('button', { name: 'Oct +' }).click();
  await expect(page.locator('.pgr-sec', { hasText: 'TRANSPOSE' }).locator('.pl-lcd')).toContainText(
    '+13 semitones',
  );
  expect((await geo(page)).notes[0]!.pitch).toBe(p0 + 13);
  await page.getByRole('button', { name: 'Reset' }).click();
  expect((await geo(page)).notes[0]!.pitch).toBe(p0);
  // the note is on a black key: C major (ROOT C) moves it to the nearest white key, dashed
  await page.getByLabel('Force to Key root').click();
  await page.getByRole('menuitemcheckbox', { name: 'C', exact: true }).click();
  await page.getByRole('button', { name: 'Major', exact: true }).click();
  const n = (await geo(page)).notes[0]!;
  expect([0, 2, 4, 5, 7, 9, 11]).toContain(n.pitch % 12);
  expect(n.forcedFrom).toBe(p0);
});

test('the velocity lane sets velocities; views show and hide the rows', async ({ page }) => {
  await open(page);
  const g = await geo(page);
  const q = g.at(1.05, g.top - 4);
  await page.mouse.click(q.x, q.y);
  // velocity lane: bottom 84 px of the canvas; drag low
  const vx = g.box.x + 84 + (1 - g.scroll) * g.ppb + 1,
    vy = g.box.y + g.box.height - 20;
  await page.mouse.move(vx, vy - 40);
  await page.mouse.down();
  await page.mouse.move(vx, vy, { steps: 3 });
  await page.mouse.up();
  expect((await geo(page)).notes[0]!.vel).toBeLessThan(40);
  await page.keyboard.press('Alt+2'); // NOTES ONLY: no EDIT row
  await expect(page.getByRole('button', { name: 'Draw (P)' })).toHaveCount(0);
  await page.keyboard.press('Alt+6'); // ARP
  await expect(page.getByRole('button', { name: /^Arp (ON|OFF)$/ })).toBeVisible();
  await page.getByRole('button', { name: /^Arp OFF$/ }).click();
  await expect(page.getByRole('button', { name: 'Arp ON' })).toBeVisible();
});

test('WHAT CHORD NEXT? offers chords after the last one; CHORD MODE deletes a whole chord with one tap', async ({
  page,
}) => {
  await open(page);
  await page.getByLabel('Chords to place').fill('Am-F-C');
  await page.getByRole('button', { name: 'PLACE CHORDS' }).click();
  const next = page.getByRole('group', { name: 'What chord next?' });
  await expect(next.getByRole('button')).toHaveText(['F', 'Dm', 'G']); // A minor: III → VI, iv, VII
  await next.getByRole('button', { name: 'G' }).click();
  await expect(page.getByTestId('notes')).toHaveAttribute('data-chords', 'Am F C G');
  await page.getByRole('button', { name: /^CHORD MODE/ }).click();
  const g = await geo(page);
  const pick = g.notes
    .filter((n) => n.start === 12)
    .sort((a, b) => Math.abs(a.pitch - (g.top - 4)) - Math.abs(b.pitch - (g.top - 4)))[0]!;
  const q = g.at(12.5, pick.pitch);
  await page.mouse.click(q.x, q.y);
  await expect(page.getByTestId('notes')).toHaveAttribute('data-notes', String(9)); // 12 - the G chord's 3
});

test('HIDE TOP / HIDE BOTTOM work as on BEAT GRID and SONG; the notes grow into the room', async ({
  page,
}) => {
  await page.goto('/');
  const box = page.locator('.pgr-box');
  // the F-keys work once the app has started (a key pressed during the first paint can be missed)
  await expect(async () => {
    await page.keyboard.press('F7');
    await expect(box).toBeVisible({ timeout: 1000 });
  }).toPass();
  const h0 = (await box.boundingBox())!.height;
  await page.getByRole('button', { name: '▾ HIDE TOP' }).click();
  await expect(page.getByRole('radiogroup', { name: 'View' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Instrument' })).toHaveCount(0);
  await page.getByRole('button', { name: '▾ HIDE BOTTOM' }).click();
  await expect(page.getByRole('button', { name: '+ TRACK' })).toHaveCount(0);
  await expect(page.locator('.foot')).toBeHidden();
  await expect.poll(async () => (await box.boundingBox())!.height).toBeGreaterThan(h0 + 100);
  // both fold buttons stay, side by side
  const y = async (name: string) => (await page.getByRole('button', { name }).boundingBox())!.y;
  await expect
    .poll(async () => Math.abs((await y('▸ SHOW TOP')) - (await y('▸ SHOW BOTTOM'))))
    .toBeLessThan(2);
  await page.keyboard.press('F5'); // SONG has its own folds: its footer is back
  await expect(page.locator('.foot')).toBeVisible();
  await page.getByRole('button', { name: '▾ HIDE BOTTOM' }).click();
  await expect(page.getByRole('button', { name: '+ PATTERN ROW' })).toHaveCount(0);
  await expect(page.locator('.foot')).toBeHidden();
  await page.getByRole('button', { name: '▾ HIDE TOP' }).click();
  await expect(page.getByRole('button', { name: 'LOOP', exact: true })).toBeHidden();
  await expect(page.getByRole('button', { name: /PATTERNS/ })).toBeVisible();
});
