/**
 * The real thing: the built app in Chromium, the built MCP server over stdio,
 * talking through the localhost bridge. This is the path users rely on, and
 * the one a UI refactor is most likely to break silently.
 *
 * Needs Chromium for Playwright (`npx playwright install chromium` once).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { startAgent, waitFor, type Agent } from '../helpers';
import { E2E_APP_PORT, E2E_BRIDGE_PORT } from './setup';

const LOCAL = `http://localhost:${E2E_APP_PORT}`;
// A non-localhost name for the same server, standing in for a hosted copy (Vercel).
const HOSTED = `http://board.test:${E2E_APP_PORT}`;

let browser: Browser;
let ctx: BrowserContext;
let agent: Agent | null = null;

beforeAll(async () => {
  browser = await chromium.launch({
    executablePath: process.env.PW_CHROMIUM_PATH || undefined,
    args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--host-resolver-rules=MAP board.test 127.0.0.1'],
    proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: '127.0.0.1,localhost,board.test' } : undefined,
  });
});
afterAll(() => browser?.close());
afterEach(async () => {
  await ctx?.close();
  await agent?.close();
  agent = null;
});

async function open(url: string, env: Record<string, string> = {}) {
  agent = await startAgent({ port: E2E_BRIDGE_PORT, env });
  ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.goto(url);
  await page.locator('.canvas-host canvas').first().waitFor();
  return page;
}

const connectedTo = (a: Agent) => waitFor(async () => !(await a.call('board_overview')).isError, 'the app to connect to the agent', 15000);

/** A solid-colour PNG made by the browser, so tests need no network. */
const redPng = (page: Page) =>
  page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 400;
    c.height = 200;
    const g = c.getContext('2d')!;
    g.fillStyle = '#e01010';
    g.fillRect(0, 0, 400, 200);
    return c.toDataURL('image/png').split(',')[1];
  });

