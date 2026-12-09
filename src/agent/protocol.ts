/**
 * Messages between the MCP server (bridge side, Node) and the board app
 * (browser) over a localhost WebSocket. The server calls; the app answers.
 */
import type { Id } from '../model/types';

export const BRIDGE_PORT = 7457;
export const APP_NAME = 'infinite-canvas-story';

export type HostMethod =
  | { method: 'read'; params: { op: string; params: unknown } }
  | { method: 'write'; params: { op: string; params: unknown } }
  | { method: 'putAsset'; params: { name: string; mime: string; base64: string } }
  | { method: 'getAsset'; params: { id: Id; maxSide?: number } }
  | { method: 'snapshot'; params: { areaId?: Id; itemIds?: Id[]; maxSide?: number; showAreas?: boolean } };

export type ServerToApp = { type: 'call'; id: number } & HostMethod;

export type AppToServer =
  | { type: 'hello'; app: typeof APP_NAME; boardId: Id; boardName: string }
  /** The open board changed: renamed, or another board opened. */
  | { type: 'board'; boardId: Id; boardName: string }
  | { type: 'result'; id: number; result: unknown }
  | { type: 'error'; id: number; message: string };

/** Image returned to an agent. */
export interface ImagePayload {
  mime: string;
  base64: string;
  width: number;
  height: number;
}
