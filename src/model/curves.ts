/**
 * Geometry for arrows (bound connectors) and pen paths (cubic béziers).
 * Pure functions over the board data so the MCP server can reuse them.
 */
import type { ArrowEnd, ArrowItem, Id, Item, PathItem, PathNode, Vec2 } from './types';
import { boundsOfPoints, type Rect } from './geometry';

// ---------------------------------------------------------------- vectors

export const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
export const mul = (a: Vec2, k: number): Vec2 => ({ x: a.x * k, y: a.y * k });
export const len = (a: Vec2) => Math.hypot(a.x, a.y);
export const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
export const isZero = (a: Vec2) => Math.abs(a.x) < 1e-6 && Math.abs(a.y) < 1e-6;

export function distToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const d = sub(b, a);
  const l2 = d.x * d.x + d.y * d.y;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * d.x + (p.y - a.y) * d.y) / l2)) : 0;
  return len(sub(p, add(a, mul(d, t))));
}

export function distToPolyline(p: Vec2, pts: Vec2[]): number {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) best = Math.min(best, distToSegment(p, pts[i - 1], pts[i]));
  return best;
}

// ---------------------------------------------------------------- arrows

/** Items an arrow end can attach to. */
export const canBind = (it: Item | undefined): it is Exclude<Item, ArrowItem> => !!it && it.type !== 'arrow';

const center = (it: Item): Vec2 => ({ x: it.x + it.w / 2, y: it.y + it.h / 2 });

/** Point where the ray from the item's center toward `toward` leaves its outline, pushed out by `gap`. */
function exitPoint(it: Item, toward: Vec2, gap: number): Vec2 {
  const c = center(it);
  const cos = Math.cos(-it.rotation);
  const sin = Math.sin(-it.rotation);
  const dw = sub(toward, c);
  const d = { x: dw.x * cos - dw.y * sin, y: dw.x * sin + dw.y * cos }; // local direction
  const L = len(d);
  if (L < 1e-6) return c;
  const u = mul(d, 1 / L);
  const hw = it.w / 2;
  const hh = it.h / 2;
  let t: number;
  if (it.type === 'shape' && it.shape === 'ellipse') {
    t = 1 / Math.sqrt((u.x * u.x) / (hw * hw) + (u.y * u.y) / (hh * hh));
  } else {
    const tx = Math.abs(u.x) > 1e-9 ? hw / Math.abs(u.x) : Infinity;
    const ty = Math.abs(u.y) > 1e-9 ? hh / Math.abs(u.y) : Infinity;
    t = Math.min(tx, ty);
  }
  t = Math.min(t + gap, L); // never past the other end
  const lp = mul(u, t);
  const c2 = Math.cos(it.rotation);
  const s2 = Math.sin(it.rotation);
  return { x: c.x + lp.x * c2 - lp.y * s2, y: c.y + lp.x * s2 + lp.y * c2 };
}

/** Quadratic control point so the curve's midpoint sits `bend` away from the chord's midpoint. */
export function arrowControl(a: Vec2, b: Vec2, bend: number): Vec2 {
  const m = lerp(a, b, 0.5);
  const d = sub(b, a);
  const L = len(d) || 1;
  const n = { x: -d.y / L, y: d.x / L };
  return add(m, mul(n, bend * 2));
}

export function quadAt(a: Vec2, c: Vec2, b: Vec2, t: number): Vec2 {
  const u = 1 - t;
  return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y };
}

/** World end points of an arrow, following bound items. */
export function resolveArrowEnds(arrow: ArrowItem, items: Record<Id, Item>): { a: Vec2; b: Vec2 } {
  const sItem = arrow.start.itemId ? items[arrow.start.itemId] : undefined;
  const eItem = arrow.end.itemId ? items[arrow.end.itemId] : undefined;
  let a = { x: arrow.x + arrow.start.point.x, y: arrow.y + arrow.start.point.y };
  let b = { x: arrow.x + arrow.end.point.x, y: arrow.y + arrow.end.point.y };
  const ca = canBind(sItem) ? center(sItem) : a;
  const cb = canBind(eItem) ? center(eItem) : b;
  const gap = 6 + arrow.strokeWidth;
  const via = arrowViaWorld(arrow);
  if (via.length) {
    // Ends leave their items toward the nearest extra point.
    if (canBind(sItem)) a = exitPoint(sItem, via[0], gap);
    if (canBind(eItem)) b = exitPoint(eItem, via[via.length - 1], gap);
    return { a, b };
  }
  const ctrl = arrowControl(ca, cb, arrow.bend);
  const aim = (other: Vec2) => (arrow.bend ? ctrl : other);
  if (canBind(sItem)) a = exitPoint(sItem, aim(cb), gap);
  if (canBind(eItem)) b = exitPoint(eItem, aim(ca), gap);
  return { a, b };
}

