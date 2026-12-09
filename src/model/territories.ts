import type { Board, Id, Item, Territory, Vec2 } from './types';
import { aabb, unionRects, type Rect } from './geometry';
import { newId } from './factory';

/**
 * Territories: colored regions on the board map.
 *
 * - Auto territories are recomputed from the layout: items whose bounds are
 *   within `gap` of each other, or that an arrow connects, form one region.
 * - Manual territories list their members explicitly. Their items are left
 *   out of auto grouping.
 *
 * Items carry `territoryIds`, derived from the territories' `memberIds`.
 */

export interface GroupingSettings {
  auto: boolean;
  /** World units between item bounds that still count as "near". */
  gap: number;
}

export const DEFAULT_GROUPING: GroupingSettings = { auto: true, gap: 160 };

/** Heraldic map hues (design system area palette), picked in order for new territories. */
export const TERRITORY_COLORS = [
  '#4fa39c', // teal
  '#d29a44', // ochre
  '#c9605a', // oxblood
  '#8fae55', // moss
  '#6f93c6', // slate
  '#a87ab0', // plum
  '#d07a4a', // rust
  '#9db59e', // sage
];

export const groupingOf = (b: Board): GroupingSettings => ({ ...DEFAULT_GROUPING, ...b.grouping });

/** Items that can belong to a territory. Arrows only link their ends. */
export const isTerritoryMember = (it: Item) => it.type !== 'arrow';

export function nextTerritoryColor(existing: Territory[]): string {
  const used = new Map<string, number>();
  for (const t of existing) used.set(t.color, (used.get(t.color) ?? 0) + 1);
  let best = TERRITORY_COLORS[0];
  let bestN = Infinity;
  for (const c of TERRITORY_COLORS) {
    const n = used.get(c) ?? 0;
    if (n < bestN) {
      best = c;
      bestN = n;
    }
  }
  return best;
}

function nextAreaName(existing: Territory[]) {
  const taken = new Set(existing.map((t) => t.name));
  for (let i = 1; ; i++) if (!taken.has(`Area ${i}`)) return `Area ${i}`;
}

/** Group nearby or connected items. Returns clusters of two or more item ids. */
export function clusterItems(items: Item[], arrows: Item[], gap: number): Id[][] {
  const n = items.length;
  const parent = items.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };
  const boxes = items.map(aabb);
  // Sweep along x so we only compare items that can be within `gap`.
  const byX = boxes.map((_, i) => i).sort((a, b) => boxes[a].x - boxes[b].x);
  for (let k = 0; k < n; k++) {
    const i = byX[k];
    const a = boxes[i];
    for (let m = k + 1; m < n; m++) {
      const j = byX[m];
      const b = boxes[j];
      if (b.x > a.x + a.w + gap) break;
      if (b.y <= a.y + a.h + gap && a.y <= b.y + b.h + gap) union(i, j);
    }
  }
  const index = new Map(items.map((it, i) => [it.id, i]));
  for (const ar of arrows) {
    if (ar.type !== 'arrow') continue;
    const a = ar.start.itemId ? index.get(ar.start.itemId) : undefined;
    const b = ar.end.itemId ? index.get(ar.end.itemId) : undefined;
    if (a !== undefined && b !== undefined) union(a, b);
  }
  const groups = new Map<number, Id[]>();
  items.forEach((it, i) => {
    const r = find(i);
    groups.set(r, [...(groups.get(r) ?? []), it.id]);
  });
  return [...groups.values()].filter((g) => g.length >= 2);
}

/**
 * Recompute territories for the board. Auto territories keep their id, name,
 * color and description when they mostly overlap a previous one.
 */
export function computeTerritories(board: Board): Record<Id, Territory> {
  const { items } = board;
  const prev = Object.values(board.territories);
  const out: Record<Id, Territory> = {};

  // Manual territories: drop members that no longer exist; drop empty ones.
  const manualMembers = new Set<Id>();
  for (const t of prev) {
    if (t.mode !== 'manual') continue;
    const memberIds = t.memberIds.filter((id) => items[id] && isTerritoryMember(items[id]));
    if (!memberIds.length) continue;
    out[t.id] = memberIds.length === t.memberIds.length ? t : { ...t, memberIds };
    for (const id of memberIds) manualMembers.add(id);
  }

  const settings = groupingOf(board);
  if (!settings.auto) return out;

  const all = board.order.map((id) => items[id]).filter(Boolean);
  const candidates = all.filter((it) => isTerritoryMember(it) && !manualMembers.has(it.id));
  const clusters = clusterItems(
    candidates,
    all.filter((it) => it.type === 'arrow'),
    settings.gap,
  );

  // Match clusters to previous auto territories by shared members, best first.
  const prevAuto = prev.filter((t) => t.mode === 'auto');
  const pairs: { c: number; t: Territory; n: number }[] = [];
  clusters.forEach((ids, c) => {
    const set = new Set(ids);
    for (const t of prevAuto) {
      const n = t.memberIds.filter((id) => set.has(id)).length;
      if (n > 0) pairs.push({ c, t, n });
    }
  });
  pairs.sort((a, b) => b.n - a.n);
  const matched = new Map<number, Territory>();
  const usedT = new Set<Id>();
  for (const p of pairs) {
    if (matched.has(p.c) || usedT.has(p.t.id)) continue;
    matched.set(p.c, p.t);
    usedT.add(p.t.id);
  }

  clusters.forEach((ids, c) => {
    const old = matched.get(c);
    if (old) {
      const same = old.memberIds.length === ids.length && old.memberIds.every((id, i) => id === ids[i]);
      out[old.id] = same ? old : { ...old, memberIds: ids };
    } else {
      const existing = Object.values(out);
      const t: Territory = {
        id: newId(),
        name: nextAreaName([...existing, ...prevAuto.filter((p) => usedT.has(p.id))]),
        color: nextTerritoryColor(existing),
        mode: 'auto',
        memberIds: ids,
        description: '',
      };
      out[t.id] = t;
    }
  });
  return out;
}

