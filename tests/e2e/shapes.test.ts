/**
 * Shapes live in one dock tool: pick a kind (only one is active), then press
 * and drag on the canvas, and the drag sets the size. Checked through the
 * agent tools, which read the same board the user sees.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { startAgent, waitFor, type Agent } from '../helpers';
import { E2E_APP_PORT, E2E_BRIDGE_PORT } from './setup';

let browser: Browser;
let ctx: BrowserContext;
let agent: Agent;

beforeAll(async () => {
  browser = await chromium.launch({
    executablePath: process.env.PW_CHROMIUM_PATH || undefined,
    args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'],
  });
});
afterAll(() => browser?.close());
afterEach(async () => {
  await ctx?.close();
  await agent?.close();
});

async function open(): Promise<Page> {
  agent = await startAgent({ port: E2E_BRIDGE_PORT });
  ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.goto(`http://localhost:${E2E_APP_PORT}`);
  await waitFor(async () => !(await agent.call('board_overview')).isError, 'agent connection', 15000);
  return page;
}

const shapes = async () => (await agent.call('list_items', { type: 'shape' })).json.items as { id: string }[];
const item = async (id: string) => (await agent.call('get_item', { id })).json.item;
const zoom = (page: Page) => page.evaluate(() => parseFloat(document.querySelector('.zoom-level')!.textContent!) / 100);

describe('shape tool', () => {
  it('keeps one shape kind active and draws it at the dragged size', async () => {
    const page = await open();
    const dock = page.getByRole('navigation', { name: 'Tools' });

    // Pick Ellipse from the shape tool's options: it becomes the one checked kind.
    // Idle tools show no arrow; the arrow appears on hover, joined to its tool, and opens the options.
    const tool = dock.getByRole('button', { name: 'Rectangle' });
    const arrowOf = tool.locator('..').getByRole('button', { name: 'Options' });
    expect(await arrowOf.evaluate((el) => getComputedStyle(el).opacity)).toBe('0');
    await tool.hover();
    await expect.poll(() => arrowOf.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
    await arrowOf.click();
    const options = page.getByRole('group', { name: 'Shape options' });
    await options.getByRole('radio', { name: 'Ellipse' }).click();
    await expect.poll(() => dock.getByRole('button', { name: 'Ellipse' }).getAttribute('aria-pressed')).toBe('true');
    // The options sit in one compact bar just above the dock, and exactly one kind is checked.
    const [bar, dockBox] = [(await options.boundingBox())!, (await dock.boundingBox())!];
    expect(bar.height).toBeLessThan(48);
    expect(dockBox.y - (bar.y + bar.height)).toBeGreaterThanOrEqual(4);
    expect(dockBox.y - (bar.y + bar.height)).toBeLessThan(16);
    expect(await options.getByRole('radio', { checked: true }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).toEqual(['Ellipse (O)']);
    // Clicking the chosen tool again closes the options, and once more opens them, without leaving the tool.
    await dock.getByRole('button', { name: 'Ellipse' }).click();
    await expect.poll(() => options.count()).toBe(0);
    await dock.getByRole('button', { name: 'Ellipse' }).click();
    await expect.poll(() => options.count()).toBe(1);
    expect(await dock.getByRole('button', { name: 'Ellipse' }).getAttribute('aria-pressed')).toBe('true');
    await page.keyboard.press('Escape');

    // Drag up-left from (700, 500) to (460, 340): a 240×160 screen-px ellipse.
    const box = (await page.locator('.canvas-host canvas').first().boundingBox())!;
    await page.mouse.move(box.x + 700, box.y + 500);
    await page.mouse.down();
    await page.mouse.move(box.x + 600, box.y + 420, { steps: 4 });
    await page.mouse.move(box.x + 460, box.y + 340, { steps: 4 });
    await page.mouse.up();

    const [made] = await shapes();
    const it = await item(made.id);
    const z = await zoom(page);
    expect(it.shape).toBe('ellipse');
    expect(Math.abs(it.frame[2] * z - 240)).toBeLessThan(3);
    expect(Math.abs(it.frame[3] * z - 160)).toBeLessThan(3);
    // Drawing hands back to Select with the new shape selected.
    await expect.poll(() => page.locator('.inspector .ui-panel-title').textContent()).toBe('Ellipse');
    expect(await dock.getByRole('button', { name: 'Select' }).getAttribute('aria-pressed')).toBe('true');

    // R switches back to rectangles; Shift keeps the sides equal.
    await page.keyboard.press('r');
    await page.mouse.move(box.x + 200, box.y + 200);
    await page.mouse.down();
    await page.keyboard.down('Shift');
    await page.mouse.move(box.x + 300, box.y + 240, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.up('Shift');
    const rect = await item((await shapes()).find((s) => s.id !== made.id)!.id);
    expect(rect.shape).toBe('rect');
    expect(Math.abs(rect.frame[2] - rect.frame[3])).toBeLessThanOrEqual(1);
    expect(Math.abs(rect.frame[2] * z - 100)).toBeLessThan(3);

    // One undo removes the whole drawn shape, not one step of the drag.
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await shapes()).length).toBe(1);
  });
});
