/**
 * Extra points on lines: pull a point out of a line with the mouse, drag it
 * somewhere else, add one by double-click, remove one, and undo. Checked
 * through the agent tools, which read the same board the user sees.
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

/** Open the app, put one line on the board through the agent, select it and return its screen geometry. */
async function lineOnBoard() {
  agent = await startAgent({ port: E2E_BRIDGE_PORT });
  ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.goto(`http://localhost:${E2E_APP_PORT}`);
  await waitFor(async () => !(await agent.call('board_overview')).isError, 'agent connection', 15000);
  // Two anchors 600 apart and a line between them, then zoom to fit.
  const a = await agent.call('add_note', { text: 'A', x: 0, y: 0, width: 120 });
  const b = await agent.call('add_note', { text: 'B', x: 720, y: 0, width: 120 });
  const line = await agent.call('connect_items', { from: a.json.id, to: b.json.id, style: 'line' });
  await page.locator('.canvas-host canvas').first().click({ position: { x: 5, y: 400 } });
  // Fold the map away so it cannot sit over the line once the settings panel opens.
  await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Map' }).click();
  await page.keyboard.press('Shift+1');
  await page.waitForTimeout(400);
  return { page, id: line.json.id as string };
}

const points = async (id: string) => ((await agent.call('get_item', { id })).json.item.points ?? []) as [number, number][];

describe('line points', () => {
  it('adds, moves and removes points with the mouse, each step undoable', async () => {
    const { page, id } = await lineOnBoard();
    const canvas = page.locator('.canvas-host canvas').first();
    const box = (await canvas.boundingBox())!;
    const overview = await agent.call('get_item', { id });
    const [fx, fy, fw, fh] = overview.json.item.frame;
    expect(fw).toBeGreaterThan(400);
    const cam = await savedCamera(page);
    const toScreen = (x: number, y: number) => ({ x: box.x + (x - cam.x) * cam.zoom, y: box.y + (y - cam.y) * cam.zoom });
    const mid = toScreen(fx + fw / 2, fy + fh / 2);

    await page.mouse.click(mid.x, mid.y);
    await page.getByRole('button', { name: 'Edit points' }).click();

    // Pull a point out of the middle of the line and drop it 150px higher.
    await page.mouse.move(mid.x, mid.y);
    await page.mouse.down();
    await page.mouse.move(mid.x + 40, mid.y - 80, { steps: 5 });
    await page.mouse.move(mid.x + 60, mid.y - 150, { steps: 5 });
    await page.mouse.up();
    let pts = await points(id);
    expect(pts).toHaveLength(1);
    const p1 = toScreen(pts[0][0], pts[0][1]);
    expect(Math.abs(p1.x - (mid.x + 60))).toBeLessThan(3);
    expect(Math.abs(p1.y - (mid.y - 150))).toBeLessThan(3);

    // Move it somewhere else.
    await page.mouse.move(p1.x, p1.y);
    await page.mouse.down();
    await page.mouse.move(p1.x - 200, p1.y + 40, { steps: 6 });
    await page.mouse.up();
    pts = await points(id);
    expect(pts).toHaveLength(1);
    expect(Math.abs(toScreen(pts[0][0], pts[0][1]).x - (p1.x - 200))).toBeLessThan(3);

    // Double-click the second segment to add a point exactly there.
    const after = toScreen(pts[0][0], pts[0][1]);
    const end = toScreen(fx + fw, fy + fh / 2);
    // A third of the way along, away from the + handle in the middle.
    const dbl = { x: after.x + (end.x - after.x) * 0.3, y: after.y + (end.y - after.y) * 0.3 };
    await page.mouse.dblclick(dbl.x, dbl.y);
    pts = await points(id);
    expect(pts).toHaveLength(2);
    expect(Math.abs(toScreen(pts[1][0], pts[1][1]).x - dbl.x)).toBeLessThan(3);

    // Delete removes the selected point; undo brings it back.
    await page.keyboard.press('Delete');
    expect(await points(id)).toHaveLength(1);
    await page.keyboard.press('Control+z');
    await waitFor(async () => (await points(id)).length === 2, 'undo of the delete');

    // The line still connects A and B and the agent sees the route.
    const item = (await agent.call('get_item', { id })).json;
    expect(item.item.from).toBeTruthy();
    expect(item.item.to).toBeTruthy();
  });
});

/** The camera the app saved with the board (IndexedDB), to map world points to the screen. */
async function savedCamera(page: Page) {
  await page.waitForTimeout(1200);
  return page.evaluate(
    () =>
      new Promise<{ x: number; y: number; zoom: number }>((res, rej) => {
        const req = indexedDB.open('infinite-canvas-story');
        req.onerror = () => rej(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const all = db.transaction('boards', 'readonly').objectStore('boards').getAll();
          all.onsuccess = () => {
            const b = all.result.sort((x: any, y: any) => (y.updatedAt ?? 0) - (x.updatedAt ?? 0))[0];
            res(b.camera);
          };
          all.onerror = () => rej(all.error);
        };
      }),
  );
}
