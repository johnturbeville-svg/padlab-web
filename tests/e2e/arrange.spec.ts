import { expect, test, type Page } from '@playwright/test';

/** A 2-second 440 Hz mono WAV, made in the test. */
function wav(): Buffer {
  const sr = 48000,
    n = sr * 2,
    b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + n * 2, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sr, 24);
  b.writeUInt32LE(sr * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++)
    b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / sr) * 12000), 44 + i * 2);
  return b;
}

test.use({ viewport: { width: 1920, height: 1080 } });

/* eslint-disable @typescript-eslint/no-explicit-any -- song data read back from the page */
type Dbg = {
  padlab: {
    store: { get(): any; edit(label: string, fn: (d: any) => void): void };
    audioSlot(p: string): number | undefined;
  };
};
/* eslint-enable @typescript-eslint/no-explicit-any */
const song = (page: Page) => page.evaluate(() => (globalThis as unknown as Dbg).padlab.store.get());
async function row(page: Page, key: string) {
  return (await page.locator(`[data-row="${key}"]`).boundingBox())!;
}
/** Width of one bar on screen (the ruler spans the whole timeline). */
async function barWidth(page: Page) {
  const bars = Number((await page.getByTestId('song-bars').textContent())!.replace(/\D/g, ''));
  return (await page.locator('.tl-bars.ruler').boundingBox())!.width / bars;
}
async function openSong(page: Page) {
  await page.goto('/?debug');
  await page.getByRole('button', { name: /SONG/ }).first().click();
}

test('SONG has 8 Pattern rows and 256 bars to start; placing on a spare row makes it', async ({ page }) => {
  await openSong(page);
  await expect(page.locator('[data-kind="block"]')).toHaveCount(8);
  await expect(page.getByTestId('song-bars')).toHaveText('256 BARS');
  await expect(page.getByTestId('song-zoom')).toHaveText('24 BARS');
  const r = await row(page, 'b5'),
    w = await barWidth(page);
  await page.mouse.click(r.x + 2 * w + 5, r.y + 10); // ROW 6, bar 3
  const s = await song(page);
  const blockRows = s.arrange.lanes.filter((l: { type: string }) => l.type === 'block');
  expect(blockRows.length).toBeGreaterThanOrEqual(6);
  expect(s.arrange.clips).toMatchObject([{ laneId: blockRows[5].id, startBar: 2, lengthBars: 2 }]);
  // A taken spot is refused (Windows): with BEAT snap, the 2-bar Pattern at bar 2, beat 3 would run into it
  await page.getByRole('button', { name: 'BEAT', exact: true }).click();
  await page.mouse.click(r.x + 1.6 * w, r.y + 10);
  await expect(page.locator('.arr-status')).toContainText('That spot is taken');
  // SONG length: tap for more bars
  await page.getByRole('button', { name: 'Song length' }).click();
  await page.getByRole('menuitemcheckbox', { name: '+ 64 MORE BARS' }).click();
  await expect(page.getByTestId('song-bars')).toHaveText('320 BARS');
});

