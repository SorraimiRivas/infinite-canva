/**
 * Board operations for agents (MCP). Pure functions over a Board so the same
 * code runs in the browser (live board) and in the MCP server (board file).
 *
 * Reads return plain JSON. Writes return `{ board, result }`; the caller
 * commits the new board (in the app, as one undo step).
 */
import type { ArrowItem, AssetMeta, Board, Id, Item, Source, Territory, Vec2 } from '../model/types';
import { aabb, unionRects, type Rect } from '../model/geometry';
import { createArrow, createGif, createImage, createLink, createSource, createText, createVideo, domainOf, newId, normalizeUrl } from '../model/factory';
import { syncArrows } from '../model/curves';
import { computeTerritories, groupingOf, membershipPatches, nextTerritoryColor } from '../model/territories';

export class OpError extends Error {}

const r0 = (n: number) => Math.round(n);
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

// ------------------------------------------------------------------ summaries

export interface ItemSummary {
  id: Id;
  type: Item['type'];
  title?: string;
  description?: string;
  text?: string;
  url?: string;
  linkTitle?: string;
  /** Kind of shape: rect, ellipse, triangle or diamond. */
  shape?: string;
  asset?: { id: Id; name: string; mime: string };
  tags?: string[];
  areas?: string[];
  sources?: { url: string; label?: string; kind: Source['kind'] }[];
  /** x, y, w, h in world units. */
  frame: [number, number, number, number];
  from?: Id;
  to?: Id;
  label?: string;
  /** Extra points a line passes through, in world space (get_item only). */
  points?: [number, number][];
}

function areaNames(board: Board, it: Item) {
  return (it.territoryIds ?? []).map((id) => board.territories[id]?.name).filter((n): n is string => !!n);
}

export function summarize(board: Board, it: Item, full = false): ItemSummary {
  const s: ItemSummary = { id: it.id, type: it.type, frame: [r0(it.x), r0(it.y), r0(it.w), r0(it.h)] };
  if (it.title) s.title = it.title;
  if (it.description) s.description = full ? it.description : clip(it.description, 280);
  if (it.type === 'text') s.text = full ? it.text : clip(it.text, 400);
  if (it.type === 'shape') s.shape = it.shape;
  if (it.type === 'link') {
    s.url = it.url;
    s.linkTitle = it.linkTitle || domainOf(it.url);
  }
  if ('assetId' in it) {
    const a = board.assets[it.assetId];
    s.asset = { id: it.assetId, name: a?.name ?? '', mime: a?.mime ?? '' };
  }
  if (it.type === 'arrow') {
    if (it.start.itemId) s.from = it.start.itemId;
    if (it.end.itemId) s.to = it.end.itemId;
    if (it.label) s.label = it.label;
    if (full && it.via?.length) s.points = it.via.map((v) => [r0(it.x + v.x), r0(it.y + v.y)]);
  }
  if (it.tags.length) s.tags = it.tags;
  const areas = areaNames(board, it);
  if (areas.length) s.areas = areas;
  if (it.sources.length && (full || it.type !== 'link')) s.sources = it.sources.map((x) => ({ url: x.url, label: x.label || undefined, kind: x.kind }));
  return s;
}

function areaSummary(board: Board, t: Territory) {
  const rects = t.memberIds.map((id) => board.items[id]).filter(Boolean).map(aabb);
  const b = unionRects(rects);
  return {
    id: t.id,
    name: t.name,
    description: t.description || undefined,
    mode: t.mode,
    color: t.color,
    itemCount: t.memberIds.length,
    bounds: b ? [r0(b.x), r0(b.y), r0(b.w), r0(b.h)] : undefined,
  };
}

