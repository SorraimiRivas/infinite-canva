/**
 * Big pictures: a full-page screenshot must land wide enough to read, and
 * stay pixel-sharp when zoomed in, all the way down the page.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromium, type Browser, type Page } from 'playwright';
import { png } from './png';
import { E2E_APP_PORT } from './setup';

let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM_PATH || undefined, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
});
afterAll(() => browser?.close());

/** Darkest and brightest pixel in a strip of the screen, read from a real screenshot. */
async function contrast(page: Page, clip: { x: number; y: number; width: number; height: number }) {
  const shot = (await page.screenshot({ clip })).toString('base64');
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let min = 255;
    let max = 0;
    for (let i = 0; i < d.length; i += 4) {
      min = Math.min(min, d[i]);
      max = Math.max(max, d[i]);
    }
    return { min, max };
  }, shot);
}

describe('large pictures', () => {
  it('place a tall screenshot at a readable width and keep it sharp when zoomed in', async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    try {
      await page.goto(`http://localhost:${E2E_APP_PORT}`);
      // 600×9000 with 2px black and white stripes: taller than any single texture we upload.
      const stripes = png(600, 9000, (x) => (Math.floor(x / 2) % 2 ? 255 : 0));
      await page.locator('.dock input[type=file]').setInputFiles([{ name: 'full-page.png', mimeType: 'image/png', buffer: stripes }]);
      const width = page.locator('.inspector input[aria-label="Width"]');
      await width.waitFor();
      // Lands at its own size: one picture pixel is one canvas unit, not shrunk to fit the view.
      expect(Number(await width.inputValue())).toBe(600);
      expect(Number(await page.locator('.inspector input[aria-label="Height"]').inputValue())).toBe(9000);

      // Fold the map away so it cannot sit over the picture, fit the whole picture, then zoom far in.
      await page.locator('.map-panel .map-head').click();
      await page.keyboard.press('Shift+2');
      await page.waitForTimeout(1500);
      const num = async (label: string) => Number(await page.locator(`.inspector input[aria-label="${label}"]`).inputValue());
      const cam = await page.evaluate(
        () =>
          new Promise<{ x: number; y: number; zoom: number }>((res) => {
            const r = indexedDB.open('infinite-canvas-story');
            r.onsuccess = () => {
              const q = r.result.transaction('boards').objectStore('boards').getAll();
              q.onsuccess = () => res(q.result[0].camera);
            };
          }),
      );
      const box = (await page.locator('.canvas-host canvas').boundingBox())!;
      // Half way down the picture, past the first 4096px tile, and clear of the dock.
      const spot = {
        x: box.x + ((await num('X')) + 300 - cam.x) * cam.zoom,
        y: box.y + ((await num('Y')) + 5000 - cam.y) * cam.zoom,
      };
      await page.mouse.move(spot.x, spot.y);
      await page.keyboard.down('Control');
      for (let i = 0; i < 60; i++) await page.mouse.wheel(0, -200);
      await page.keyboard.up('Control');
      await expect.poll(() => page.locator('.zoom-level').textContent()).toContain('800%');
      await page.waitForTimeout(500);

      // At 800% each stripe is 16 screen px: a sharp picture shows pure black and pure white.
      const c = await contrast(page, { x: spot.x - 40, y: spot.y - 4, width: 80, height: 8 });
      expect(c.min).toBeLessThan(40);
      expect(c.max).toBeGreaterThan(215);
    } finally {
      await ctx.close();
    }
  });

  it('gives new items the same size at every zoom level', async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    try {
      await page.goto(`http://localhost:${E2E_APP_PORT}`);
      const bar = page.getByRole('group', { name: 'View' });
      const dock = page.getByRole('navigation', { name: 'Tools' });
      const field = (label: string) => page.locator(`.inspector input[aria-label="${label}"]`);
      const picture = png(300, 200, () => 128);
      const sizes: Record<string, number[]> = {};
      for (const [name, clicks, button] of [['zoomed in', 6, 'Zoom in'], ['zoomed out', 11, 'Zoom out']] as const) {
        for (let i = 0; i < clicks; i++) await bar.getByRole('button', { name: button }).click();
        // A picture, then a shape dropped with a single click.
        await page.locator('.dock input[type=file]').setInputFiles([{ name: `${name}.png`, mimeType: 'image/png', buffer: picture }]);
        await expect.poll(() => page.locator('.inspector .ui-panel-title').textContent()).toBe('Image');
        const img = [Number(await field('Width').inputValue()), Number(await field('Height').inputValue())];
        await page.keyboard.press('Escape');
        await dock.getByRole('button', { name: 'Rectangle' }).click();
        await page.mouse.click(520, 620);
        await expect.poll(() => page.locator('.inspector .ui-panel-title').textContent()).toBe('Rectangle');
        sizes[name] = [...img, Number(await field('Width').inputValue()), Number(await field('Height').inputValue())];
        await page.keyboard.press('Escape');
      }
      // 160% and 50%: same picture size (its own pixels) and same default shape, in canvas units.
      expect(sizes['zoomed in']).toEqual([300, 200, 120, 120]);
      expect(sizes['zoomed out']).toEqual(sizes['zoomed in']);
    } finally {
      await ctx.close();
    }
  });
});