/** An arrow's extra points in world space. */
export function arrowViaWorld(arrow: ArrowItem): Vec2[] {
  return (arrow.via ?? []).map((v) => ({ x: arrow.x + v.x, y: arrow.y + v.y }));
}

/**
 * How many straight pieces to cut a curved span of about `length` world units
 * into. Enough that the facets stay invisible when zoomed far in: pieces are
 * at most ~6 units long, with a floor for short, tight curves.
 */
export function curveSteps(length: number): number {
  return Math.max(24, Math.min(240, Math.ceil(length / 6)));
}

/**
 * Smooth curve through every point (centripetal Catmull-Rom, which does not
 * overshoot or loop when the points are unevenly spaced). Each span is cut
 * finely enough for its length; pass `steps` to force a count.
 */
export function catmullRom(pts: Vec2[], steps?: number): Vec2[] {
  if (pts.length < 3) return pts;
  const out: Vec2[] = [pts[0]];
  const knot = (p: Vec2, q: Vec2) => Math.max(1e-6, Math.sqrt(len(sub(q, p))));
  const mix = (p: Vec2, q: Vec2, ta: number, tb: number, t: number): Vec2 => {
    const k = (t - ta) / (tb - ta);
    return { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k };
  };
  for (let i = 0; i + 1 < pts.length; i++) {
    const p1 = pts[i];
    const p2 = pts[i + 1];
    if (len(sub(p2, p1)) < 1e-9) continue;
    // Mirror the neighbour at the open ends so the curve leaves them naturally.
    const p0 = i > 0 ? pts[i - 1] : sub(mul(p1, 2), p2);
    const p3 = i + 2 < pts.length ? pts[i + 2] : sub(mul(p2, 2), p1);
    const t0 = 0;
    const t1 = t0 + knot(p0, p1);
    const t2 = t1 + knot(p1, p2);
    const t3 = t2 + knot(p2, p3);
    const n = steps ?? curveSteps(len(sub(p2, p1)) * 1.3);
    for (let k = 1; k <= n; k++) {
      const t = t1 + ((t2 - t1) * k) / n;
      const a1 = mix(p0, p1, t0, t1, t);
      const a2 = mix(p1, p2, t1, t2, t);
      const a3 = mix(p2, p3, t2, t3, t);
      const b1 = mix(a1, a2, t0, t2, t);
      const b2 = mix(a2, a3, t1, t3, t);
      out.push(k === n ? p2 : mix(b1, b2, t1, t2, t));
    }
  }
  return out;
}

/**
 * The line an arrow draws, from `a` to `b` through its extra points (offset by
 * `origin`: the arrow's x, y for world space, zero for its local space).
 * Every caller gets the same points, so the stroke, its selection outline and
 * hit testing always agree.
 */
export function arrowPoints(arrow: ArrowItem, a: Vec2, b: Vec2, origin: Vec2 = { x: arrow.x, y: arrow.y }): Vec2[] {
  const via = arrow.via ?? [];
  if (!via.length) return arrowPolyline(a, b, arrow.bend);
  const ctrl = [a, ...via.map((v) => add(v, origin)), b];
  return arrow.curved ? catmullRom(ctrl) : ctrl;
}

/** Point a fraction `t` of the way along a polyline, by length. */
export function pointAlong(pts: Vec2[], t: number): Vec2 {
  if (pts.length === 1) return pts[0];
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += len(sub(pts[i], pts[i - 1]));
  let left = total * t;
  for (let i = 1; i < pts.length; i++) {
    const l = len(sub(pts[i], pts[i - 1]));
    if (left <= l || i === pts.length - 1) return lerp(pts[i - 1], pts[i], l ? Math.min(1, left / l) : 0);
    left -= l;
  }
  return pts[pts.length - 1];
}

/** Polyline through the arrow's curve, in world space. */
export function arrowPolyline(a: Vec2, b: Vec2, bend: number, steps?: number): Vec2[] {
  if (!bend) return [a, b];
  const c = arrowControl(a, b, bend);
  steps ??= curveSteps(len(sub(c, a)) + len(sub(b, c)));
  return Array.from({ length: steps + 1 }, (_, i) => quadAt(a, c, b, i / steps));
}