function itemLabel(board: Board, id: Id | undefined) {
  if (!id) return '(free end)';
  const it = board.items[id];
  if (!it) return `(missing ${id})`;
  const name =
    it.title ||
    (it.type === 'text' ? clip(it.text.replace(/\s+/g, ' '), 60) : '') ||
    (it.type === 'link' ? it.linkTitle || domainOf(it.url) : '') ||
    ('assetId' in it ? board.assets[it.assetId]?.name : '') ||
    it.type;
  return `${name} [${id}]`;
}

/** The story flow: every arrow as "from → to (label)". */
export function flowLines(board: Board, limit = 200) {
  return board.order
    .map((id) => board.items[id])
    .filter((it): it is ArrowItem => it?.type === 'arrow')
    .slice(0, limit)
    .map((a) => {
      const back = a.startHead !== 'none' && a.endHead === 'none';
      const [f, t] = back ? [a.end.itemId, a.start.itemId] : [a.start.itemId, a.end.itemId];
      const arrow = a.startHead === 'none' && a.endHead === 'none' ? '—' : '→';
      return `${itemLabel(board, f)} ${arrow} ${itemLabel(board, t)}${a.label ? ` (${a.label})` : ''}`;
    });
}

// ------------------------------------------------------------------ reads

export function overview(board: Board) {
  const items = board.order.map((id) => board.items[id]).filter(Boolean);
  const byType: Record<string, number> = {};
  for (const it of items) byType[it.type] = (byType[it.type] ?? 0) + 1;
  const placed = new Set(items.flatMap((it) => ('assetId' in it ? [it.assetId] : [])));
  const assets = Object.values(board.assets);
  const content = unionRects(items.map(aabb));
  return {
    board: { id: board.id, name: board.name, updatedAt: new Date(board.updatedAt).toISOString() },
    itemCount: items.length,
    byType,
    bounds: content ? [r0(content.x), r0(content.y), r0(content.w), r0(content.h)] : null,
    areas: Object.values(board.territories).map((t) => areaSummary(board, t)),
    grouping: groupingOf(board),
    flow: flowLines(board, 60),
    library: { assets: assets.length, unplaced: assets.filter((a) => !placed.has(a.id)).length },
  };
}

export function listItems(board: Board, p: { type?: Item['type']; areaId?: Id; tag?: string; limit?: number; offset?: number }) {
  let items = board.order.map((id) => board.items[id]).filter(Boolean);
  if (p.type) items = items.filter((it) => it.type === p.type);
  if (p.areaId) items = items.filter((it) => it.territoryIds?.includes(p.areaId!));
  if (p.tag) {
    const t = p.tag.toLowerCase();
    items = items.filter((it) => it.tags.some((x) => x.toLowerCase() === t));
  }
  const offset = p.offset ?? 0;
  const limit = Math.min(p.limit ?? 50, 200);
  return { total: items.length, offset, items: items.slice(offset, offset + limit).map((it) => summarize(board, it)) };
}

export function getItem(board: Board, p: { id: Id }) {
  const it = board.items[p.id];
  if (!it) throw new OpError(`No item with id ${p.id}.`);
  const arrows = Object.values(board.items).filter((a): a is ArrowItem => a.type === 'arrow');
  const edge = (a: ArrowItem, other: Id | undefined) => ({ arrowId: a.id, item: other ? itemLabel(board, other) : '(free end)', label: a.label || undefined });
  return {
    item: { ...summarize(board, it, true), rotation: it.rotation, locked: it.locked || undefined },
    outgoing: arrows.filter((a) => a.start.itemId === it.id).map((a) => edge(a, a.end.itemId)),
    incoming: arrows.filter((a) => a.end.itemId === it.id).map((a) => edge(a, a.start.itemId)),
  };
}