/** Colour of one pixel of a base64 JPEG, decoded by the browser. */
const pixel = (page: Page, b64: string, x: number, y: number) =>
  page.evaluate(
    async ([b64, x, y]) => {
      const img = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${b64}`)).blob());
      const c = new OffscreenCanvas(img.width, img.height);
      const g = c.getContext('2d')!;
      g.drawImage(img, 0, 0);
      return [...g.getImageData(x as number, y as number, 1, 1).data.slice(0, 3)];
    },
    [b64, x, y] as const,
  );

describe('agent on the live board', () => {
  it('connects on localhost by itself, edits the board, and each edit is one undo step', async () => {
    const page = await open(LOCAL);
    await connectedTo(agent!);
    await page.getByText('Agent connected').waitFor();
    const a = await agent!.call('add_note', { text: 'Opening shot' });
    const b = await agent!.call('add_note', { text: 'Close-up', near: a.json.id });
    await agent!.call('connect_items', { from: a.json.id, to: b.json.id, label: 'cut to' });
    expect((await agent!.call('list_items')).json.total).toBe(3);

    await page.mouse.click(640, 300);
    await page.keyboard.press('Control+z');
    // Only the arrow is undone.
    await waitFor(async () => (await agent!.call('list_items')).json.total === 2, 'undo of the last agent edit');
    expect((await agent!.call('board_overview')).json.flow).toEqual([]);
  });

  it('keeps agent edits after the page reloads, and reconnects by itself', async () => {
    const page = await open(LOCAL);
    await connectedTo(agent!);
    const note = await agent!.call('add_note', { text: 'Survives reload', tags: ['persist'] });
    // Give autosave a moment, then reload like a user would.
    await page.waitForTimeout(800);
    await page.reload();
    await page.locator('.canvas-host canvas').first().waitFor();
    await connectedTo(agent!);
    const got = await agent!.call('get_item', { id: note.json.id });
    expect(got.isError).toBe(false);
    expect(got.json.item.tags).toEqual(['persist']);
  });

  // Regression: a picture taken right after adding an image showed a grey placeholder.
  it('shows freshly added images in board pictures', async () => {
    const page = await open(LOCAL);
    await connectedTo(agent!);
    const added = await agent!.call('add_images', { images: [{ data: await redPng(page), mime: 'image/png', name: 'red.png' }] });
    const itemId = added.json.assets[0].itemId;
    const shot = await agent!.call('view_board', { itemIds: [itemId] });
    expect(shot.isError).toBe(false);
    const { width, height } = shot.json;
    const [r, g, b] = await pixel(page, shot.images[0].data, Math.round(width / 2), Math.round(height / 2));
    expect(r, `centre pixel is rgb(${r},${g},${b})`).toBeGreaterThan(180);
    expect(g).toBeLessThan(80);
    expect(b).toBeLessThan(80);
    // And the image itself is readable.
    const view = await agent!.call('view_image', { itemId });
    expect(view.images).toHaveLength(1);
  });

  // Regression: zoomed out to the map, pictures came back with faded items and huge area borders.
  it('takes the same picture whatever zoom the user is at', async () => {
    const page = await open(LOCAL);
    await connectedTo(agent!);
    const a = await agent!.call('add_note', { text: 'Opening shot' });
    const b = await agent!.call('add_note', { text: 'Close-up', near: a.json.id });
    await agent!.call('connect_items', { from: a.json.id, to: b.json.id });
    await agent!.call('set_area', { itemIds: [a.json.id, b.json.id], name: 'Opening' });
    const near = await agent!.call('view_board');
    await page.mouse.move(700, 400);
    for (let i = 0; i < 6; i++) {
      await page.keyboard.down('Control');
      await page.mouse.wheel(0, 120);
      await page.keyboard.up('Control');
      await page.waitForTimeout(150);
    }
    await page.waitForTimeout(500);
    const far = await agent!.call('view_board');
    const diff = await page.evaluate(
      async ([x, y]) => {
        const load = async (b64: string) => {
          const img = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${b64}`)).blob());
          const c = new OffscreenCanvas(img.width, img.height);
          c.getContext('2d')!.drawImage(img, 0, 0);
          return c.getContext('2d')!.getImageData(0, 0, img.width, img.height).data;
        };
        const [p, q] = await Promise.all([load(x), load(y)]);
        if (p.length !== q.length) return 255;
        let sum = 0;
        for (let i = 0; i < p.length; i++) sum += Math.abs(p[i] - q[i]);
        return sum / p.length;
      },
      [near.images[0].data, far.images[0].data] as const,
    );
    expect(diff, 'mean pixel difference between the two pictures').toBeLessThan(4);
  });

  // Regression: the overview kept the board's old name after a rename.
  it('reports the board name the app shows after a rename', async () => {
    const page = await open(LOCAL);
    await connectedTo(agent!);
    await agent!.call('rename_board', { name: 'Act One' });
    await expect.poll(async () => (await agent!.call('board_overview')).json.source).toContain('"Act One"');
    // The app shows it too (agent edits go through the same store as the user's).
    await page.waitForFunction(() => document.body.innerText.includes('Act One') || [...document.querySelectorAll('input')].some((i) => i.value === 'Act One'));
  });

  it('on a hosted copy, waits for "Connect agent" and needs the site allowed', async () => {
    const page = await open(HOSTED, { ICS_ALLOWED_ORIGINS: HOSTED });
    // Hosted copies don't reach for the user's computer until asked.
    await page.waitForTimeout(2500);
    expect((await agent!.call('board_overview')).isError).toBe(true);
    await page.getByRole('button', { name: /Connect agent/ }).click();
    await connectedTo(agent!);
    expect((await agent!.call('add_note', { text: 'from a hosted copy' })).isError).toBe(false);
    // The choice is remembered on reload.
    await page.reload();
    await page.locator('.canvas-host canvas').first().waitFor();
    await connectedTo(agent!);
  });

  it('a hosted copy that is not allowed never gets in', async () => {
    const page = await open(HOSTED);
    await page.evaluate(() => localStorage.setItem('ics.agentBridge', 'on'));
    await page.reload();
    await page.waitForTimeout(3000);
    expect((await agent!.call('board_overview')).isError).toBe(true);
  });
});
