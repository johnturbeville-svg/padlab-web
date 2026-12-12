import { expect, test, type Page } from '@playwright/test';

// FL Studio habits John chose for PADLAB (docs/PARITY_PLAN.md, "FL Studio adoptions").
test.use({ viewport: { width: 1280, height: 1200 } });

/* eslint-disable @typescript-eslint/no-explicit-any -- song data read back from the page */
type Dbg = { padlab: { store: { get(): any; edit(label: string, fn: (d: any) => void): void } } };
/* eslint-enable @typescript-eslint/no-explicit-any */
const song = (page: Page) => page.evaluate(() => (globalThis as unknown as Dbg).padlab.store.get());
const steps = async (page: Page, trackId: string) =>
  (
    (await song(page)).blocks[0].parts.find((p: { trackId: string }) => p.trackId === trackId)?.steps ?? []
  ).map((s: { i: number }) => s.i);

test('BEAT GRID: FILL EACH 4 STEPS from the track menu; right-drag erases along the row', async ({
  page,
}) => {
  await page.goto('/?debug');
  await page.getByRole('button', { name: 'Bass Drum track menu' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'FILL EACH 4 STEPS' }).click();
  expect(await steps(page, 't1')).toEqual([0, 4, 8, 12, 16, 20, 24, 28]); // the starter Pattern is 2 bars
  const a = (await page.getByRole('button', { name: 'Bass Drum step 1', exact: true }).boundingBox())!;
  const b = (await page.getByRole('button', { name: 'Bass Drum step 9', exact: true }).boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(b.x + b.width / 2, b.y + 40, { steps: 8 }); // drifting off the row never erases other rows
  await page.mouse.up({ button: 'right' });
  expect(await steps(page, 't1')).toEqual([12, 16, 20, 24, 28]);
  await expect(page.locator('.pl-menu')).toHaveCount(0);
});

test('PIANO GRID: Shift+drag copies, RANDOMIZE VELOCITY, right-drag erases a row', async ({ page }) => {
  await page.goto('/?debug');
  await page.evaluate(() =>
    (globalThis as unknown as Dbg).padlab.store.edit('notes', (d) => {
      d.blocks[0].parts.push({
        trackId: 't7',
        steps: [],
        notes: [0, 1, 2, 3].map((b) => ({ pitch: 64, start: b, length: 0.5, vel: 100 })),
      });
    }),
  );
  await page.getByRole('button', { name: /^PIANO GRID/ }).click();
  const cv = page.getByTestId('notes');
  const box = (await cv.boundingBox())!;
  const n = async (k: string) => Number(await cv.getAttribute(`data-${k}`));
  const [top, ppb, rowh, nay] = [await n('top'), await n('ppb'), await n('rowh'), await n('nay')];
  const at = (beat: number, pitch: number) => ({
    x: box.x + 84 + beat * ppb,
    y: box.y + nay + (top - pitch) * rowh + rowh / 2,
  });
  const notes = async () =>
    (await song(page)).blocks[0].parts.find((p: { trackId: string }) => p.trackId === 't7').notes;
  // Shift + drag the first note up 3 semitones: a copy moves, the original stays
  const p0 = at(0.2, 64);
  await page.keyboard.down('Shift');
  await page.mouse.move(p0.x, p0.y);
  await page.mouse.down();
  await page.mouse.move(p0.x, p0.y - 3 * rowh, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  expect((await notes()).map((x: { pitch: number }) => x.pitch).sort()).toEqual([64, 64, 64, 64, 67]);
  // RANDOMIZE VELOCITY (Alt+R) on all notes
  await page.keyboard.press('Escape');
  await page.keyboard.press('Alt+r');
  const vels = (await notes()).map((x: { vel: number }) => x.vel);
  expect(vels.every((v: number) => v >= 88 && v <= 112)).toBe(true);
  expect(new Set(vels).size).toBeGreaterThan(1);
  // right-drag along the 64 row from beat 1 to beat 3.5: three notes go, the copy on 67 stays
  const r0 = at(1.2, 64),
    r1 = at(3.4, 64);
  await page.mouse.move(r0.x, r0.y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(r1.x, r1.y + rowh * 2, { steps: 10 });
  await page.mouse.up({ button: 'right' });
  expect((await notes()).map((x: { pitch: number; start: number }) => [x.pitch, x.start])).toEqual([
    [64, 0],
    [67, 0],
  ]);
});

test('SONG: MAKE UNIQUE (Ctrl+G), SPLIT BY TRACK, the PIANO GRID panel, right-drag erase', async ({
  page,
}) => {
  await page.goto('/?debug');
  await page.getByRole('button', { name: 'Bass Drum step 1', exact: true }).click();
  await page.getByRole('button', { name: 'Snare step 5', exact: true }).click();
  await page.getByRole('button', { name: /SONG/ }).first().click();
  const r = (await page.locator('[data-row="b0"]').boundingBox())!;
  const w = (await page.locator('.tl-bars.ruler').boundingBox())!.width / 256;
  for (const bar of [0, 2, 4]) await page.mouse.click(r.x + bar * w + 5, r.y + 10); // 2-bar Pattern
  // Ctrl+G on the selected (last placed) clip
  await page.keyboard.press('Control+g');
  let s = await song(page);
  expect(s.blocks.map((b: { name: string }) => b.name)).toEqual(['Pattern 1', 'Pattern 1 b']);
  expect(s.arrange.clips.map((c: { blockId: string }) => c.blockId)).toEqual(['b1', 'b1', s.blocks[1].id]);
  // SPLIT BY TRACK on the first clip
  await page.mouse.click(r.x + 5, r.y + 10, { button: 'right' });
  await page.getByRole('menuitemcheckbox', { name: /SPLIT BY TRACK/ }).click();
  s = await song(page);
  expect(s.blocks.map((b: { name: string }) => b.name)).toContain('Pattern 1 · Snare');
  expect(s.arrange.clips.filter((c: { startBar: number }) => c.startBar === 0)).toHaveLength(2);
  // double-click a clip: its notes open in a PIANO GRID panel under the timeline
  await page.mouse.dblclick(r.x + 2 * w + 5, r.y + 10);
  await expect(page.getByRole('region', { name: 'PIANO GRID panel' })).toBeVisible();
  await page.getByRole('button', { name: 'Close the PIANO GRID panel' }).click();
  // right-drag along ROW 1 erases its clips; a plain right-click still opens the menu
  const before = (await song(page)).arrange.clips.length;
  await page.mouse.move(r.x + 2 * w + 5, r.y + 10);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(r.x + 4 * w + 20, r.y + 60, { steps: 8 });
  await page.mouse.up({ button: 'right' });
  expect((await song(page)).arrange.clips.length).toBe(before - 2);
  await expect(page.locator('.pl-menu')).toHaveCount(0);
});

test('POSITION shows the time under the bars', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('position-time')).toHaveText('0:00');
});
