/**
 * The MCP server's live bridge, driven by a stand-in for the browser app that
 * runs the same board operations the real app does. Covers the handshake,
 * security (origin check) and the failure modes an agent will actually hit.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createBoard } from '../../src/model/factory';
import { readOps, writeOps } from '../../src/agent/ops';
import type { Board } from '../../src/model/types';
import { APP_NAME } from '../../src/agent/protocol';
import { freePort, startAgent, waitFor, type Agent } from '../helpers';

const ORIGIN = 'http://localhost:5173';

/** A fake board app: answers calls with the real ops on an in-memory board. */
class FakeApp {
  ws: WebSocket;
  board: Board = createBoard('Fake board');
  calls: any[] = [];
  /** When set, calls are received but never answered. */
  silent = false;
  constructor(port: number, origin = ORIGIN) {
    this.ws = new WebSocket(`ws://127.0.0.1:${port}`, { origin });
    this.ws.on('message', (raw) => {
      const msg = JSON.parse(String(raw));
      this.calls.push(msg);
      if (this.silent) return;
      const reply = (m: object) => this.ws.send(JSON.stringify({ id: msg.id, ...m }));
      try {
        if (msg.method === 'read') reply({ type: 'result', result: (readOps as any)[msg.params.op](this.board, msg.params.params) });
        else if (msg.method === 'write') {
          const r = (writeOps as any)[msg.params.op](this.board, msg.params.params);
          this.board = r.board;
          reply({ type: 'result', result: r.result });
        } else reply({ type: 'error', message: `fake app does not do ${msg.method}` });
      } catch (e) {
        reply({ type: 'error', message: (e as Error).message });
      }
    });
  }
  opened() {
    return new Promise<void>((res, rej) => {
      this.ws.once('open', () => res());
      this.ws.once('error', rej);
      this.ws.once('unexpected-response', (_req, r) => rej(new Error(`HTTP ${r.statusCode}`)));
    });
  }
  hello() {
    this.ws.send(JSON.stringify({ type: 'hello', app: APP_NAME, boardId: this.board.id, boardName: this.board.name }));
  }
  close() {
    this.ws.close();
  }
}

let agent: Agent | null = null;
const apps: FakeApp[] = [];
afterEach(async () => {
  apps.splice(0).forEach((a) => a.close());
  await agent?.close();
  agent = null;
});

async function connected(port: number) {
  const app = new FakeApp(port);
  apps.push(app);
  await app.opened();
  app.hello();
  await waitFor(async () => !(await agent!.call('board_overview')).isError, 'app to register');
  return app;
}

