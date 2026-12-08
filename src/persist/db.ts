import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { AssetMeta, Board, Id } from '../model/types';

interface CanvasDB extends DBSchema {
  boards: { key: Id; value: Board };
  assets: { key: Id; value: { id: Id; blob: Blob } };
}

let dbp: Promise<IDBPDatabase<CanvasDB>> | null = null;

function db() {
  dbp ??= openDB<CanvasDB>('infinite-canvas-story', 1, {
    upgrade(d) {
      d.createObjectStore('boards', { keyPath: 'id' });
      d.createObjectStore('assets', { keyPath: 'id' });
    },
  });
  return dbp;
}

const LAST_BOARD_KEY = 'ics:lastBoardId';

export async function saveBoard(board: Board) {
  await (await db()).put('boards', board);
  localStorage.setItem(LAST_BOARD_KEY, board.id);
}

export async function loadLastBoard(): Promise<Board | undefined> {
  const id = localStorage.getItem(LAST_BOARD_KEY);
  if (!id) return undefined;
  return (await db()).get('boards', id);
}

export async function putAsset(id: Id, blob: Blob) {
  await (await db()).put('assets', { id, blob });
}

export async function getAsset(id: Id): Promise<Blob | undefined> {
  return (await (await db()).get('assets', id))?.blob;
}

export async function hasAsset(id: Id): Promise<boolean> {
  return (await (await db()).getKey('assets', id)) !== undefined;
}

async function sha256Hex(buf: ArrayBuffer): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function mediaSize(blob: Blob, mime: string): Promise<{ width?: number; height?: number }> {
  const url = URL.createObjectURL(blob);
  return new Promise<{ width?: number; height?: number }>((resolve) => {
    if (mime.startsWith('video/')) {
      const v = document.createElement('video');
      v.preload = 'metadata';
      v.muted = true;
      v.onloadedmetadata = () => resolve({ width: v.videoWidth, height: v.videoHeight });
      v.onerror = () => resolve({});
      v.src = url;
    } else {
      const img = new Image();
      img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
      img.onerror = () => resolve({});
      img.src = url;
    }
  }).finally(() => URL.revokeObjectURL(url));
}

/** Store a dropped/uploaded file as a content-addressed asset. */
export async function ingestFile(file: File | Blob, name = 'file'): Promise<AssetMeta> {
  const buf = await file.arrayBuffer();
  const id = await sha256Hex(buf);
  const mime = file.type || 'application/octet-stream';
  const blob = new Blob([buf], { type: mime });
  if (!(await hasAsset(id))) await putAsset(id, blob);
  const size = await mediaSize(blob, mime);
  return { id, mime, size: buf.byteLength, name: (file as File).name ?? name, ...size };
}
