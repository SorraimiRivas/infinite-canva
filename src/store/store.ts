import { showToast } from './toast';
import { createStore, useStore } from 'zustand';
import type { AssetMeta, Board, Camera, Id, Item } from '../model/types';
import { createBoard, newId } from '../model/factory';
import { syncArrows } from '../model/curves';
import type { Territory } from '../model/types';
import { computeTerritories, membershipPatches, nextTerritoryColor, territoriesEqual } from '../model/territories';

export type Tool = 'select' | 'hand' | 'text' | 'arrow' | 'draw' | 'pen' | 'shape';

interface Snapshot {
  items: Board['items'];
  order: Board['order'];
  territories: Board['territories'];
}

export interface EditorState {
  board: Board;
  selection: Id[];
  tool: Tool;
  /** Item edited in place: a text note's text, or a pen path's points. */
  editingId: Id | null;
  /** Selected point while editing a pen path. */
  nodeId: Id | null;
  /** Live camera. Copied into board.camera on save. */
  camera: Camera;
  past: Snapshot[];
  future: Snapshot[];
  _coalesce: { key: string; at: number } | null;
}

const HISTORY_LIMIT = 200;
const COALESCE_MS = 800;

export const editor = createStore<EditorState>(() => {
  const board = createBoard();
  return {
    board,
    selection: [],
    tool: 'select',
    editingId: null,
    nodeId: null,
    camera: board.camera,
    past: [],
    future: [],
    _coalesce: null,
  };
});

export const useEditor = <T>(sel: (s: EditorState) => T) => useStore(editor, sel);

const get = () => editor.getState();
const set = (p: Partial<EditorState>) => editor.setState(p);

const snap = (b: Board): Snapshot => ({ items: b.items, order: b.order, territories: b.territories });

/**
 * Push an undo step. Calls with the same coalesce key within a short window
 * merge into one step (typing in the inspector, dragging a slider).
 */
export function checkpoint(coalesceKey?: string) {
  const s = get();
  const now = Date.now();
  if (coalesceKey && s._coalesce?.key === coalesceKey && now - s._coalesce.at < COALESCE_MS) {
    set({ _coalesce: { key: coalesceKey, at: now } });
    return;
  }
  set({
    past: [...s.past, snap(s.board)].slice(-HISTORY_LIMIT),
    future: [],
    _coalesce: coalesceKey ? { key: coalesceKey, at: now } : null,
  });
}

function commitBoard(patch: Partial<Board>) {
  const b = get().board;
  // Keep arrows attached to the items they connect.
  if (patch.items) patch = { ...patch, items: syncArrows(patch.items, b.items) };
  set({ board: { ...b, ...patch, updatedAt: Date.now() } });
}