export function listAssets(board: Board, p: { unplacedOnly?: boolean; limit?: number }) {
  const usage = new Map<Id, Id[]>();
  for (const it of Object.values(board.items)) if ('assetId' in it) usage.set(it.assetId, [...(usage.get(it.assetId) ?? []), it.id]);
  let assets = Object.values(board.assets);
  if (p.unplacedOnly) assets = assets.filter((a) => !usage.has(a.id));
  return {
    total: assets.length,
    assets: assets.slice(0, Math.min(p.limit ?? 100, 500)).map((a) => ({
      id: a.id,
      name: a.name,
      mime: a.mime,
      size: [a.width, a.height],
      addedBy: a.addedBy ?? 'user',
      sourceUrl: a.sourceUrl,
      description: a.description,
      tags: a.tags,
      placedAs: usage.get(a.id) ?? [],
    })),
  };
}

const WEIGHTS = { title: 4, tags: 4, text: 2, description: 2, linkTitle: 2, label: 2, url: 1, sources: 1, areas: 1, asset: 1 } as const;

/** Keyword search over items and the asset library. Agents bring their own semantics. */
export function search(board: Board, p: { query: string; limit?: number }) {
  const tokens = p.query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((t) => t.length > 1);
  if (!tokens.length) throw new OpError('Search needs at least one word.');
  const score = (fields: Partial<Record<keyof typeof WEIGHTS, string>>) => {
    let s = 0;
    const matched = new Set<string>();
    for (const [k, v] of Object.entries(fields)) {
      if (!v) continue;
      const low = v.toLowerCase();
      for (const t of tokens)
        if (low.includes(t)) {
          s += WEIGHTS[k as keyof typeof WEIGHTS];
          matched.add(k);
        }
    }
    return { s, matched: [...matched] };
  };
  const hits: { score: number; matched: string[]; item?: ItemSummary; asset?: { id: Id; name: string; description?: string; placed: boolean } }[] = [];
  const placed = new Set<Id>();
  for (const it of Object.values(board.items)) {
    if ('assetId' in it) placed.add(it.assetId);
    const asset = 'assetId' in it ? board.assets[it.assetId] : undefined;
    const r = score({
      title: it.title,
      tags: it.tags.join(' '),
      text: it.type === 'text' ? it.text : '',
      description: it.description,
      linkTitle: it.type === 'link' ? it.linkTitle : '',
      label: it.type === 'arrow' ? it.label : '',
      url: it.type === 'link' ? it.url : '',
      sources: it.sources.map((s) => `${s.url} ${s.label ?? ''} ${s.note ?? ''}`).join(' '),
      areas: areaNames(board, it).join(' '),
      asset: asset ? `${asset.name} ${asset.description ?? ''} ${(asset.tags ?? []).join(' ')}` : '',
    });
    if (r.s) hits.push({ score: r.s, matched: r.matched, item: summarize(board, it) });
  }
  for (const a of Object.values(board.assets)) {
    if (placed.has(a.id)) continue;
    const r = score({ title: a.name, description: a.description, tags: (a.tags ?? []).join(' '), url: a.sourceUrl });
    if (r.s) hits.push({ score: r.s, matched: r.matched, asset: { id: a.id, name: a.name, description: a.description, placed: false } });
  }
  hits.sort((a, b) => b.score - a.score);
  return { query: p.query, total: hits.length, results: hits.slice(0, Math.min(p.limit ?? 20, 100)) };
}

// ------------------------------------------------------------------ placement

export interface Placement {
  /** Put the new item(s) next to this item. */
  near?: Id;
  /** Put the new item(s) next to this area's items (and into it if it is manual). */
  areaId?: Id;
  /** Exact world position of the top-left corner. */
  x?: number;
  y?: number;
}

const GAP = 48;

function overlaps(r: Rect, others: Rect[]) {
  return others.some((o) => r.x < o.x + o.w + GAP / 2 && o.x < r.x + r.w + GAP / 2 && r.y < o.y + o.h + GAP / 2 && o.y < r.y + r.h + GAP / 2);
}

