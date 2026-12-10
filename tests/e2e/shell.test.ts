/** App shell: side panels resize by dragging their edge, and the view bar steps zoom and toggles the map. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromium, type Browser, type Page } from 'playwright';
import { E2E_APP_PORT } from './setup';

let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM_PATH || undefined, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
});
afterAll(() => browser?.close());

const width = async (page: Page, sel: string) => Math.round((await page.locator(sel).boundingBox())!.width);

async function dragHandle(page: Page, name: string, dx: number) {
  const h = (await page.getByRole('separator', { name }).boundingBox())!;
  await page.mouse.move(h.x + h.width / 2, h.y + 200);
  await page.mouse.down();
  await page.mouse.move(h.x + h.width / 2 + dx / 2, h.y + 210, { steps: 3 });
  await page.mouse.move(h.x + h.width / 2 + dx, h.y + 220, { steps: 3 });
  await page.mouse.up();
}

/** True when two elements' boxes intersect. */
async function overlap(page: Page, a: string, b: string) {
  const [p, q] = [(await page.locator(a).boundingBox())!, (await page.locator(b).boundingBox())!];
  return p.x < q.x + q.width && q.x < p.x + p.width && p.y < q.y + q.height && q.y < p.y + p.height;
}

describe('app shell', () => {
  it('resizes both side panels by dragging, within limits, and remembers the widths', async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    try {
      await page.goto(`http://localhost:${E2E_APP_PORT}`);
      // Draw a rectangle so the settings panel opens on it.
      await page.getByRole('navigation', { name: 'Tools' }).getByRole('button', { name: 'Rectangle' }).click();
      await page.mouse.move(320, 110);
      await page.mouse.down();
      await page.mouse.move(420, 190, { steps: 4 });
      await page.mouse.up();
      await page.locator('.inspector').waitFor();
      expect(await width(page, '.library')).toBe(256);
      // With both panels open the dock and the view bar still fit side by side.
      await expect.poll(() => overlap(page, '.dock', '.view-bar')).toBe(false);

      await dragHandle(page, 'Resize the library panel', 120);
      expect(await width(page, '.library')).toBe(376);
      // Dragging the settings panel's edge to the left makes it wider.
      await dragHandle(page, 'Resize the settings panel', -90);
      expect(await width(page, '.inspector')).toBe(346);
      // The view bar keeps clear of the wider settings panel.
      const bar = (await page.locator('.view-bar').boundingBox())!;
      const insp = (await page.locator('.inspector').boundingBox())!;
      expect(bar.x + bar.width).toBeLessThan(insp.x);
      // The canvas left visible is now too narrow for both bars on one row: they stack instead of overlapping.
      await expect.poll(() => overlap(page, '.dock', '.view-bar')).toBe(false);
      await expect.poll(() => overlap(page, '.dock', '.inspector')).toBe(false);

      // Limits: it cannot be dragged shut or across the whole window.
      await dragHandle(page, 'Resize the library panel', -900);
      expect(await width(page, '.library')).toBe(220);
      await dragHandle(page, 'Resize the library panel', 900);
      expect(await width(page, '.library')).toBe(520);

      await page.reload();
      await page.locator('.library').waitFor();
      expect(await width(page, '.library')).toBe(520);

      // The board canvas follows the space the panels leave: no dead strip after a resize or when the library closes.
      const fills = () =>
        page.evaluate(() => {
          const h = document.querySelector('.canvas-host')!.getBoundingClientRect();
          const c = document.querySelector('.canvas-host canvas')!.getBoundingClientRect();
          return Math.round(h.width - c.width);
        });
      await expect.poll(fills).toBe(0);
      await page.keyboard.press('Control+Shift+L');
      await expect.poll(fills).toBe(0);
      await page.keyboard.press('Control+Shift+L');
      await page.locator('.library').waitFor();

      // Double-click puts it back.
      await page.getByRole('separator', { name: 'Resize the library panel' }).dblclick();
      expect(await width(page, '.library')).toBe(256);
    } finally {
      await ctx.close();
    }
  });

  it('steps zoom by 10% and toggles the map from one bar', async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    try {
      await page.goto(`http://localhost:${E2E_APP_PORT}`);
      const bar = page.getByRole('group', { name: 'View' });
      const label = page.locator('.zoom-level');
      await expect.poll(() => label.textContent()).toBe('100%');
      await bar.getByRole('button', { name: 'Zoom in' }).click();
      await bar.getByRole('button', { name: 'Zoom in' }).click();
      await expect.poll(() => label.textContent()).toBe('120%');
      for (let i = 0; i < 3; i++) await bar.getByRole('button', { name: 'Zoom out' }).click();
      await expect.poll(() => label.textContent()).toBe('90%');

      const map = bar.getByRole('button', { name: 'Map' });
      const wasOpen = (await map.getAttribute('aria-pressed')) === 'true';
      expect(await page.locator('.map-panel').count()).toBe(wasOpen ? 1 : 0);
      await map.click();
      expect(await page.locator('.map-panel').count()).toBe(wasOpen ? 0 : 1);
      // Bar and dock are the same height and sit on the same line.
      const b = (await page.locator('.view-bar').boundingBox())!;
      const d = (await page.locator('.dock').boundingBox())!;
      expect([Math.round(b.y), Math.round(b.height)]).toEqual([Math.round(d.y), Math.round(d.height)]);
    } finally {
      await ctx.close();
    }
  });
});
