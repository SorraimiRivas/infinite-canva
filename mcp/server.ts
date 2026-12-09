#!/usr/bin/env node
/**
 * Infinite Canvas Story MCP server (stdio).
 *
 * Live mode: while the board app is open in a browser, it connects to this
 * server over a localhost WebSocket and agent tool calls act on that board
 * (each write is one undo step there).
 *
 * File mode: with --board <file.board.json> (or ICS_BOARD), tools read and
 * write that exported board file when the app is not connected.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { WebSocketServer, type WebSocket } from 'ws';
import { z } from 'zod';
import type { AssetMeta, Board, BoardFile } from '../src/model/types';
import { BOARD_SCHEMA, BOARD_VERSION } from '../src/model/types';
import { createBoard } from '../src/model/factory';
import { OpError, readOps, writeOps, type ReadOp, type WriteOp } from '../src/agent/ops';
import { APP_NAME, BRIDGE_PORT, type AppToServer, type HostMethod, type ImagePayload } from '../src/agent/protocol';
import { imageSize } from './imageSize';

const VERSION = '0.1.0';
const log = (...a: unknown[]) => console.error('[ics-mcp]', ...a);

// ------------------------------------------------------------------ config

function arg(name: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const PORT = Number(arg('port') ?? process.env.ICS_BRIDGE_PORT ?? BRIDGE_PORT);
const BOARD_PATH = arg('board') ?? process.env.ICS_BOARD;
const ALLOWED_ORIGINS = new Set(
  (process.env.ICS_ALLOWED_ORIGINS ?? 'http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
);

// ------------------------------------------------------------------ backends

interface Backend {
  kind: 'live' | 'file';
  describe(): string;
  read(op: ReadOp, params: unknown): Promise<unknown>;
  write(op: WriteOp, params: unknown): Promise<unknown>;
  putAsset(p: { name: string; mime: string; base64: string }): Promise<AssetMeta>;
  getAsset(id: string, maxSide: number): Promise<ImagePayload>;
  snapshot(p: { areaId?: string; itemIds?: string[]; maxSide?: number; showAreas?: boolean }): Promise<ImagePayload & { region: number[] }>;
}

/** The board app in a browser, reached over a localhost WebSocket. */
class LiveBridge {
  private app: WebSocket | null = null;
  private board = { id: '', name: '' };
  private seq = 0;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();
  listening = false;

  start() {
    const wss = new WebSocketServer({
      host: '127.0.0.1',
      port: PORT,
      // Only the board app may connect: other web pages can't drive your board.
      verifyClient: ({ origin }: { origin?: string }) => !!origin && ALLOWED_ORIGINS.has(origin),
    });
    wss.on('listening', () => {
      this.listening = true;
      log(`waiting for the board app on ws://127.0.0.1:${PORT}`);
    });
    wss.on('error', (e: NodeJS.ErrnoException) => {
      log(e.code === 'EADDRINUSE' ? `port ${PORT} is in use (another agent session holds the bridge); live mode is off` : `bridge error: ${e.message}`);
    });
    wss.on('connection', (ws) => {
      ws.on('message', (data) => this.onMessage(ws, String(data)));
      ws.on('close', () => {
        if (this.app !== ws) return;
        this.app = null;
        for (const [, p] of this.pending) {
          clearTimeout(p.timer);
          p.reject(new OpError('The board app disconnected.'));
        }
        this.pending.clear();
      });
    });
  }

  private onMessage(ws: WebSocket, raw: string) {
    let msg: AppToServer;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (msg.type === 'hello' && msg.app === APP_NAME) {
      if (this.app && this.app !== ws) this.app.close();
      this.app = ws;
      this.board = { id: msg.boardId, name: msg.boardName };
      log(`board app connected: "${msg.boardName}"`);
      return;
    }
    if (ws !== this.app) return;
    if (msg.type === 'board') {
      this.board = { id: msg.boardId, name: msg.boardName };
      return;
    }
    if (msg.type !== 'result' && msg.type !== 'error') return;
    const p = this.pending.get(msg.id);
    if (!p) return;
    this.pending.delete(msg.id);
    clearTimeout(p.timer);
    if (msg.type === 'result') p.resolve(msg.result);
    else p.reject(new OpError(msg.message));
  }

  get connected() {
    return !!this.app;
  }

