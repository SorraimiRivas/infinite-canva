/** File mode (--board): the agent edits an exported board file with no browser. */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { PNG_1PX, freePort, startAgent, type Agent } from '../helpers';

let agent: Agent | null = null;
afterEach(async () => {
  await agent?.close();
  agent = null;
});

const tmpBoard = () => join(mkdtempSync(join(tmpdir(), 'ics-')), 'story.board.json');

describe('board file mode', () => {
  it('creates the file, keeps edits across restarts, and inlines images', async () => {
    const path = tmpBoard();
    agent = await startAgent({ port: await freePort(), args: ['--board', path] });
    const note = await agent.call('add_note', { text: 'Persist me' });
    expect(note.isError).toBe(false);
    const img = await agent.call('add_images', { images: [{ data: PNG_1PX, mime: 'image/png', name: 'dot.png' }] });
    expect(img.isError).toBe(false);
    await agent.close();

    // The file is a valid board file the app can import.
    const file = JSON.parse(readFileSync(path, 'utf8'));
    expect(file.schema).toBeTruthy();
    expect(file.board.order).toHaveLength(2);
    const assetId = img.json.assets[0].assetId;
    expect(file.assetData[assetId]).toMatch(/^data:image\/png;base64,/);
    expect(file.board.assets[assetId]).toMatchObject({ width: 1, height: 1 });

    agent = await startAgent({ port: await freePort(), args: ['--board', path] });
    const list = await agent.call('list_items', {});
    expect(list.json.total).toBe(2);
    const view = await agent.call('view_image', { assetId });
    expect(view.images).toHaveLength(1);
    // Pictures of the whole board need the app; the agent is told so.
    expect((await agent.call('view_board')).text).toMatch(/need the board app open/);
  });

  it('refuses a file that is not a board', async () => {
    const path = tmpBoard();
    writeFileSync(path, JSON.stringify({ hello: 'world' }));
    agent = await startAgent({ port: await freePort(), args: ['--board', path] });
    const r = await agent.call('board_overview');
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/not a board file/);
    // And leaves it untouched.
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({ hello: 'world' });
  });

  it('reports which images failed and still adds the rest', async () => {
    agent = await startAgent({ port: await freePort(), args: ['--board', tmpBoard()] });
    const r = await agent.call('add_images', {
      images: [{ data: PNG_1PX, mime: 'image/png' }, { url: 'ftp://nope.test/a.png' }, { name: 'no data' }],
    });
    expect(r.isError).toBe(false);
    expect(r.json.assets).toHaveLength(1);
    expect(r.json.errors).toHaveLength(2);
  });
});