describe('live bridge', () => {
  it('tells the agent what to do when no board is open', async () => {
    agent = await startAgent({ port: await freePort() });
    const r = await agent.call('board_overview');
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/open the Infinite Canvas Story app/);
  });

  it('refuses web pages from other origins', async () => {
    const port = await freePort();
    agent = await startAgent({ port });
    for (const origin of ['https://evil.example', 'http://localhost:9999', 'null']) {
      const app = new FakeApp(port, origin);
      apps.push(app);
      await expect(app.opened(), origin).rejects.toThrow();
    }
  });

  it('accepts a hosted copy only when its origin is allowed', async () => {
    const port = await freePort();
    const hosted = 'https://infinite-canva-hazel.vercel.app';
    agent = await startAgent({ port, env: { ICS_ALLOWED_ORIGINS: hosted } });
    const app = new FakeApp(port, hosted);
    apps.push(app);
    await app.opened();
    // The default local origin is no longer allowed once the list is set.
    const local = new FakeApp(port, ORIGIN);
    apps.push(local);
    await expect(local.opened()).rejects.toThrow();
  });

  it('round-trips writes and reads through the open app', async () => {
    const port = await freePort();
    agent = await startAgent({ port });
    const app = await connected(port);
    const a = await agent.call('add_note', { text: 'Opening shot', tags: ['intro'] });
    const b = await agent.call('add_note', { text: 'Close-up', near: a.json.id });
    const arrow = await agent.call('connect_items', { from: a.json.id, to: b.json.id, label: 'cut to' });
    expect(arrow.isError).toBe(false);
    const upd = await agent.call('update_item', { id: a.json.id, title: 'Scene 1', addSources: [{ url: 'https://ref.test' }] });
    expect(upd.json.changed).toEqual(expect.arrayContaining(['title', 'sources']));
    // The app's board is what changed: the server keeps no copy.
    expect(app.board.items[a.json.id].title).toBe('Scene 1');
    const found = await agent.call('search_board', { query: 'opening' });
    expect(found.json.results[0].item.id).toBe(a.json.id);
    const ov = await agent.call('board_overview');
    expect(ov.json.flow).toEqual([expect.stringContaining('(cut to)')]);
  });

  it('passes app-side errors back to the agent as tool errors', async () => {
    const port = await freePort();
    agent = await startAgent({ port });
    await connected(port);
    const r = await agent.call('update_item', { id: 'missing', title: 'x' });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/No item with id missing/);
  });

  // Regression: the overview kept reporting the board's old name after a rename.
  it('reports the current board name after the app renames or switches boards', async () => {
    const port = await freePort();
    agent = await startAgent({ port });
    const app = await connected(port);
    await agent.call('rename_board', { name: 'Act One' });
    app.ws.send(JSON.stringify({ type: 'board', boardId: app.board.id, boardName: app.board.name }));
    await waitFor(async () => (await agent!.call('board_overview')).json.source.includes('"Act One"'), 'new name in overview');
  });

  it('fails a pending call quickly when the app goes away mid-call', async () => {
    const port = await freePort();
    agent = await startAgent({ port });
    const app = await connected(port);
    app.silent = true;
    const pending = agent.call('add_note', { text: 'lost' });
    await waitFor(() => app.calls.some((c) => c.type === 'call' && c.method === 'write'), 'call to reach the app');
    const t0 = Date.now();
    app.close();
    const r = await pending;
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/disconnected/);
    expect(Date.now() - t0).toBeLessThan(2000);
    // And the agent is told no board is open, not left hanging.
    expect((await agent.call('board_overview')).text).toMatch(/No board is open/);
  });

  it('follows the newest tab when the app is opened twice', async () => {
    const port = await freePort();
    agent = await startAgent({ port });
    const first = await connected(port);
    const second = new FakeApp(port);
    apps.push(second);
    await second.opened();
    second.board = { ...second.board, name: 'Second tab' };
    second.hello();
    await waitFor(() => first.ws.readyState === WebSocket.CLOSED, 'first tab to be dropped');
    await agent.call('add_note', { text: 'goes to the second tab' });
    expect(Object.keys(second.board.items)).toHaveLength(1);
    expect(Object.keys(first.board.items)).toHaveLength(0);
  });

  it('ignores sockets that never say hello', async () => {
    const port = await freePort();
    agent = await startAgent({ port });
    const app = new FakeApp(port);
    apps.push(app);
    await app.opened();
    app.ws.send('not json');
    app.ws.send(JSON.stringify({ type: 'hello', app: 'something-else', boardId: 'x', boardName: 'x' }));
    await new Promise((r) => setTimeout(r, 150));
    expect((await agent.call('board_overview')).isError).toBe(true);
  });

  it('explains itself when a second agent session finds the port taken', async () => {
    const port = await freePort();
    agent = await startAgent({ port });
    const other = await startAgent({ port });
    try {
      const r = await other.call('board_overview');
      expect(r.isError).toBe(true);
      expect(r.text).toMatch(new RegExp(`port ${port}`));
    } finally {
      await other.close();
    }
  });

  // Regression: closing the agent left the server running and holding the port.
  it('frees the bridge port as soon as the agent session ends', async () => {
    const port = await freePort();
    const first = await startAgent({ port });
    const t0 = Date.now();
    await first.close();
    expect(Date.now() - t0).toBeLessThan(1000);
    agent = await startAgent({ port });
    expect(agent.stderr()).toMatch(/waiting for the board app/);
    expect(agent.stderr()).not.toMatch(/in use/);
  });
});