export const actions = {
  setTool(tool: Tool) {
    set({ tool });
  },

  setCamera(camera: Camera) {
    set({ camera });
  },

  select(ids: Id[]) {
    const prev = get().selection;
    if (prev.length === ids.length && prev.every((id, i) => id === ids[i])) return;
    set({ selection: ids });
  },

  setEditing(id: Id | null) {
    set({ editingId: id, nodeId: null });
  },

  selectNode(id: Id | null) {
    set({ nodeId: id });
  },

  /** Add files to the library. Existing entries keep their metadata. */
  addAssets(metas: AssetMeta[]) {
    if (!metas.length) return;
    const assets = { ...get().board.assets };
    const now = Date.now();
    for (const m of metas) assets[m.id] = assets[m.id] ?? { addedBy: 'user', addedAt: now, ...m };
    commitBoard({ assets });
  },

  updateAsset(id: Id, patch: Partial<AssetMeta>) {
    const a = get().board.assets[id];
    if (!a) return;
    commitBoard({ assets: { ...get().board.assets, [id]: { ...a, ...patch } } });
  },

  /** Remove library entries that no item uses. */
  removeAssets(ids: Id[]) {
    const b = get().board;
    const used = new Set(Object.values(b.items).flatMap((it) => ('assetId' in it ? [it.assetId] : [])));
    const assets = { ...b.assets };
    for (const id of ids) if (!used.has(id)) delete assets[id];
    commitBoard({ assets });
  },

  addItems(items: Item[], opts: { select?: boolean } = {}) {
    if (!items.length) return;
    checkpoint();
    const b = get().board;
    const map = { ...b.items };
    for (const it of items) map[it.id] = it;
    commitBoard({ items: map, order: [...b.order, ...items.map((i) => i.id)] });
    if (opts.select !== false) set({ selection: items.map((i) => i.id) });
  },

  /**
   * Patch items. Pass `history: false` while a gesture is in progress
   * (call checkpoint() once when it starts).
   */
  updateItems(
    ids: Id[],
    patch: Partial<Item> | ((item: Item) => Partial<Item>),
    opts: { history?: boolean; coalesce?: string } = {},
  ) {
    const b = get().board;
    const targets = ids.filter((id) => b.items[id]);
    if (!targets.length) return;
    if (opts.history !== false) checkpoint(opts.coalesce);
    const map = { ...get().board.items };
    const now = Date.now();
    for (const id of targets) {
      const it = map[id];
      const p = typeof patch === 'function' ? patch(it) : patch;
      map[id] = { ...it, ...p, updatedAt: now } as Item;
    }
    commitBoard({ items: map });
  },

  deleteItems(ids: Id[]) {
    const b = get().board;
    const del = new Set(ids.filter((id) => b.items[id]));
    if (!del.size) return;
    checkpoint();
    const map = { ...b.items };
    for (const id of del) delete map[id];
    commitBoard({ items: map, order: b.order.filter((id) => !del.has(id)) });
    set({ selection: get().selection.filter((id) => !del.has(id)), editingId: null });
    showToast(del.size === 1 ? 'Deleted 1 item' : `Deleted ${del.size} items`, { label: 'Undo', run: () => actions.undo() });
  },

  reorder(ids: Id[], where: 'front' | 'back' | 'forward' | 'backward') {
    const b = get().board;
    const sel = new Set(ids);
    if (!sel.size) return;
    checkpoint();
    let order = [...b.order];
    if (where === 'front') order = [...order.filter((i) => !sel.has(i)), ...order.filter((i) => sel.has(i))];
    else if (where === 'back') order = [...order.filter((i) => sel.has(i)), ...order.filter((i) => !sel.has(i))];
    else if (where === 'forward') {
      for (let i = order.length - 2; i >= 0; i--)
        if (sel.has(order[i]) && !sel.has(order[i + 1])) [order[i], order[i + 1]] = [order[i + 1], order[i]];
    } else {
      for (let i = 1; i < order.length; i++)
        if (sel.has(order[i]) && !sel.has(order[i - 1])) [order[i], order[i - 1]] = [order[i - 1], order[i]];
    }
    commitBoard({ order });
  },

  /**
   * Recompute auto territories and item membership. Not an undo step: it
   * follows from the layout. Runs after item changes (debounced) and after
   * manual territory edits.
   */
  applyTerritories() {
    const b = get().board;
    const territories = computeTerritories(b);
    const patches = membershipPatches(b, territories);
    if (territoriesEqual(territories, b.territories) && !patches.size) return;
    const patch: Partial<Board> = { territories };
    if (patches.size) {
      const items = { ...b.items };
      for (const [id, territoryIds] of patches) items[id] = { ...items[id], territoryIds } as Item;
      patch.items = items;
    }
    commitBoard(patch);
  },

  setGrouping(grouping: Partial<NonNullable<Board['grouping']>>) {
    const b = get().board;
    commitBoard({ grouping: { auto: true, gap: 160, ...b.grouping, ...grouping } });
    actions.applyTerritories();
  },

  /** Make a manual territory from items. They leave any other manual territory. */
  createTerritory(ids: Id[], name = '') {
    const b = get().board;
    const members = ids.filter((id) => b.items[id] && b.items[id].type !== 'arrow');
    if (!members.length) return null;
    checkpoint();
    const set = new Set(members);
    const territories: Record<Id, Territory> = {};
    for (const t of Object.values(b.territories))
      territories[t.id] = t.mode === 'manual' ? { ...t, memberIds: t.memberIds.filter((id) => !set.has(id)) } : t;
    const n = Object.values(b.territories).filter((t) => t.mode === 'manual').length + 1;
    const t: Territory = {
      id: newId(),
      name: name || `Group ${n}`,
      color: nextTerritoryColor(Object.values(b.territories)),
      mode: 'manual',
      memberIds: members,
      description: '',
    };
    territories[t.id] = t;
    commitBoard({ territories });
    actions.applyTerritories();
    return t.id;
  },

  updateTerritory(id: Id, patch: Partial<Pick<Territory, 'name' | 'color' | 'description'>>, coalesce?: string) {
    const t = get().board.territories[id];
    if (!t) return;
    checkpoint(coalesce ?? `territory:${id}:${Object.keys(patch).join()}`);
    commitBoard({ territories: { ...get().board.territories, [id]: { ...t, ...patch } } });
  },

  /** Take items out of manual territories. Auto grouping may pick them up again. */
  removeFromTerritories(ids: Id[]) {
    const b = get().board;
    const set = new Set(ids);
    if (!Object.values(b.territories).some((t) => t.mode === 'manual' && t.memberIds.some((id) => set.has(id)))) return;
    checkpoint();
    const territories: Record<Id, Territory> = {};
    for (const t of Object.values(b.territories))
      territories[t.id] = t.mode === 'manual' ? { ...t, memberIds: t.memberIds.filter((id) => !set.has(id)) } : t;
    commitBoard({ territories });
    actions.applyTerritories();
  },

  /** Turn an auto territory into a manual one so it no longer follows the layout. */
  pinTerritory(id: Id) {
    const t = get().board.territories[id];
    if (!t || t.mode === 'manual') return;
    checkpoint();
    commitBoard({ territories: { ...get().board.territories, [id]: { ...t, mode: 'manual' } } });
    actions.applyTerritories();
  },

  deleteTerritory(id: Id) {
    const b = get().board;
    if (!b.territories[id]) return;
    checkpoint();
    const territories = { ...b.territories };
    delete territories[id];
    commitBoard({ territories });
    actions.applyTerritories();
  },

  /** Take a board changed by an agent (MCP). One undo step, selection kept where items still exist. */
  applyAgentBoard(next: Board) {
    checkpoint();
    const { items, order, territories, assets, name, grouping } = next;
    commitBoard({ items, order, territories, assets, name, grouping });
    set({ selection: get().selection.filter((id) => items[id]) });
  },

  renameBoard(name: string) {
    commitBoard({ name });
  },

  /** Replace the whole board (load from IndexedDB or import a file). */
  loadBoard(board: Board) {
    set({
      board,
      camera: board.camera,
      selection: [],
      editingId: null,
      past: [],
      future: [],
      _coalesce: null,
    });
  },

  undo() {
    const s = get();
    const prev = s.past[s.past.length - 1];
    if (!prev) return;
    set({
      past: s.past.slice(0, -1),
      future: [snap(s.board), ...s.future],
      _coalesce: null,
      editingId: null,
    });
    commitBoard(prev);
    set({ selection: get().selection.filter((id) => prev.items[id]) });
  },

  redo() {
    const s = get();
    const next = s.future[0];
    if (!next) return;
    set({ past: [...s.past, snap(s.board)], future: s.future.slice(1), _coalesce: null, editingId: null });
    commitBoard(next);
    set({ selection: get().selection.filter((id) => next.items[id]) });
  },
};