/** Rebuild the arrow's frame and cached points from world end points. */
export function arrowFromEnds(arrow: ArrowItem, a: Vec2, b: Vec2, ends: { start?: ArrowEnd; end?: ArrowEnd } = {}): ArrowItem {
  const pad = 2;
  // Extra points keep their world position while the frame moves around them.
  const via = arrowViaWorld(arrow);
  const box = boundsOfPoints(arrowPoints(arrow, a, b));
  const x = box.x - pad;
  const y = box.y - pad;
  return {
    ...arrow,
    ...(arrow.via ? { via: via.map((v) => ({ x: v.x - x, y: v.y - y })) } : {}),
    x,
    y,
    w: box.w + pad * 2,
    h: box.h + pad * 2,
    rotation: 0,
    start: { ...(ends.start ?? arrow.start), point: { x: a.x - x, y: a.y - y } },
    end: { ...(ends.end ?? arrow.end), point: { x: b.x - x, y: b.y - y } },
  };
}

/** Recompute every arrow attached to an item that changed (or the arrow itself). */
export function syncArrows(items: Record<Id, Item>, prev: Record<Id, Item>): Record<Id, Item> {
  let out: Record<Id, Item> | null = null;
  for (const id in items) {
    const ar = items[id];
    if (ar.type !== 'arrow') continue;
    const sId = ar.start.itemId;
    const eId = ar.end.itemId;
    if (!sId && !eId) continue;
    const touched =
      ar !== prev[id] || (sId && items[sId] !== prev[sId]) || (eId && items[eId] !== prev[eId]);
    if (!touched) continue;
    const start = sId && !canBind(items[sId]) ? { point: ar.start.point } : ar.start;
    const end = eId && !canBind(items[eId]) ? { point: ar.end.point } : ar.end;
    const base = { ...ar, start, end };
    const { a, b } = resolveArrowEnds(base, items);
    const next = arrowFromEnds(base, a, b);
    if (
      next.x !== ar.x ||
      next.y !== ar.y ||
      next.w !== ar.w ||
      next.h !== ar.h ||
      next.start.point.x !== ar.start.point.x ||
      next.start.point.y !== ar.start.point.y ||
      next.end.point.x !== ar.end.point.x ||
      next.end.point.y !== ar.end.point.y ||
      start !== ar.start ||
      end !== ar.end
    ) {
      out ??= { ...items };
      out[id] = next;
    }
  }
  return out ?? items;
}

// ---------------------------------------------------------------- paths

/** World-space cubic segments [p0, c1, c2, p1] of a path. */
export function pathSegments(path: Pick<PathItem, 'nodes' | 'closed'>, origin: Vec2 = { x: 0, y: 0 }): [Vec2, Vec2, Vec2, Vec2][] {
  const n = path.nodes;
  const segs: [Vec2, Vec2, Vec2, Vec2][] = [];
  const P = (k: PathNode) => add(origin, k.point);
  const count = path.closed ? n.length : n.length - 1;
  for (let i = 0; i < count; i++) {
    const a = n[i];
    const b = n[(i + 1) % n.length];
    segs.push([P(a), add(P(a), a.handleOut), add(P(b), b.handleIn), P(b)]);
  }
  return segs;
}

export function cubicAt(s: [Vec2, Vec2, Vec2, Vec2], t: number): Vec2 {
  const u = 1 - t;
  const [p0, p1, p2, p3] = s;
  return {
    x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
    y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
  };
}

export function pathPolyline(path: Pick<PathItem, 'nodes' | 'closed'>, origin?: Vec2, steps = 20): Vec2[] {
  const segs = pathSegments(path, origin);
  if (!segs.length) return path.nodes.map((n) => add(origin ?? { x: 0, y: 0 }, n.point));
  const pts: Vec2[] = [segs[0][0]];
  for (const s of segs) {
    const straight = isZero(sub(s[1], s[0])) && isZero(sub(s[2], s[3]));
    if (straight) pts.push(s[3]);
    else for (let i = 1; i <= steps; i++) pts.push(cubicAt(s, i / steps));
  }
  return pts;
}

/** Split a cubic at t (de Casteljau). Returns the new middle node and the trimmed handles. */
export function splitCubic(s: [Vec2, Vec2, Vec2, Vec2], t: number) {
  const [p0, p1, p2, p3] = s;
  const a = lerp(p0, p1, t);
  const b = lerp(p1, p2, t);
  const c = lerp(p2, p3, t);
  const d = lerp(a, b, t);
  const e = lerp(b, c, t);
  const m = lerp(d, e, t);
  return { aOut: sub(a, p0), mIn: sub(d, m), m, mOut: sub(e, m), bIn: sub(c, p3) };
}