/** Find a free spot for a w×h block next to the anchor. */
export function findSpot(board: Board, w: number, h: number, p: Placement): Vec2 {
  if (p.x !== undefined && p.y !== undefined) return { x: p.x, y: p.y };
  const all = Object.values(board.items).filter((it) => it.type !== 'arrow').map(aabb);
  let anchor: Rect | null = null;
  if (p.near) {
    const it = board.items[p.near];
    if (!it) throw new OpError(`No item with id ${p.near}.`);
    anchor = aabb(it);
  } else if (p.areaId) {
    const t = board.territories[p.areaId];
    if (!t) throw new OpError(`No area with id ${p.areaId}.`);
    anchor = unionRects(t.memberIds.map((id) => board.items[id]).filter(Boolean).map(aabb));
  } else {
    const content = unionRects(all);
    // New, unrelated material goes to the right of everything, apart from it.
    if (content) return { x: r0(content.x + content.w + 400), y: r0(content.y) };
  }
  if (!anchor) return { x: 0, y: 0 };
  const candidates: Vec2[] = [];
  for (let row = 0; row < 8; row++) candidates.push({ x: anchor.x + anchor.w + GAP, y: anchor.y + row * (h + GAP) });
  for (let col = 0; col < 8; col++) candidates.push({ x: anchor.x + col * (w + GAP), y: anchor.y + anchor.h + GAP });
  for (let row = 0; row < 8; row++) candidates.push({ x: anchor.x - w - GAP, y: anchor.y + row * (h + GAP) });
  for (const c of candidates) if (!overlaps({ ...c, w, h }, all)) return { x: r0(c.x), y: r0(c.y) };
  return { x: r0(candidates[0].x), y: r0(candidates[0].y) };
}

/** Lay out several blocks in a grid starting at a free spot. */
function gridSpots(board: Board, sizes: { w: number; h: number }[], p: Placement): Vec2[] {
  const cols = Math.ceil(Math.sqrt(sizes.length));
  const cw = Math.max(...sizes.map((s) => s.w));
  const ch = Math.max(...sizes.map((s) => s.h));
  const rows = Math.ceil(sizes.length / cols);
  const origin = findSpot(board, cols * cw + (cols - 1) * GAP, rows * ch + (rows - 1) * GAP, p);
  return sizes.map((_, i) => ({ x: origin.x + (i % cols) * (cw + GAP), y: origin.y + Math.floor(i / cols) * (ch + GAP) }));
}

// ------------------------------------------------------------------ writes

export interface WriteResult<T> {
  board: Board;
  result: T;
}

/** Keep arrows attached and territories current after a change. */
function finish(prev: Board, next: Board): Board {
  let b = { ...next, items: syncArrows(next.items, prev.items), updatedAt: Date.now() };
  const territories = computeTerritories(b);
  const patches = membershipPatches(b, territories);
  if (patches.size) {
    const items = { ...b.items };
    for (const [id, territoryIds] of patches) items[id] = { ...items[id], territoryIds } as Item;
    b = { ...b, items };
  }
  return { ...b, territories };
}

function addItemsTo(board: Board, items: Item[], areaId?: Id): Board {
  const map = { ...board.items };
  for (const it of items) map[it.id] = it;
  let territories = board.territories;
  const t = areaId ? board.territories[areaId] : undefined;
  if (t?.mode === 'manual') territories = { ...territories, [t.id]: { ...t, memberIds: [...t.memberIds, ...items.map((i) => i.id)] } };
  return { ...board, items: map, order: [...board.order, ...items.map((i) => i.id)], territories };
}

interface Meta {
  title?: string;
  description?: string;
  tags?: string[];
  sources?: string[];
}

function applyMeta<T extends Item>(it: T, m: Meta): T {
  return {
    ...it,
    title: m.title ?? it.title,
    description: m.description ?? it.description,
    tags: m.tags ?? it.tags,
    sources: m.sources ? [...it.sources, ...m.sources.map((u) => createSource(u))] : it.sources,
  };
}