  call<T>(m: HostMethod, timeoutMs = 30000): Promise<T> {
    const ws = this.app;
    if (!ws) return Promise.reject(new OpError('The board app is not connected.'));
    const id = ++this.seq;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new OpError('The board app did not answer in time.'));
      }, timeoutMs);
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      ws.send(JSON.stringify({ type: 'call', id, ...m }));
    });
  }

  backend(): Backend {
    return {
      kind: 'live',
      describe: () => `live board "${this.board.name}" open in the app`,
      read: (op, params) => this.call({ method: 'read', params: { op, params } }),
      write: (op, params) => this.call({ method: 'write', params: { op, params } }),
      putAsset: (p) => this.call({ method: 'putAsset', params: p }, 60000),
      getAsset: (id, maxSide) => this.call({ method: 'getAsset', params: { id, maxSide } }),
      snapshot: (p) => this.call({ method: 'snapshot', params: p }),
    };
  }
}

/** An exported .board.json on disk. */
class FileBackend implements Backend {
  kind = 'file' as const;
  constructor(private path: string) {}

  describe() {
    return `board file ${this.path}`;
  }

  private load(): BoardFile {
    if (!existsSync(this.path)) {
      return { schema: BOARD_SCHEMA, version: BOARD_VERSION, exportedAt: Date.now(), board: createBoard('Agent board'), assetData: {} };
    }
    const f = JSON.parse(readFileSync(this.path, 'utf8')) as BoardFile;
    if (f.schema !== BOARD_SCHEMA || !f.board) throw new OpError(`${this.path} is not a board file.`);
    f.board = { ...f.board, territories: f.board.territories ?? {}, assets: f.board.assets ?? {} };
    f.assetData ??= {};
    return f;
  }

  private save(f: BoardFile) {
    const tmp = `${this.path}.tmp`;
    writeFileSync(tmp, JSON.stringify({ ...f, exportedAt: Date.now() }));
    renameSync(tmp, this.path);
  }

  async read(op: ReadOp, params: unknown) {
    return (readOps[op] as (b: Board, p: unknown) => unknown)(this.load().board, params);
  }

  async write(op: WriteOp, params: unknown) {
    const f = this.load();
    const { board, result } = (writeOps[op] as (b: Board, p: unknown) => { board: Board; result: unknown })(f.board, params);
    this.save({ ...f, board });
    return result;
  }

  async putAsset(p: { name: string; mime: string; base64: string }): Promise<AssetMeta> {
    const bytes = Buffer.from(p.base64, 'base64');
    const id = createHash('sha256').update(bytes).digest('hex');
    const f = this.load();
    f.assetData[id] ??= `data:${p.mime};base64,${p.base64}`;
    this.save(f);
    return { id, mime: p.mime, size: bytes.length, name: p.name, ...imageSize(bytes) };
  }

  async getAsset(id: string): Promise<ImagePayload> {
    const f = this.load();
    const url = f.assetData[id];
    if (!url) throw new OpError(`Asset ${id} has no data in the board file.`);
    const mime = url.slice(5, url.indexOf(';'));
    if (!/^image\/(png|jpeg|gif|webp)$/.test(mime)) throw new OpError(`Can't show ${mime} from a board file; open the board in the app to see it.`);
    const base64 = url.slice(url.indexOf(',') + 1);
    const size = imageSize(Buffer.from(base64, 'base64'));
    return { mime, base64, width: size.width ?? 0, height: size.height ?? 0 };
  }

  async snapshot(): Promise<never> {
    throw new OpError('Pictures of the board need the board app open in a browser (it connects to this server by itself). In file mode use view_image for single images.');
  }
}

const bridge = new LiveBridge();
const file = BOARD_PATH ? new FileBackend(resolve(BOARD_PATH)) : null;

function backend(): Backend {
  if (bridge.connected) return bridge.backend();
  if (file) return file;
  throw new OpError(
    bridge.listening
      ? 'No board is open. Ask the user to open the Infinite Canvas Story app in their browser; it connects to this server within a few seconds. (Or start the server with --board <file.board.json> to work on a file.)'
      : `The live bridge could not start on port ${PORT}, and no --board file was given.`,
  );
}

// ------------------------------------------------------------------ helpers

type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };

const ok = (value: unknown, extra: Content[] = []) => ({
  content: [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value) }, ...extra],
});
const fail = (e: unknown) => ({
  isError: true,
  content: [{ type: 'text' as const, text: e instanceof Error ? e.message : String(e) }],
});