/**
 * Make the path's points relative to a tight frame again after editing.
 * `nodesWorld` are node points in world space; rotation is baked in by the caller.
 */
export function pathFromWorld(path: PathItem, nodesWorld: PathNode[]): PathItem {
  const pad = Math.max(1, path.strokeWidth / 2);
  const tmp = { nodes: nodesWorld, closed: path.closed };
  const box: Rect = nodesWorld.length ? boundsOfPoints(pathPolyline(tmp)) : { x: path.x, y: path.y, w: 1, h: 1 };
  const x = box.x - pad;
  const y = box.y - pad;
  return {
    ...path,
    x,
    y,
    w: Math.max(1, box.w + pad * 2),
    h: Math.max(1, box.h + pad * 2),
    rotation: 0,
    nodes: nodesWorld.map((n) => ({ ...n, point: { x: n.point.x - x, y: n.point.y - y } })),
  };
}

/** Node points in world space, with the item's rotation applied. */
export function pathNodesWorld(path: PathItem): PathNode[] {
  const c = { x: path.w / 2, y: path.h / 2 };
  const cos = Math.cos(path.rotation);
  const sin = Math.sin(path.rotation);
  const rot = (v: Vec2) => ({ x: v.x * cos - v.y * sin, y: v.x * sin + v.y * cos });
  return path.nodes.map((n) => {
    const p = add(rot(sub(n.point, c)), add(c, { x: path.x, y: path.y }));
    return { ...n, point: p, handleIn: rot(n.handleIn), handleOut: rot(n.handleOut) };
  });
}

/** Smooth handles for a node from its neighbors (Catmull-Rom style). */
export function autoHandles(prev: Vec2 | null, p: Vec2, next: Vec2 | null): { handleIn: Vec2; handleOut: Vec2 } {
  if (!prev && !next) return { handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 } };
  const a = prev ?? p;
  const b = next ?? p;
  const dir = sub(b, a);
  const L = len(dir) || 1;
  const u = mul(dir, 1 / L);
  const lin = prev ? len(sub(p, prev)) / 3 : 0;
  const lout = next ? len(sub(next, p)) / 3 : 0;
  return { handleIn: mul(u, -lin), handleOut: mul(u, lout) };
}

/** Change how many points a path has while keeping its shape as close as possible. */
export function resamplePathNodes(path: PathItem, target: number, newId: () => string): PathNode[] {
  let nodes = path.nodes.map((n) => ({ ...n }));
  const min = path.closed ? 3 : 2;
  target = Math.max(min, Math.min(200, Math.round(target)));
  // Add: split the longest segment in half.
  while (nodes.length < target) {
    const segs = pathSegments({ nodes, closed: path.closed });
    let bi = 0;
    let bl = -1;
    segs.forEach((s, i) => {
      const l = len(sub(s[3], s[0])) + len(sub(s[1], s[0])) + len(sub(s[2], s[3]));
      if (l > bl) {
        bl = l;
        bi = i;
      }
    });
    const sp = splitCubic(segs[bi], 0.5);
    const ai = bi;
    const bIdx = (bi + 1) % nodes.length;
    const curved = !isZero(sp.mIn) || !isZero(sp.mOut);
    const isStraight = isZero(nodes[ai].handleOut) && isZero(nodes[bIdx].handleIn);
    nodes[ai] = { ...nodes[ai], handleOut: isStraight ? nodes[ai].handleOut : sp.aOut };
    nodes[bIdx] = { ...nodes[bIdx], handleIn: isStraight ? nodes[bIdx].handleIn : sp.bIn };
    const mid: PathNode = {
      id: newId(),
      point: sp.m,
      handleIn: isStraight ? { x: 0, y: 0 } : sp.mIn,
      handleOut: isStraight ? { x: 0, y: 0 } : sp.mOut,
      kind: curved && !isStraight ? 'smooth' : 'corner',
    };
    nodes.splice(bi + 1, 0, mid);
  }
  // Remove: drop the node whose removal moves the outline least.
  while (nodes.length > target) {
    let bi = -1;
    let best = Infinity;
    const lo = path.closed ? 0 : 1;
    const hi = path.closed ? nodes.length : nodes.length - 1;
    for (let i = lo; i < hi; i++) {
      const prev = nodes[(i - 1 + nodes.length) % nodes.length].point;
      const next = nodes[(i + 1) % nodes.length].point;
      const d = distToSegment(nodes[i].point, prev, next);
      if (d < best) {
        best = d;
        bi = i;
      }
    }
    if (bi < 0) break;
    nodes.splice(bi, 1);
  }
  return nodes;
}