/** Rough text card height before the app measures it with real fonts. */
function estimateTextHeight(text: string, w: number, fontSize = 20, padding = 14) {
  const perLine = Math.max(8, Math.floor((w - padding * 2) / (fontSize * 0.52)));
  const lines = text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / perLine)), 0);
  return Math.ceil(lines * fontSize * 1.3 + padding * 2);
}

export function addText(board: Board, p: Meta & Placement & { text: string; width?: number }): WriteResult<{ id: Id }> {
  if (!p.text.trim()) throw new OpError('Text is empty.');
  const w = Math.min(Math.max(p.width ?? 280, 120), 900);
  const h = estimateTextHeight(p.text, w);
  const at = findSpot(board, w, h, p);
  const it = applyMeta(createText({ x: at.x, y: at.y, w, h }, p.text), p);
  return { board: finish(board, addItemsTo(board, [it], p.areaId)), result: { id: it.id } };
}

export function addLink(board: Board, p: Meta & Placement & { url: string; linkTitle?: string }): WriteResult<{ id: Id }> {
  const url = normalizeUrl(p.url);
  if (!url) throw new OpError(`Not a web address: ${p.url}`);
  const at = findSpot(board, 320, 96, p);
  const it = applyMeta(createLink({ x: at.x, y: at.y, w: 320, h: 96 }, url, p.linkTitle ?? ''), p);
  return { board: finish(board, addItemsTo(board, [it], p.areaId)), result: { id: it.id } };
}

/** Register library assets (bytes are stored by the caller) and optionally place them. */
export function addAssets(
  board: Board,
  p: Placement & {
    assets: (AssetMeta & { title?: string; place?: boolean })[];
    maxSide?: number;
  },
): WriteResult<{ assets: { assetId: Id; itemId?: Id }[] }> {
  const assets = { ...board.assets };
  const now = Date.now();
  for (const a of p.assets) {
    const { title: _t, place: _p, ...meta } = a;
    const cur = assets[a.id];
    // The same file again: keep what the library already says, fill in blanks.
    assets[a.id] = cur
      ? { ...cur, description: cur.description || meta.description, sourceUrl: cur.sourceUrl || meta.sourceUrl, tags: [...new Set([...(cur.tags ?? []), ...(meta.tags ?? [])])] }
      : { ...meta, addedBy: meta.addedBy ?? 'agent', addedAt: now };
  }
  let next: Board = { ...board, assets };
  const toPlace = p.assets.filter((a) => a.place !== false);
  const maxSide = p.maxSide ?? 360;
  const sizes = toPlace.map((a) => {
    const w0 = a.width ?? 400;
    const h0 = a.height ?? 300;
    const k = Math.min(1, maxSide / Math.max(w0, h0));
    return { w: r0(w0 * k), h: r0(h0 * k) };
  });
  const result: { assetId: Id; itemId?: Id }[] = p.assets.filter((a) => a.place === false).map((a) => ({ assetId: a.id }));
  if (toPlace.length) {
    const spots = gridSpots(next, sizes, p);
    const items = toPlace.map((a, i) => {
      const frame = { ...spots[i], ...sizes[i] };
      const make = a.mime === 'image/gif' ? createGif : a.mime.startsWith('video/') ? createVideo : createImage;
      const it = make(frame, a.id, a.title ?? '');
      return {
        ...it,
        description: a.description ?? '',
        tags: a.tags ?? [],
        sources: a.sourceUrl ? [createSource(a.sourceUrl)] : [],
      } as Item;
    });
    items.forEach((it, i) => result.push({ assetId: toPlace[i].id, itemId: it.id }));
    next = addItemsTo(next, items, p.areaId);
  }
  return { board: finish(board, next), result: { assets: result } };
}

/** Place assets already in the library. */
export function placeAssets(board: Board, p: Placement & { assetIds: Id[]; maxSide?: number }): WriteResult<{ assets: { assetId: Id; itemId?: Id }[] }> {
  const metas = p.assetIds.map((id) => {
    const a = board.assets[id];
    if (!a) throw new OpError(`No asset with id ${id} in the library.`);
    return { ...a, place: true };
  });
  return addAssets(board, { ...p, assets: metas });
}

