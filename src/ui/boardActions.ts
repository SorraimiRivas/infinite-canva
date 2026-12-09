import { actions, editor } from '../store/store';
import { downloadBoardFile, importBoardFile } from '../persist/boardFile';
import { canvasApi } from '../canvas/CanvasView';

/** Download the board (with its assets) as a .board.json file. */
export async function exportBoard() {
  const { board, camera } = editor.getState();
  await downloadBoardFile({ ...board, camera });
}

/** Ask for a board file and replace the current board with it. */
export function importBoard() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    if (editor.getState().board.order.length && !confirm('Replace the current board with this file? Export first if you want to keep it.')) return;
    try {
      const board = await importBoardFile(await file.text());
      actions.loadBoard(board);
      requestAnimationFrame(() => canvasApi.interaction?.zoomToFit());
    } catch (e) {
      alert((e as Error).message);
    }
  };
  input.click();
}