function tool<A>(fn: (args: A) => Promise<ReturnType<typeof ok>>) {
  return async (args: A) => {
    try {
      return await fn(args);
    } catch (e) {
      if (!(e instanceof OpError)) log(e);
      return fail(e);
    }
  };
}

const MAX_BYTES = 25 * 1024 * 1024;

async function fetchMedia(url: string): Promise<{ mime: string; base64: string; name: string }> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new OpError(`Not a URL: ${url}`);
  }
  if (!/^https?:$/.test(u.protocol)) throw new OpError('Only http(s) URLs can be fetched.');
  const res = await fetch(u, { signal: AbortSignal.timeout(20000), headers: { 'user-agent': `${APP_NAME}-mcp/${VERSION}` } });
  if (!res.ok) throw new OpError(`Fetching ${url} failed: HTTP ${res.status}.`);
  const mime = (res.headers.get('content-type') ?? '').split(';')[0].trim();
  if (!/^(image|video)\//.test(mime) || mime === 'image/svg+xml') throw new OpError(`${url} is ${mime || 'unknown type'}, not an image or video.`);
  const len = Number(res.headers.get('content-length') ?? 0);
  if (len > MAX_BYTES) throw new OpError(`${url} is larger than 25 MB.`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_BYTES) throw new OpError(`${url} is larger than 25 MB.`);
  const name = decodeURIComponent(u.pathname.split('/').pop() || u.hostname) || 'image';
  return { mime, base64: buf.toString('base64'), name };
}

// ------------------------------------------------------------------ server

const server = new McpServer(
  { name: APP_NAME, version: VERSION },
  {
    instructions: [
      'Infinite Canvas Story is an infinite-canvas mood board for planning story flows and animations.',
      'Items: images, GIFs, videos, text notes, link cards, shapes, strokes, pen paths, and arrows that connect items to show the flow.',
      'Every item has a title, description, tags and sources (reference links). Nearby or connected items form colored areas (territories) on the map; areas have a name and description.',
      'Start with board_overview. Use search_board and list_items to find things, get_item for details and connections, view_board / view_image to look.',
      'Writes appear on the user\'s board immediately and each one can be undone by the user. Prefer adding and annotating over deleting.',
    ].join(' '),
  },
);

const placement = {
  near: z.string().optional().describe('Put it next to this item id.'),
  areaId: z.string().optional().describe('Put it next to this area (and into it, if the area is manual).'),
  x: z.number().optional().describe('Exact world x of the top-left corner (with y).'),
  y: z.number().optional().describe('Exact world y of the top-left corner (with x).'),
};
const meta = {
  title: z.string().optional().describe('Short name, e.g. "Hero leaves the village".'),
  description: z.string().optional().describe('What this means in the story or flow.'),
  tags: z.array(z.string()).optional(),
  sources: z.array(z.string()).optional().describe('Reference URLs to attach.'),
};
const RO = { readOnlyHint: true, openWorldHint: false } as const;

server.registerTool(
  'board_overview',
  {
    title: 'Board overview',
    description: 'Name, item counts by type, the areas (territories) with their descriptions, the story flow as "A → B (label)" lines, and library stats. Call this first.',
    inputSchema: {},
    annotations: RO,
  },
  tool(async () => {
    const b = backend();
    return ok({ source: b.describe(), ...((await b.read('overview', {})) as object) });
  }),
);

server.registerTool(
  'list_items',
  {
    title: 'List items',
    description: 'List board items (compact), optionally filtered by type, area or tag. Paginate with offset.',
    inputSchema: {
      type: z.enum(['image', 'gif', 'video', 'text', 'link', 'shape', 'arrow', 'stroke', 'path']).optional(),
      areaId: z.string().optional(),
      tag: z.string().optional(),
      limit: z.number().int().min(1).max(200).optional(),
      offset: z.number().int().min(0).optional(),
    },
    annotations: RO,
  },
  tool(async (a) => ok(await backend().read('listItems', a))),
);

server.registerTool(
  'search_board',
  {
    title: 'Search the board',
    description:
      'Keyword search over item titles, text, descriptions, tags, link titles/URLs, sources, area names, and unplaced library assets. Try several phrasings or synonyms; results are ranked by matches.',
    inputSchema: { query: z.string().min(1), limit: z.number().int().min(1).max(100).optional() },
    annotations: RO,
  },
  tool(async (a) => ok(await backend().read('search', a))),
);

