/**
 * Layout guard for the settings sidebar: the artifacts users actually saw were
 * clipped segment labels, controls spilling past the panel and long decimals.
 * Checked in both themes on the item types with the busiest panels.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromium, type Browser, type Page } from 'playwright';
import { startAgent, waitFor, type Agent } from '../helpers';
import { E2E_APP_PORT, E2E_BRIDGE_PORT } from './setup';

let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM_PATH || undefined, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
});
afterAll(() => browser?.close());

/** Everything in the inspector that is cut off or sticks out, described for the failure message. */
const problems = (page: Page) =>
  page.evaluate(() => {
    const panel = document.querySelector('.inspector')!.getBoundingClientRect();
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('.inspector *')) {
      const r = el.getBoundingClientRect();
      if (!r.width) continue;
      if (r.right > panel.right + 0.5) out.push(`sticks out: ${el.className || el.tagName} "${el.textContent?.slice(0, 20)}"`);
    }
    for (const el of document.querySelectorAll<HTMLElement>('.inspector button, .inspector button span')) {
      if (el.scrollWidth > el.clientWidth + 1) out.push(`clipped: "${el.textContent}"`);
    }
    for (const el of document.querySelectorAll<HTMLInputElement>('.inspector input')) {
      if (/^-?\d+\.\d+$/.test(el.value)) out.push(`long decimals: ${el.value}`);
    }
    return out;
  });

/** Which section each field lives in, so settings stay grouped by what they change. */
const groups = (page: Page) =>
  page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll<HTMLElement>('.inspector section')].slice(0, 4).map((sec) => [
        sec.querySelector('.ui-section-head h3')?.textContent ?? '',
        [...sec.querySelectorAll<HTMLElement>('input[aria-label], textarea[aria-label]')].map((el) => el.getAttribute('aria-label')),
      ]),
    ),
  );
const TEXT_GROUPS = {
  Text: ['Text'],
  Layout: ['X', 'Y', 'Width', 'Height', 'Rotation', 'Corner radius', 'Padding'],
  Typography: ['Font size', 'Hex colour'],
  Appearance: ['Hex colour', 'Opacity'],
};

describe('settings sidebar', () => {
  for (const theme of ['night', 'day'])
    it(`has no clipped or overflowing controls (${theme})`, async () => {
      const agent: Agent = await startAgent({ port: E2E_BRIDGE_PORT });
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      await ctx.addInitScript((t) => localStorage.setItem('ics.theme', t), theme);
      const page = await ctx.newPage();
      try {
        await page.goto(`http://localhost:${E2E_APP_PORT}`);
        await waitFor(async () => !(await agent.call('board_overview')).isError, 'agent connection', 15000);
        const a = await agent.call('add_note', { text: 'A', x: 0, y: 0, width: 120, tags: ['a-rather-long-tag-name', 'two'] });
        // Odd positions so a field would show decimals if it didn't round.
        const b = await agent.call('add_note', { text: 'B', x: 613.3337, y: 27.4142, width: 120 });
        const arrow = await agent.call('connect_items', { from: a.json.id, to: b.json.id, label: 'then', dashed: true });
        await agent.call('update_item', { id: a.json.id, addSources: [{ url: 'https://example.com/a/very/long/reference/path', label: 'Ref' }] });
        for (const id of [a.json.id, arrow.json.id]) {
          await page.keyboard.press('Escape');
          await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
          const item = (await agent.call('get_item', { id })).json.item;
          await selectByFrame(page, item.frame);
          await page.locator('.inspector section').first().waitFor();
          expect(await problems(page), `${item.type} panel`).toEqual([]);
          if (process.env.ICS_SHOTS) await page.locator('.inspector').screenshot({ path: `${process.env.ICS_SHOTS}/insp-${theme}-${item.type}.png` });
          if (item.type === 'text') expect(await groups(page)).toEqual(TEXT_GROUPS);
        }
      } finally {
        await ctx.close();
        await agent.close();
      }
    });
});

/** Fit the board, then click the middle of an item's frame. */
async function selectByFrame(page: Page, [x, y, w, h]: number[]) {
  const canvas = page.locator('.canvas-host canvas').first();
  await canvas.click({ position: { x: 4, y: 300 } });
  await page.keyboard.press('Shift+1');
  await page.waitForTimeout(1200);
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
  const box = (await canvas.boundingBox())!;
  await page.mouse.click(box.x + (x + w / 2 - cam.x) * cam.zoom, box.y + (y + h / 2 - cam.y) * cam.zoom);
}