/** Items whose territoryIds differ from what the territories say, with the new value. */
export function membershipPatches(board: Board, territories: Record<Id, Territory>): Map<Id, Id[]> {
  const want = new Map<Id, Id[]>();
  for (const t of Object.values(territories)) for (const id of t.memberIds) want.set(id, [...(want.get(id) ?? []), t.id]);
  const patches = new Map<Id, Id[]>();
  for (const it of Object.values(board.items)) {
    const next = want.get(it.id) ?? [];
    const cur = it.territoryIds ?? [];
    if (next.length !== cur.length || next.some((id, i) => id !== cur[i])) patches.set(it.id, next);
  }
  return patches;
}

export function territoriesEqual(a: Record<Id, Territory>, b: Record<Id, Territory>) {
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => a[k] === b[k]);
}

// ------------------------------------------------------------------ shape

export interface TerritoryShape {
  /** Closed outlines, world units. */
  loops: Vec2[][];
  bounds: Rect;
  /** Where the label goes: on the top edge of the largest outline, above the items, so it never covers them. */
  labelAt: Vec2;
  /** Cache key: changes when the outline would change. */
  key: string;
}

const padFor = (gap: number) => Math.max(48, gap * 0.55 + 24);

/** Smooth minimum: blends two distance fields so nearby blobs merge with a fillet. */
function smin(a: number, b: number, k: number) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - (h * h * k) / 4;
}

function rectDistance(r: Rect, x: number, y: number) {
  const dx = Math.max(r.x - x, 0, x - (r.x + r.w));
  const dy = Math.max(r.y - y, 0, y - (r.y + r.h));
  if (dx === 0 && dy === 0) return -Math.min(x - r.x, r.x + r.w - x, y - r.y, r.y + r.h - y);
  return Math.hypot(dx, dy);
}

const shapeCache = new Map<Id, TerritoryShape>();

/**
 * The region drawn for a territory: a soft blob around its members, like a
 * country on a game map. Cached per territory until members move.
 */
export function territoryShape(t: Territory, items: Record<Id, Item>, gap: number): TerritoryShape | null {
  const rects = t.memberIds.map((id) => items[id]).filter(Boolean).map(aabb);
  if (!rects.length) return null;
  const pad = padFor(gap);
  const key = `${pad}|` + rects.map((r) => `${r.x | 0},${r.y | 0},${r.w | 0},${r.h | 0}`).join(';');
  const cached = shapeCache.get(t.id);
  if (cached && cached.key === key) return cached;

  const b = unionRects(rects)!;
  const margin = pad * 1.6;
  const ox = b.x - margin;
  const oy = b.y - margin;
  const W = b.w + margin * 2;
  const H = b.h + margin * 2;
  // Grid resolution: fine enough to look smooth, capped for big regions.
  const cell = Math.max(pad / 4, Math.sqrt((W * H) / 14000));
  const nx = Math.ceil(W / cell) + 1;
  const ny = Math.ceil(H / cell) + 1;
  const k = pad * 1.2;
  const f = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) {
    const y = oy + j * cell;
    for (let i = 0; i < nx; i++) {
      const x = ox + i * cell;
      let d = Infinity;
      for (const r of rects) {
        const rd = rectDistance(r, x, y);
        d = d === Infinity ? rd : smin(d, rd, k);
      }
      f[j * nx + i] = d - pad; // < 0 inside
    }
  }
  const loops = marchingSquares(f, nx, ny).map((loop) => chaikin(loop.map(([i, j]) => ({ x: ox + i * cell, y: oy + j * cell })), 2));
  // Keep outer outlines only (holes are filled in, like a country with a lake).
  const outer = loops.filter((l) => signedArea(l) > 0);
  const shapes = outer.length ? outer : loops;
  let biggest = shapes[0];
  for (const l of shapes) if (Math.abs(signedArea(l)) > Math.abs(signedArea(biggest))) biggest = l;
  const lb = biggest ? boundsOf(biggest) : b;
  const shape: TerritoryShape = {
    loops: shapes,
    bounds: unionRects(shapes.map(boundsOf)) ?? b,
    labelAt: topEdgeAt(biggest, lb),
    key,
  };
  shapeCache.set(t.id, shape);
  return shape;
}

