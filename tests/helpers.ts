/** Shared helpers: start the built MCP server and talk to it like an agent does. */
import { execSync } from 'node:child_process';
import { createServer } from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

export const ROOT = new URL('..', import.meta.url).pathname;
export const SERVER = `${ROOT}mcp/dist/server.mjs`;
export const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

let built = false;
export function buildServer() {
  if (built) return;
  execSync('npm run build:mcp --silent', { cwd: ROOT, stdio: 'pipe' });
  built = true;
}

export function freePort(): Promise<number> {
  return new Promise((res, rej) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => {
      const port = (s.address() as { port: number }).port;
      s.close(() => res(port));
    });
    s.on('error', rej);
  });
}

export interface Agent {
  call(name: string, args?: Record<string, unknown>): Promise<{ isError: boolean; text: string; json: any; images: { data: string; mimeType: string }[] }>;
  stderr: () => string;
  close(): Promise<void>;
}

/** Start the MCP server over stdio, as an agent client would. */
export async function startAgent(opts: { port: number; args?: string[]; env?: Record<string, string> }): Promise<Agent> {
  buildServer();
  let err = '';
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [SERVER, ...(opts.args ?? [])],
    env: { ...(process.env as Record<string, string>), ICS_BRIDGE_PORT: String(opts.port), ...opts.env },
    stderr: 'pipe',
  });
  transport.stderr?.on('data', (d) => (err += String(d)));
  const client = new Client({ name: 'ics-tests', version: '1' });
  await client.connect(transport);
  // Wait for the bridge to listen (or fail) before tests poke it.
  const t0 = Date.now();
  while (!/waiting for the board app|in use|bridge error/.test(err) && Date.now() - t0 < 5000) await new Promise((r) => setTimeout(r, 20));
  return {
    async call(name, args = {}) {
      const r = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: any[] };
      const text = r.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n');
      let json: any = null;
      try {
        json = JSON.parse(text);
      } catch {}
      return { isError: !!r.isError, text, json, images: r.content.filter((c) => c.type === 'image') };
    },
    stderr: () => err,
    close: () => client.close(),
  };
}

export async function waitFor<T>(fn: () => T | Promise<T>, what: string, ms = 5000): Promise<T> {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}