export function connect(board: Board, p: { from: Id; to: Id; label?: string; style?: 'arrow' | 'line'; dashed?: boolean }): WriteResult<{ id: Id }> {
  const a = board.items[p.from];
  const b = board.items[p.to];
  if (!a || a.type === 'arrow') throw new OpError(`No item to connect from: ${p.from}.`);
  if (!b || b.type === 'arrow') throw new OpError(`No item to connect to: ${p.to}.`);
  if (p.from === p.to) throw new OpError('An arrow needs two different items.');
  const ca = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
  const cb = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  const base = createArrow(ca, cb, p.style !== 'line');
  const arrow: ArrowItem = {
    ...base,
    label: p.label ?? '',
    dash: p.dashed ? 'dashed' : 'solid',
    start: { ...base.start, itemId: a.id, anchor: { x: 0.5, y: 0.5 } },
    end: { ...base.end, itemId: b.id, anchor: { x: 0.5, y: 0.5 } },
  };
  const next = { ...board, items: { ...board.items, [arrow.id]: arrow }, order: [...board.order, arrow.id] };
  return { board: finish(board, next), result: { id: arrow.id } };
}

export interface ItemPatch {
  title?: string;
  description?: string;
  tags?: string[];
  addSources?: { url: string; label?: string; note?: string }[];
  text?: string;
  linkTitle?: string;
  label?: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
}

export function updateItem(board: Board, p: { id: Id; patch: ItemPatch }): WriteResult<{ id: Id; changed: string[] }> {
  const it = board.items[p.id];
  if (!it) throw new OpError(`No item with id ${p.id}.`);
  if (it.locked) throw new OpError(`Item ${p.id} is locked by the user.`);
  const q = p.patch;
  const next: Record<string, unknown> = { ...it, updatedAt: Date.now() };
  const changed: string[] = [];
  const setF = (k: string, v: unknown) => {
    if (v === undefined) return;
    next[k] = v;
    changed.push(k);
  };
  setF('title', q.title);
  setF('description', q.description);
  setF('tags', q.tags);
  if (q.addSources?.length)
    setF('sources', [...it.sources, ...q.addSources.map((s) => ({ ...createSource(s.url, s.label ?? ''), note: s.note }))]);
  if (q.text !== undefined) {
    if (it.type !== 'text') throw new OpError('Only text notes have text.');
    setF('text', q.text);
    setF('h', Math.max(it.h, estimateTextHeight(q.text, it.w, it.fontSize, it.padding)));
  }
  if (q.linkTitle !== undefined) {
    if (it.type !== 'link') throw new OpError('Only link cards have a link title.');
    setF('linkTitle', q.linkTitle);
  }
  if (q.label !== undefined) {
    if (it.type !== 'arrow') throw new OpError('Only arrows have a label.');
    setF('label', q.label);
  }
  if (it.type !== 'arrow') {
    setF('x', q.x);
    setF('y', q.y);
    if (q.w !== undefined || q.h !== undefined) {
      if (it.type === 'stroke' || it.type === 'path') throw new OpError('Resize strokes and pen paths in the app.');
      const media = 'assetId' in it;
      if (media && q.w !== undefined) {
        setF('w', Math.max(16, q.w));
        setF('h', Math.round((Math.max(16, q.w) * it.h) / it.w));
      } else if (media && q.h !== undefined) {
        setF('h', Math.max(16, q.h));
        setF('w', Math.round((Math.max(16, q.h) * it.w) / it.h));
      } else {
        setF('w', q.w !== undefined ? Math.max(16, q.w) : undefined);
        setF('h', q.h !== undefined ? Math.max(16, q.h) : undefined);
      }
    }
  }
  const items = { ...board.items, [it.id]: next as unknown as Item };
  return { board: finish(board, { ...board, items }), result: { id: it.id, changed: [...new Set(changed)] } };
}

