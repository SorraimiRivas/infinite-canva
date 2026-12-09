/**
 * Build the app the way Vercel does and serve it with `vite preview`, with a
 * bridge port of its own so tests never touch a real agent session.
 */
import { execSync } from 'node:child_process';
import { preview, type PreviewServer } from 'vite';
import { ROOT, buildServer } from '../helpers';

export const E2E_BRIDGE_PORT = 17457;
export const E2E_APP_PORT = 4173;
let server: PreviewServer | undefined;

export async function setup() {
  execSync('npx vite build --logLevel error', { cwd: ROOT, stdio: 'inherit', env: { ...process.env, VITE_ICS_BRIDGE_PORT: String(E2E_BRIDGE_PORT) } });
  buildServer();
  server = await preview({ root: ROOT, logLevel: 'error', preview: { port: E2E_APP_PORT, strictPort: true, host: '127.0.0.1', allowedHosts: true } });
}

export async function teardown() {
  await server?.close();
}
