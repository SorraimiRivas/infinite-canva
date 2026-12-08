import { actions, editor } from './store';

/** Keep auto territories in step with the layout, a moment after items change. */
export function startTerritoryWatcher(delay = 120) {
  let timer: number | undefined;
  actions.applyTerritories();
  const unsub = editor.subscribe((s, prev) => {
    const b = s.board;
    const p = prev.board;
    if (b.items === p.items && b.order === p.order && b.grouping === p.grouping) return;
    clearTimeout(timer);
    timer = window.setTimeout(() => actions.applyTerritories(), delay);
  });
  return () => {
    clearTimeout(timer);
    unsub();
  };
}