test('clips stretch, move to another row and copy with Ctrl; BEAT snap places on a beat', async ({
  page,
}) => {
  await openSong(page);
  await page.getByRole('button', { name: 'Show fewer bars' }).click(); // 16 bars across
  const r = await row(page, 'b0'),
    w = await barWidth(page);
  await page.mouse.click(r.x + 5, r.y + 10);
  // stretch from the right edge (the starter Pattern is 2 bars) to 3 bars
  await page.mouse.move(r.x + 2 * w - 4, r.y + 10);
  await page.mouse.down();
  await page.mouse.move(r.x + 3 * w, r.y + 10, { steps: 5 });
  await page.mouse.up();
  expect((await song(page)).arrange.clips[0]).toMatchObject({ startBar: 0, lengthBars: 3 });
  // move it to ROW 2, bar 5
  const r2 = await row(page, 'b1');
  await page.mouse.move(r.x + w, r.y + 10);
  await page.mouse.down();
  await page.mouse.move(r2.x + 5 * w, r2.y + 10, { steps: 8 });
  await page.mouse.up();
  let s = await song(page);
  expect(s.arrange.clips).toHaveLength(1);
  expect(s.arrange.clips[0]).toMatchObject({
    laneId: s.arrange.lanes.filter((l: { type: string }) => l.type === 'block')[1].id,
    startBar: 4,
  });
  // Ctrl+drag copies it 4 bars later
  await page.keyboard.down('Control');
  await page.mouse.move(r2.x + 5 * w, r2.y + 10);
  await page.mouse.down();
  await page.mouse.move(r2.x + 9 * w, r2.y + 10, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up('Control');
  s = await song(page);
  expect(s.arrange.clips.map((c: { startBar: number }) => c.startBar).sort()).toEqual([4, 8]);
  // BEAT snap: a Pattern lands on beat 2 of bar 1 on ROW 3
  await page.getByRole('button', { name: 'BEAT', exact: true }).click();
  const r3 = await row(page, 'b2');
  await page.mouse.click(r3.x + w * 0.3, r3.y + 10);
  s = await song(page);
  expect(s.arrange.clips[2].startBar).toBeCloseTo(0.25);
  // Ctrl+Z takes the last one back
  await page.keyboard.press('Control+z');
  expect((await song(page)).arrange.clips).toHaveLength(2);
});

test('build a song from 5 Patterns plus an audio clip and automation, and play it', async ({ page }) => {
  await openSong(page);
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: '+ NEW' }).click(); // 5 Patterns in all
  await expect(page.locator('.bitem')).toHaveCount(5);
  const L1 = await row(page, 'b0'),
    barW = await barWidth(page);
  for (const [i, bar] of [
    [0, 0],
    [1, 4],
    [2, 8],
    [3, 12],
    [4, 16],
    [0, 23],
  ] as const) {
    await page.locator('.bitem').nth(i).click();
    await page.mouse.click(L1.x + bar * barW + 10, L1.y + 20);
  }
  expect((await song(page)).arrange.clips).toHaveLength(6);
  // Audio clip
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'tone.wav', mimeType: 'audio/wav', buffer: wav() });
  await expect(page.locator('.clip.audio')).toHaveCount(1);
  // Automation on the Bass Drum volume: it starts with one point at the MIXER level, then add one
  await page.getByRole('button', { name: '+ AUTOMATION' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Volume' }).first().click();
  await expect(page.locator('.autolane circle')).toHaveCount(1);
  const auto = (await row(page, 'x0'))!;
  await page.mouse.click(auto.x + 8 * barW, auto.y + auto.height - 8);
  await expect(page.locator('.autolane circle')).toHaveCount(2);
  // It plays as a song (SONG is the play mode on this screen once Patterns are placed)
  await expect(page.getByRole('button', { name: 'SONG', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /PLAY/ }).first().click();
  await expect(page.getByTestId('position')).not.toHaveText('1.1.1', { timeout: 5000 });
  await expect
    .poll(() => page.evaluate(() => (globalThis as unknown as Dbg).padlab.audioSlot('audio/tone.wav')))
    .toBeGreaterThanOrEqual(12288);
  await page.getByTestId('stop').click();
});

test('Re-voice makes a Pattern with the same notes and new sounds', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Acoustic Grand Piano step 1', exact: true }).click();
  await page.getByRole('button', { name: /SONG/ }).first().click();
  await page.getByRole('button', { name: 'RE-VOICE' }).click();
  await page.getByRole('button', { name: 'Sound for Acoustic Grand Piano' }).click(); // next sound in the family
  await expect(page.getByRole('button', { name: 'Sound for Acoustic Grand Piano' })).toContainText(
    'Bright Acoustic',
  );
  await page.getByRole('button', { name: 'CREATE PATTERN' }).click();
  await expect(page.locator('.bitem')).toHaveCount(2);
  await expect(page.locator('.bitem').nth(1)).toContainText('Pattern 1 (re-voiced)');
});

test('a Marker added from the menu moves every clip inside it', async ({ page }) => {
  await openSong(page);
  const L1 = await row(page, 'b0'),
    L2 = await row(page, 'b1'),
    w = await barWidth(page);
  await page.mouse.click(L1.x + 10, L1.y + 20); // bar 1
  await page.mouse.click(L2.x + 2 * w + 10, L2.y + 20); // bar 3
  const m = (await page.locator('.tl-bars.sections').boundingBox())!;
  await page.mouse.click(m.x + 10, m.y + 10);
  await page.getByRole('menuitemcheckbox', { name: 'ADD VERSE AT BAR 1' }).click();
  await expect(page.locator('.section')).toHaveText('VERSE');
  await page.mouse.move(m.x + 30, m.y + 10);
  await page.mouse.down();
  await page.mouse.move(m.x + 30 + 4 * w, m.y + 10, { steps: 6 });
  await page.mouse.up();
  const starts = (await song(page)).arrange.clips.map((c: { startBar: number }) => c.startBar).sort();
  expect(starts).toEqual([4, 6]);
});

test('takes: swipe across a take to comp it', async ({ page }) => {
  await openSong(page);
  // Two recorded takes, put in through the song (the recorder itself is tested in song-rec.spec.ts)
  await page.evaluate(() => {
    const st = (globalThis as unknown as Dbg).padlab.store;
    st.edit('Test takes', (d) => {
      d.tracks.push({ ...d.tracks[0], id: 'a1', name: 'Vox', instrument: { type: 'audio', id: 'audio' } });
      d.arrange.lanes.push({
        id: 'A1',
        name: 'Vox',
        type: 'audio',
        trackId: 'a1',
        takesOpen: true,
        takes: [
          { id: 'T1', name: 'Take 1', audio: 'audio/t1.wav', startBar: 0, lengthBars: 4, pass: 1 },
          { id: 'T2', name: 'Take 2', audio: 'audio/t2.wav', startBar: 0, lengthBars: 4, pass: 2 },
        ],
        compSegs: [{ startBar: 0, endBar: 4, takeId: 'T2' }],
      });
    });
  });
  const t1 = await row(page, 'A1.T1'),
    w = await barWidth(page);
  await page.mouse.move(t1.x + 1 * w + 2, t1.y + 10);
  await page.mouse.down();
  await page.mouse.move(t1.x + 2 * w + 10, t1.y + 10, { steps: 5 });
  await page.mouse.up();
  const lane = (await song(page)).arrange.lanes.find((l: { id: string }) => l.id === 'A1');
  expect(lane.compSegs).toEqual([
    { startBar: 0, endBar: 1, takeId: 'T2' },
    { startBar: 1, endBar: 3, takeId: 'T1' },
    { startBar: 3, endBar: 4, takeId: 'T2' },
  ]);
  await expect(page.locator('.arr-status')).toContainText('Take 1 now plays bars 2 to 4');
});
