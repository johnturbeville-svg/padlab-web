import { expect, test } from '@playwright/test';

// John's "older eyes" rules (CLAUDE.md, non-negotiable), checked on every screen in touch mode at the Dell
// Latitude 7220 size: text ≥ 14 px, secondary text never dimmer than #C4C8CE, LCD captions on one line, and every
// control at least 24 px (WCAG 2.2 target size; John 2026-12-12 traded the old 44 px for grid room). Allowed: the
// "by VR.FX" lockup (brand art), links inside running text, and LIVE PADS' kit and note pads, which are sized to fill
// the screen.
const SCREENS: [string, string][] = [
  ['BEAT GRID', 'F6'],
  ['SONG', 'F5'],
  ['PIANO GRID', 'F7'],
  ['MIXER', 'F9'],
  ['LIVE PADS', 'F2'],
  ['FINISH', 'F10'],
  ['SOUNDS', 'F8'],
  ['EXPORT', 'F12'],
  ['NOTES', 'F11'],
  ['CLOUD', 'F4'],
];
// the Dell Latitude 7220, and a folding phone open (Galaxy Z Fold inner screen)
const SIZES = [
  { size: 'Latitude 1280×720', viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 },
  { size: 'Fold 840×760', viewport: { width: 840, height: 760 }, deviceScaleFactor: 2.6 },
];
for (const { size, viewport, deviceScaleFactor } of SIZES)
  test.describe(size, () => {
    test.use({ viewport, deviceScaleFactor, hasTouch: true });

    test('every screen keeps the readability and target-size rules', async ({ page }) => {
      await page.goto('/');
      await page.getByTestId('play').waitFor();
      const problems: string[] = [];
      for (const [name, key] of SCREENS) {
        await page.keyboard.press(key);
        await page.waitForTimeout(300);
        const found = await page.evaluate(() => {
          const lum = (c: string) => {
            const [r, g, b] = (c.match(/[\d.]+/g) ?? ['0', '0', '0']).map(Number) as [number, number, number];
            const f = (x: number) => ((x /= 255) <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
            return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
          };
          const grey = (c: string) => {
            const m = (c.match(/[\d.]+/g) ?? ['0', '0', '0']).slice(0, 3).map(Number);
            return Math.max(...m) - Math.min(...m) < 40;
          };
          const floor = lum('rgb(196, 200, 206)') - 0.02;
          const shown = (el: Element) => {
            const r = el.getBoundingClientRect();
            if (r.width < 1 || r.height < 1) return false;
            for (let e: Element | null = el; e; e = e.parentElement) {
              const s = getComputedStyle(e);
              if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) return false;
            }
            return true;
          };
          const opacity = (el: Element) => {
            let o = 1;
            for (let e: Element | null = el; e; e = e.parentElement) o *= +getComputedStyle(e).opacity;
            return o;
          };
          const name = (el: Element) =>
            `${el.tagName.toLowerCase()}.${[...el.classList].join('.')} "${(el.textContent ?? '').trim().slice(0, 24)}"`;
          const out = new Set<string>();
          for (const el of document.querySelectorAll('body *')) {
            if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()) || !shown(el))
              continue;
            if (el.closest('svg, .pl-nameplate')) continue;
            const s = getComputedStyle(el);
            if (parseFloat(s.fontSize) < 14) out.add(`text ${s.fontSize}: ${name(el)}`);
            const l = lum(s.color) * opacity(el);
            // dark grey on LIVE PADS' white keys is dark-on-white, not dim
            if (grey(s.color) && l > 0.03 && l < floor && !el.closest('.lp-w'))
              out.add(`dim ${s.color}: ${name(el)}`);
            if (
              el.classList.contains('pl-lcd-l') &&
              el.getBoundingClientRect().height > parseFloat(s.fontSize) * 1.6
            )
              out.add(`caption wraps: ${name(el)}`);
          }
          const targets =
            'button, [role=button], input:not([type=hidden]), select, textarea, [role=slider], [role=checkbox], [role=switch], [role=tab], [role=menuitem], [role=menuitemcheckbox]';
          for (const el of document.querySelectorAll(targets)) {
            if (!shown(el) || el.matches('.lp-piece, .lp-note')) continue;
            const r = el.getBoundingClientRect();
            if (r.width < 23.5 || r.height < 23.5)
              out.add(`target ${Math.round(r.width)}×${Math.round(r.height)}: ${name(el)}`);
          }
          return [...out];
        });
        problems.push(...found.map((p) => `${name}: ${p}`));
      }
      expect(problems).toEqual([]);
    });
  });
