import { editor } from '../store/store';
import { saveBoard } from './db';

/** Debounced save of the board (and camera) to IndexedDB on every change. */
export function startAutosave(onStatus?: (s: 'saving' | 'saved' | 'error') => void) {
  let timer: number | undefined;
  const flush = async () => {
    timer = undefined;
    const { board, camera } = editor.getState();
    try {
      onStatus?.('saving');
      await saveBoard({ ...board, camera });
      onStatus?.('saved');
    } catch (e) {
      console.error(e);
      onStatus?.('error');
    }
  };
  const unsub = editor.subscribe((s, prev) => {
    if (s.board === prev.board && s.camera === prev.camera) return;
    clearTimeout(timer);
    timer = window.setTimeout(flush, s.board === prev.board ? 1000 : 400);
  });
  const onHide = () => {
    if (timer !== undefined) {
      clearTimeout(timer);
      void flush();
    }
  };
  window.addEventListener('pagehide', onHide);
  return () => {
    unsub();
    window.removeEventListener('pagehide', onHide);
  };
}
