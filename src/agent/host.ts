/**
 * Browser side of the agent bridge. While the board app is open it keeps a
 * WebSocket to the local MCP server, which forwards agent tool calls here.
 * Every agent write is one undo step, so you can take it back with ⌘Z.
 */
import { createStore, useStore } from 'zustand';
import type { Board, Item } from '../model/types';
import { actions, editor } from '../store/store';
import { getAsset, ingestFile } from '../persist/db';
import { measureTextHeight } from '../canvas/textStyle';
import { canvasApi } from '../canvas/CanvasView';
import { OpError, readOps, regionOf, writeOps, type ReadOp, type WriteOp } from './ops';
import { APP_NAME, BRIDGE_PORT, type AppToServer, type ImagePayload, type ServerToApp } from './protocol';

export type BridgeStatus = 'off' | 'connecting' | 'connected';
interface BridgeState {
  status: BridgeStatus;
  lastCall: number;
  /** Whether the app looks for a local MCP server. */
  enabled: boolean;
}

const PREF = 'ics.agentBridge';
/** On localhost the bridge is on by default; on a hosted copy you turn it on (the browser asks to reach your computer). */
const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const initiallyEnabled = localStorage.getItem(PREF) ? localStorage.getItem(PREF) === 'on' : isLocal;

export const bridgeState = createStore<BridgeState>(() => ({ status: 'off', lastCall: 0, enabled: initiallyEnabled }));
export const useBridge = <T>(sel: (s: BridgeState) => T) => useStore(bridgeState, sel);

let stopCurrent: (() => void) | null = null;

/** Turn agent access on or off and remember the choice in this browser. */
export function setAgentBridge(on: boolean) {
  localStorage.setItem(PREF, on ? 'on' : 'off');
  bridgeState.setState({ enabled: on });
  stopCurrent?.();
  stopCurrent = null;
  if (on) stopCurrent = connectBridge();
}

/** Start the bridge if it is enabled. Returns a stop function. */
export function startAgentBridge() {
  if (bridgeState.getState().enabled) stopCurrent = connectBridge();
  return () => {
    stopCurrent?.();
    stopCurrent = null;
  };
}

const port = Number(import.meta.env.VITE_ICS_BRIDGE_PORT) || BRIDGE_PORT;

function connectBridge() {
  let ws: WebSocket | null = null;
  let timer: number | undefined;
  let delay = 2000;
  let stopped = false;
  // Tell the server when the open board is renamed or switched, so what it reports stays current.
  let sentBoard = '';
  const unsubBoard = editor.subscribe((st) => {
    const key = `${st.board.id}\n${st.board.name}`;
    if (key === sentBoard || bridgeState.getState().status !== 'connected') return;
    sentBoard = key;
    send({ type: 'board', boardId: st.board.id, boardName: st.board.name });
  });

  const connect = () => {
    if (stopped) return;
    bridgeState.setState({ status: 'connecting' });
    const sock = new WebSocket(`ws://127.0.0.1:${port}`);
    ws = sock;
    sock.onopen = () => {
      delay = 2000;
      bridgeState.setState({ status: 'connected' });
      const b = editor.getState().board;
      sentBoard = `${b.id}\n${b.name}`;
      send({ type: 'hello', app: APP_NAME, boardId: b.id, boardName: b.name });
    };
    sock.onmessage = (e) => {
      let msg: ServerToApp;
      try {
        msg = JSON.parse(String(e.data));
      } catch {
        return;
      }
      if (msg.type !== 'call') return;
      bridgeState.setState({ lastCall: Date.now() });
      handle(msg)
        .then((result) => send({ type: 'result', id: msg.id, result }))
        .catch((err) => send({ type: 'error', id: msg.id, message: err instanceof Error ? err.message : String(err) }));
    };
    sock.onclose = () => {
      if (ws === sock) ws = null;
      bridgeState.setState({ status: 'off' });
      if (stopped) return;
      // Quietly retry: the MCP server starts whenever an agent needs it.
      timer = window.setTimeout(connect, delay);
      delay = Math.min(delay * 1.5, 10000);
    };
  };
  const send = (m: AppToServer) => ws?.readyState === WebSocket.OPEN && ws.send(JSON.stringify(m));

  connect();
  return () => {
    stopped = true;
    unsubBoard();
    clearTimeout(timer);
    ws?.close();
  };
}