/** Point on the outline's top edge near its horizontal middle (the label sits there, over the border, not over items). */
function topEdgeAt(loop: Vec2[] | undefined, lb: Rect): Vec2 {
  const cx = lb.x + lb.w / 2;
  let y = Infinity;
  for (const p of loop ?? []) if (Math.abs(p.x - cx) <= lb.w * 0.2 && p.y < y) y = p.y;
  return { x: cx, y: Number.isFinite(y) ? y : lb.y };
}

function boundsOf(pts: Vec2[]): Rect {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function signedArea(pts: Vec2[]) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

function chaikin(pts: Vec2[], iterations: number): Vec2[] {
  let cur = pts;
  for (let it = 0; it < iterations; it++) {
    const next: Vec2[] = [];
    for (let i = 0; i < cur.length; i++) {
      const p = cur[i];
      const q = cur[(i + 1) % cur.length];
      next.push({ x: p.x * 0.75 + q.x * 0.25, y: p.y * 0.75 + q.y * 0.25 }, { x: p.x * 0.25 + q.x * 0.75, y: p.y * 0.25 + q.y * 0.75 });
    }
    cur = next;
  }
  return cur;
}

/**
 * Trace the zero contour of a grid field (negative = inside) into closed
 * loops, in grid coordinates. Inside is kept on the left of travel, so outer
 * outlines come out with positive signed area in y-down space.
 */
function marchingSquares(f: Float32Array, nx: number, ny: number): [number, number][][] {
  const v = (i: number, j: number) => f[j * nx + i];
  // Edge ids: horizontal edge (i,j)-(i+1,j) = 2*(j*nx+i); vertical (i,j)-(i,j+1) = 2*(j*nx+i)+1.
  const hEdge = (i: number, j: number) => 2 * (j * nx + i);
  const vEdge = (i: number, j: number) => 2 * (j * nx + i) + 1;
  const point = (e: number): [number, number] => {
    const c = e >> 1;
    const i = c % nx;
    const j = (c - i) / nx;
    if (e & 1) {
      const a = v(i, j);
      const b = v(i, j + 1);
      return [i, j + a / (a - b)];
    }
    const a = v(i, j);
    const b = v(i + 1, j);
    return [i + a / (a - b), j];
  };
  const next = new Map<number, number>();
  // The field has a margin around the members, so the contour never touches the grid edge.
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const tl = v(i, j) < 0;
      const tr = v(i + 1, j) < 0;
      const br = v(i + 1, j + 1) < 0;
      const bl = v(i, j + 1) < 0;
      const code = (tl ? 8 : 0) | (tr ? 4 : 0) | (br ? 2 : 0) | (bl ? 1 : 0);
      if (code === 0 || code === 15) continue;
      const T = hEdge(i, j);
      const B = hEdge(i, j + 1);
      const L = vEdge(i, j);
      const R = vEdge(i + 1, j);
      const seg = (a: number, b: number) => next.set(a, b);
      // Segments go so that inside is on the left (y down).
      switch (code) {
        case 1: seg(B, L); break;
        case 2: seg(R, B); break;
        case 3: seg(R, L); break;
        case 4: seg(T, R); break;
        case 5: {
          const center = (v(i, j) + v(i + 1, j) + v(i + 1, j + 1) + v(i, j + 1)) / 4;
          if (center < 0) { seg(T, L); seg(B, R); } else { seg(T, R); seg(B, L); }
          break;
        }
        case 6: seg(T, B); break;
        case 7: seg(T, L); break;
        case 8: seg(L, T); break;
        case 9: seg(B, T); break;
        case 10: {
          const center = (v(i, j) + v(i + 1, j) + v(i + 1, j + 1) + v(i, j + 1)) / 4;
          if (center < 0) { seg(L, B); seg(R, T); } else { seg(L, T); seg(R, B); }
          break;
        }
        case 11: seg(R, T); break;
        case 12: seg(L, R); break;
        case 13: seg(B, R); break;
        case 14: seg(L, B); break;
      }
    }
  }
  const loops: [number, number][][] = [];
  const seen = new Set<number>();
  for (const start of next.keys()) {
    if (seen.has(start)) continue;
    const loop: [number, number][] = [];
    let e: number | undefined = start;
    while (e !== undefined && !seen.has(e)) {
      seen.add(e);
      loop.push(point(e));
      e = next.get(e);
    }
    if (loop.length >= 3) loops.push(loop);
  }
  return loops;
}
