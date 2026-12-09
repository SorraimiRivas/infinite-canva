/**
 * Asset cards in the left panel: a long file name or a very tall picture must
 * not stretch a card past the panel, and every counted asset must be visible.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromium, type Browser } from 'playwright';
import { png } from './png';
import { E2E_APP_PORT } from './setup';

let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM_PATH || undefined, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
});
afterAll(() => browser?.close());

describe('asset library', () => {
  it('keeps every card inside the panel, whatever the file name or picture shape', async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    try {
      await page.goto(`http://localhost:${E2E_APP_PORT}`);
      await page.locator('.library input[type=file]').setInputFiles([
        { name: 'screencapture-a-very-long-file-name-from-a-website-2026-11-28-17_21_04.png', mimeType: 'image/png', buffer: png(200, 3000, 120) },
        { name: 'wide.png', mimeType: 'image/png', buffer: png(1200, 100, 200) },
      ]);
      await expect.poll(() => page.locator('.library .asset').count()).toBe(2);
      await page.locator('.library .asset img').nth(1).waitFor();

      const report = await page.evaluate(() => {
        const panel = document.querySelector('.library')!.getBoundingClientRect();
        const cards = [...document.querySelectorAll<HTMLElement>('.library .asset')].map((el) => el.getBoundingClientRect());
        const thumbs = [...document.querySelectorAll<HTMLElement>('.library .asset .thumb')].map((el) => el.getBoundingClientRect());
        return {
          outside: cards.filter((r) => r.right > panel.right - 4 || r.left < panel.left + 4).length,
          widths: cards.map((r) => Math.round(r.width)),
          squares: thumbs.map((r) => Math.abs(r.width - r.height) < 1.5),
          counts: [...document.querySelectorAll('.library .asset-group-head .ui-count')].map((el) => el.textContent),
        };
      });
      expect(report.outside).toBe(0);
      expect(report.widths[0]).toBe(report.widths[1]);
      expect(report.squares).toEqual([true, true]);
      // The group count matches the cards a user can actually see.
      expect(report.counts).toEqual(['2']);
    } finally {
      await ctx.close();
    }
  });
});