export function deleteItems(board: Board, p: { ids: Id[] }): WriteResult<{ deleted: Id[]; skipped: Id[] }> {
  const del = new Set<Id>();
  const skipped: Id[] = [];
  for (const id of p.ids) {
    const it = board.items[id];
    if (!it || it.locked) skipped.push(id);
    else del.add(id);
  }
  const items = { ...board.items };
  for (const id of del) delete items[id];
  // Arrows lose their binding to deleted items but stay where they were.
  const next = { ...board, items, order: board.order.filter((id) => !del.has(id)) };
  return { board: finish(board, next), result: { deleted: [...del], skipped } };
}

export function setArea(
  board: Board,
  p: { id?: Id; name?: string; description?: string; color?: string; itemIds?: Id[]; pin?: boolean },
): WriteResult<{ id: Id; created: boolean }> {
  const territories = { ...board.territories };
  let t: Territory;
  let created = false;
  if (p.id) {
    const cur = territories[p.id];
    if (!cur) throw new OpError(`No area with id ${p.id}.`);
    t = { ...cur };
  } else {
    if (!p.itemIds?.length) throw new OpError('To create an area, give itemIds (or give id to update one).');
    const n = Object.values(territories).filter((x) => x.mode === 'manual').length + 1;
    t = { id: newId(), name: `Group ${n}`, color: nextTerritoryColor(Object.values(territories)), mode: 'manual', memberIds: [], description: '' };
    created = true;
  }
  if (p.name !== undefined) t.name = p.name;
  if (p.description !== undefined) t.description = p.description;
  if (p.color !== undefined) {
    if (!/^#[0-9a-f]{6}$/i.test(p.color)) throw new OpError('Color must look like #4fb3b0.');
    t.color = p.color;
  }
  if (p.pin || p.itemIds) t.mode = 'manual';
  if (p.itemIds) {
    const ids = p.itemIds.filter((id) => board.items[id] && board.items[id].type !== 'arrow');
    if (!ids.length) throw new OpError('None of those items can join an area.');
    const set = new Set(ids);
    // An item sits in one manual area at a time.
    for (const x of Object.values(territories))
      if (x.mode === 'manual' && x.id !== t.id) territories[x.id] = { ...x, memberIds: x.memberIds.filter((id) => !set.has(id)) };
    t.memberIds = created ? ids : [...new Set([...t.memberIds, ...ids])];
  }
  territories[t.id] = t;
  return { board: finish(board, { ...board, territories }), result: { id: t.id, created } };
}

export function renameBoard(board: Board, p: { name: string }): WriteResult<{ name: string }> {
  if (!p.name.trim()) throw new OpError('Name is empty.');
  return { board: { ...board, name: p.name.trim(), updatedAt: Date.now() }, result: { name: p.name.trim() } };
}

/** Operation table shared by the app host and the board-file backend. */
export const readOps = { overview, listItems, getItem, listAssets, search } as const;
export const writeOps = { addText, addLink, addAssets, placeAssets, connect, updateItem, deleteItems, setArea, renameBoard } as const;
export type ReadOp = keyof typeof readOps;
export type WriteOp = keyof typeof writeOps;

/** Rect of an area, items or the whole board, for snapshots. */
export function regionOf(board: Board, p: { areaId?: Id; itemIds?: Id[] }): Rect | null {
  if (p.areaId) {
    const t = board.territories[p.areaId];
    if (!t) throw new OpError(`No area with id ${p.areaId}.`);
    return unionRects(t.memberIds.map((id) => board.items[id]).filter(Boolean).map(aabb));
  }
  const ids = p.itemIds?.length ? p.itemIds : board.order;
  return unionRects(ids.map((id) => board.items[id]).filter(Boolean).map(aabb));
}
