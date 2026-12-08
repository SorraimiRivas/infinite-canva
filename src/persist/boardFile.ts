import { BOARD_SCHEMA, BOARD_VERSION, type Board, type BoardFile } from '../model/types';
import { getAsset, putAsset, saveBoard } from './db';

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

async function dataUrlToBlob(url: string): Promise<Blob> {
  return (await fetch(url)).blob();
}

/** Build a self-contained board file: the board JSON with every asset inlined. */
export async function exportBoardFile(board: Board): Promise<BoardFile> {
  const assetData: BoardFile['assetData'] = {};
  // Every library asset is kept, placed on the canvas or not.
  const used = new Set([
    ...Object.keys(board.assets),
    ...Object.values(board.items).flatMap((it) => ('assetId' in it ? [it.assetId] : [])),
  ]);
  for (const id of used) {
    const blob = await getAsset(id);
    if (blob) assetData[id] = await blobToDataUrl(blob);
  }
  const assets = Object.fromEntries(Object.entries(board.assets).filter(([id]) => used.has(id)));
  return {
    schema: BOARD_SCHEMA,
    version: BOARD_VERSION,
    exportedAt: Date.now(),
    board: { ...board, assets },
    assetData,
  };
}

export async function downloadBoardFile(board: Board) {
  const file = await exportBoardFile(board);
  const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  const slug = board.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'board';
  a.download = `${slug}.board.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Validate and load a board file; stores its assets in IndexedDB. */
export async function importBoardFile(text: string): Promise<Board> {
  let data: BoardFile;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('This file is not valid JSON.');
  }
  if (data?.schema !== BOARD_SCHEMA || !data.board) throw new Error('This is not an Infinite Canvas Story board file.');
  if (data.version > BOARD_VERSION) throw new Error(`Board file version ${data.version} is newer than this app supports.`);
  const b = data.board;
  if (typeof b.items !== 'object' || !Array.isArray(b.order)) throw new Error('Board file is missing items.');
  for (const [id, url] of Object.entries(data.assetData ?? {})) {
    await putAsset(id, await dataUrlToBlob(url));
  }
  const board: Board = {
    ...b,
    territories: b.territories ?? {},
    assets: b.assets ?? {},
    camera: b.camera ?? { x: 0, y: 0, zoom: 1 },
    order: b.order.filter((id) => b.items[id]),
  };
  await saveBoard(board);
  return board;
}