server.registerTool(
  'get_item',
  {
    title: 'Get item',
    description: 'Everything about one item, plus the arrows going out of and into it (the story flow around it).',
    inputSchema: { id: z.string() },
    annotations: RO,
  },
  tool(async (a) => ok(await backend().read('getItem', a))),
);

server.registerTool(
  'list_assets',
  {
    title: 'List library assets',
    description: 'Files in the board library (uploaded or agent-gathered), whether each is placed on the canvas, and its notes.',
    inputSchema: { unplacedOnly: z.boolean().optional(), limit: z.number().int().min(1).max(500).optional() },
    annotations: RO,
  },
  tool(async (a) => ok(await backend().read('listAssets', a))),
);

server.registerTool(
  'view_image',
  {
    title: 'View an image',
    description: 'See an image, GIF (first frame) or video (one frame) by item id or asset id.',
    inputSchema: {
      itemId: z.string().optional(),
      assetId: z.string().optional(),
      maxSide: z.number().int().min(128).max(2048).optional().describe('Longest side in pixels (default 1024).'),
    },
    annotations: RO,
  },
  tool(async (a) => {
    const b = backend();
    let assetId = a.assetId;
    if (!assetId && a.itemId) {
      const r = (await b.read('getItem', { id: a.itemId })) as { item: { asset?: { id: string } } };
      assetId = r.item.asset?.id;
      if (!assetId) throw new OpError(`Item ${a.itemId} is not an image, GIF or video. Use view_board to see it.`);
    }
    if (!assetId) throw new OpError('Give itemId or assetId.');
    const img = await b.getAsset(assetId, a.maxSide ?? 1024);
    return ok({ assetId, width: img.width, height: img.height }, [{ type: 'image', data: img.base64, mimeType: img.mime }]);
  }),
);

server.registerTool(
  'view_board',
  {
    title: 'View the board',
    description: 'A picture of the whole board, one area, or a set of items, as the user sees it (areas drawn in their colors). Needs the board app open.',
    inputSchema: {
      areaId: z.string().optional(),
      itemIds: z.array(z.string()).optional(),
      maxSide: z.number().int().min(256).max(2048).optional().describe('Longest side in pixels (default 1280).'),
      showAreas: z.boolean().optional().describe('Draw area regions (default true).'),
    },
    annotations: RO,
  },
  tool(async (a) => {
    const img = await backend().snapshot(a);
    return ok({ region: img.region, width: img.width, height: img.height, note: 'region is [x, y, w, h] in world units' }, [
      { type: 'image', data: img.base64, mimeType: img.mime },
    ]);
  }),
);