async function handle(msg: ServerToApp): Promise<unknown> {
  switch (msg.method) {
    case 'read': {
      const op = readOps[msg.params.op as ReadOp];
      if (!op) throw new OpError(`Unknown read op ${msg.params.op}`);
      return (op as (b: Board, p: unknown) => unknown)(editor.getState().board, msg.params.params ?? {});
    }
    case 'write': {
      const op = writeOps[msg.params.op as WriteOp];
      if (!op) throw new OpError(`Unknown write op ${msg.params.op}`);
      const prev = editor.getState().board;
      const { board, result } = (op as (b: Board, p: unknown) => { board: Board; result: unknown })(prev, msg.params.params ?? {});
      actions.applyAgentBoard(fitText(prev, board));
      return result;
    }
    case 'putAsset': {
      const bytes = Uint8Array.from(atob(msg.params.base64), (c) => c.charCodeAt(0));
      const meta = await ingestFile(new Blob([bytes], { type: msg.params.mime }), msg.params.name);
      return { ...meta, name: msg.params.name || meta.name };
    }
    case 'getAsset':
      return assetImage(msg.params.id, msg.params.maxSide ?? 1024);
    case 'snapshot': {
      const board = editor.getState().board;
      const r = regionOf(board, msg.params);
      if (!r) throw new OpError('Nothing to show: the board or selection is empty.');
      const renderer = canvasApi.renderer;
      if (!renderer) throw new OpError('The canvas is not ready yet.');
      // Media the agent just added may still be decoding; don't send a picture of grey boxes.
      await renderer.whenMediaReady(board, r);
      return renderer.snapshot(r, msg.params.maxSide ?? 1280, msg.params.showAreas ?? true);
    }
  }
}

/** Text notes the agent added or edited get their real height. */
function fitText(prev: Board, next: Board): Board {
  let items: Record<string, Item> | null = null;
  for (const [id, it] of Object.entries(next.items)) {
    if (it.type !== 'text' || prev.items[id] === it) continue;
    const h = measureTextHeight(it);
    if (Math.abs(h - it.h) < 1) continue;
    items ??= { ...next.items };
    items[id] = { ...it, h };
  }
  return items ? { ...next, items } : next;
}

async function assetImage(id: string, maxSide: number): Promise<ImagePayload> {
  const meta = editor.getState().board.assets[id];
  const blob = await getAsset(id);
  if (!blob) throw new OpError(`Asset ${id} is not stored in this browser.`);
  const mime = blob.type || meta?.mime || '';
  if (mime.startsWith('video/')) return videoFrame(blob, maxSide);
  const bmp = await createImageBitmap(blob);
  return toPayload(bmp, bmp.width, bmp.height, maxSide);
}

async function videoFrame(blob: Blob, maxSide: number): Promise<ImagePayload> {
  const url = URL.createObjectURL(blob);
  try {
    const v = document.createElement('video');
    v.muted = true;
    v.preload = 'auto';
    v.src = url;
    await new Promise<void>((res, rej) => {
      v.onloadeddata = () => res();
      v.onerror = () => rej(new OpError('Could not read this video.'));
    });
    v.currentTime = Math.min(1, v.duration / 3 || 0);
    await new Promise<void>((res) => (v.onseeked = () => res()));
    return toPayload(v, v.videoWidth, v.videoHeight, maxSide);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function toPayload(src: CanvasImageSource, w: number, h: number, maxSide: number): ImagePayload {
  const k = Math.min(1, maxSide / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height);
  const url = c.toDataURL('image/jpeg', 0.85);
  return { mime: 'image/jpeg', base64: url.slice(url.indexOf(',') + 1), width: c.width, height: c.height };
}