server.registerTool(
  'add_note',
  {
    title: 'Add a text note',
    description: 'Add a text note (sticky-note card) to the board. Placed next to `near` or an area, or to the right of everything.',
    inputSchema: { text: z.string().min(1), width: z.number().optional().describe('Card width, default 280.'), ...meta, ...placement },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  tool(async (a) => ok(await backend().write('addText', a))),
);

server.registerTool(
  'add_link',
  {
    title: 'Add a link card',
    description: 'Add a link card for a web page or video (reference, inspiration, source).',
    inputSchema: { url: z.string(), linkTitle: z.string().optional().describe('Title shown on the card.'), ...meta, ...placement },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  tool(async (a) => ok(await backend().write('addLink', a))),
);

server.registerTool(
  'add_images',
  {
    title: 'Add images or videos',
    description:
      'Download images/GIFs/videos from URLs (or take base64 data) into the board library, with notes. place=false keeps them in the library only, for the user to sort; otherwise they are laid out in a grid next to `near`, an area, or to the right of everything.',
    inputSchema: {
      images: z
        .array(
          z.object({
            url: z.string().optional().describe('http(s) URL of the image or video file.'),
            data: z.string().optional().describe('Base64 bytes, instead of url.'),
            mime: z.string().optional().describe('Mime type when giving data, e.g. image/png.'),
            name: z.string().optional(),
            title: z.string().optional(),
            description: z.string().optional().describe('Why it was gathered / what it shows.'),
            tags: z.array(z.string()).optional(),
            sourceUrl: z.string().optional().describe('Page where it was found.'),
          }),
        )
        .min(1)
        .max(24),
      place: z.boolean().optional().describe('Place on the canvas (default true).'),
      maxSide: z.number().optional().describe('Longest side when placed, default 360.'),
      ...placement,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  },
  tool(async (a) => {
    const b = backend();
    const assets: (AssetMeta & { title?: string; place?: boolean })[] = [];
    const errors: string[] = [];
    for (const img of a.images) {
      try {
        let media: { mime: string; base64: string; name: string };
        if (img.url) media = await fetchMedia(img.url);
        else if (img.data && img.mime) media = { mime: img.mime, base64: img.data, name: img.name ?? 'image' };
        else throw new OpError('Each image needs url, or data with mime.');
        const stored = await b.putAsset({ name: img.name ?? media.name, mime: media.mime, base64: media.base64 });
        assets.push({
          ...stored,
          addedBy: 'agent',
          sourceUrl: img.sourceUrl ?? img.url,
          description: img.description,
          tags: img.tags,
          title: img.title,
          place: a.place !== false,
        });
      } catch (e) {
        errors.push(`${img.url ?? img.name ?? 'image'}: ${e instanceof Error ? e.message : e}`);
      }
    }
    if (!assets.length) throw new OpError(`Nothing was added. ${errors.join(' ')}`);
    const { images: _i, place: _p, ...rest } = a;
    const result = await b.write('addAssets', { ...rest, assets });
    return ok({ ...(result as object), errors: errors.length ? errors : undefined });
  }),
);

server.registerTool(
  'place_assets',
  {
    title: 'Place library assets',
    description: 'Put assets that are already in the library onto the canvas.',
    inputSchema: { assetIds: z.array(z.string()).min(1).max(50), maxSide: z.number().optional(), ...placement },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  tool(async (a) => ok(await backend().write('placeAssets', a))),
);

server.registerTool(
  'connect_items',
  {
    title: 'Connect two items',
    description: 'Draw an arrow from one item to another to show the story flow (what leads to what). The arrow stays attached when items move.',
    inputSchema: {
      from: z.string(),
      to: z.string(),
      label: z.string().optional().describe('Short label on the arrow, e.g. "then", "cut to", "3s".'),
      style: z.enum(['arrow', 'line']).optional(),
      dashed: z.boolean().optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  tool(async (a) => ok(await backend().write('connect', a))),
);

server.registerTool(
  'update_item',
  {
    title: 'Update an item',
    description: 'Change an item\'s title, description, tags, text (notes), link title, arrow label, position or size; add sources. Locked items are refused.',
    inputSchema: {
      id: z.string(),
      title: z.string().optional(),
      description: z.string().optional(),
      tags: z.array(z.string()).optional().describe('Replaces the tag list.'),
      addSources: z.array(z.object({ url: z.string(), label: z.string().optional(), note: z.string().optional() })).optional(),
      text: z.string().optional(),
      linkTitle: z.string().optional(),
      label: z.string().optional(),
      x: z.number().optional(),
      y: z.number().optional(),
      w: z.number().optional(),
      h: z.number().optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
  tool(async ({ id, ...patch }) => ok(await backend().write('updateItem', { id, patch }))),
);

server.registerTool(
  'delete_items',
  {
    title: 'Delete items',
    description: 'Remove items from the board. Only do this when the user asked; they can undo it in the app. Locked items are skipped.',
    inputSchema: { ids: z.array(z.string()).min(1) },
    annotations: { readOnlyHint: false, destructiveHint: true },
  },
  tool(async (a) => ok(await backend().write('deleteItems', a))),
);

server.registerTool(
  'set_area',
  {
    title: 'Create or edit an area',
    description:
      'Areas are colored map regions grouping related items. Give itemIds without id to create a manual area from them; give id to rename, describe, recolor, pin (stop following layout) or add items to an existing area.',
    inputSchema: {
      id: z.string().optional(),
      itemIds: z.array(z.string()).optional(),
      name: z.string().optional(),
      description: z.string().optional().describe('What happens in this part of the story.'),
      color: z.string().optional().describe('Hex like #4fb3b0.'),
      pin: z.boolean().optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  tool(async (a) => ok(await backend().write('setArea', a))),
);

server.registerTool(
  'rename_board',
  {
    title: 'Rename the board',
    description: 'Set the board name.',
    inputSchema: { name: z.string().min(1) },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
  tool(async (a) => ok(await backend().write('renameBoard', a))),
);

// ------------------------------------------------------------------ start

bridge.start();
await server.connect(new StdioServerTransport());
log(`ready${file ? `; file mode fallback: ${file.describe()}` : ''}`);

// When the agent goes away (closes our stdin), exit so the bridge port is free
// for the next session instead of being held by an orphaned server.
const shutdown = () => process.exit(0);
process.stdin.on('end', shutdown);
process.stdin.on('close', shutdown);
