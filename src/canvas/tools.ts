/**
 * Step 2 tools: arrows that snap item to item, freehand strokes, pen paths
 * and point editing. Each pointer gesture is a small object with move/up.
 */
import type { ArrowEnd, ArrowItem, Id, Item, PathItem, PathNode, ShapeItem, StrokeItem, Vec2 } from '../model/types';
import { hitItem } from '../model/geometry';
import { createShape, dragFrame, newId, shapePolygon } from '../model/factory';
import {
  add,
  arrowControl,
  arrowFromEnds,
  arrowPoints,
  arrowViaWorld,
  autoHandles,
  canBind,
  cubicAt,
  distToPolyline,
  isZero,
  len,
  lerp,
  mul,
  pathFromWorld,
  pathNodesWorld,
  pathPolyline,
  pathSegments,
  pointAlong,
  quadAt,
  resolveArrowEnds,
  splitCubic,
  sub,
} from '../model/curves';
import { actions, checkpoint, editor } from '../store/store';
import { CLICK_SHAPE_SIDE, toolPrefs } from '../store/toolPrefs';
import { forZoom, newItemScale } from './scale';
import { createStore, useStore } from 'zustand';

export interface ToolGesture {
  /** `samples` holds every pointer position the browser coalesced into this event, in world space. */
  move(p: Vec2, e: PointerEvent, samples?: { p: Vec2; e: PointerEvent }[]): void;
  up(p: Vec2, e: PointerEvent): void;
  /** Abandon the gesture (e.g. a second finger turned it into a pinch). */
  cancel?(): void;
}

const st = () => editor.getState();
const zoom = () => st().camera.zoom;
const ZERO: Vec2 = { x: 0, y: 0 };

// ---------------------------------------------------------------- hit testing

/** World point -> item-local point (frame top-left origin, rotation removed). */
export function toItemLocal(it: Item, p: Vec2): Vec2 {
  const c = { x: it.x + it.w / 2, y: it.y + it.h / 2 };
  const cos = Math.cos(-it.rotation);
  const sin = Math.sin(-it.rotation);
  const d = sub(p, c);
  return { x: d.x * cos - d.y * sin + it.w / 2, y: d.x * sin + d.y * cos + it.h / 2 };
}

function pointInPolygon(p: Vec2, poly: Vec2[]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Precise hit test for every item type. `tol` is in world units. */
export function hitTestItem(it: Item, p: Vec2, tol: number): boolean {
  switch (it.type) {
    case 'arrow': {
      const pts = arrowPoints(
        it,
        { x: it.x + it.start.point.x, y: it.y + it.start.point.y },
        { x: it.x + it.end.point.x, y: it.y + it.end.point.y },
      );
      return distToPolyline(p, pts) <= it.strokeWidth / 2 + tol;
    }
    case 'stroke': {
      if (!hitItem(it, p, tol + it.strokeWidth)) return false;
      const l = toItemLocal(it, p);
      const pts = it.points.map(([x, y]) => ({ x, y }));
      return pts.length === 1 ? len(sub(l, pts[0])) <= it.strokeWidth / 2 + tol : distToPolyline(l, pts) <= it.strokeWidth / 2 + tol;
    }
    case 'path': {
      if (!hitItem(it, p, tol + it.strokeWidth)) return false;
      const l = toItemLocal(it, p);
      const pts = pathPolyline(it);
      if (it.closed && it.fill !== 'transparent' && pointInPolygon(l, pts)) return true;
      return distToPolyline(l, pts) <= it.strokeWidth / 2 + tol;
    }
    case 'shape': {
      if (!hitItem(it, p, tol)) return false;
      const l = toItemLocal(it, p);
      if (it.shape === 'ellipse') {
        const rx = it.w / 2 + tol;
        const ry = it.h / 2 + tol;
        return ((l.x - it.w / 2) / rx) ** 2 + ((l.y - it.h / 2) / ry) ** 2 <= 1;
      }
      const poly = shapePolygon(it.shape, it.w, it.h);
      return !poly || pointInPolygon(l, poly) || distToPolyline(l, [...poly, poly[0]]) <= it.strokeWidth / 2 + tol;
    }
    default:
      return hitItem(it, p, tol);
  }
}

/** Top-most item an arrow end can attach to under `p`. */
export function bindTargetAt(p: Vec2, exclude: Set<Id>): Item | null {
  const { board } = st();
  const tol = 4 / zoom();
  for (let i = board.order.length - 1; i >= 0; i--) {
    const it = board.items[board.order[i]];
    if (!it || exclude.has(it.id) || !canBind(it)) continue;
    if (hitItem(it, p, tol)) return it;
  }
  return null;
}

// ---------------------------------------------------------------- scaling

/** Scale stroke / path geometry along with a frame resize. */
export function scaleGeometry(orig: Item, next: Partial<Item>): Partial<Item> {
  if (orig.type !== 'stroke' && orig.type !== 'path') return next;
  const kx = (next.w ?? orig.w) / (orig.w || 1);
  const ky = (next.h ?? orig.h) / (orig.h || 1);
  if (orig.type === 'stroke')
    return { ...next, points: orig.points.map(([x, y, pr]) => [x * kx, y * ky, pr] as [number, number, number]) } as Partial<StrokeItem>;
  const sc = (v: Vec2) => ({ x: v.x * kx, y: v.y * ky });
  return { ...next, nodes: orig.nodes.map((n) => ({ ...n, point: sc(n.point), handleIn: sc(n.handleIn), handleOut: sc(n.handleOut) })) } as Partial<PathItem>;
}

// ---------------------------------------------------------------- arrows

/** Set one end of an arrow (bound to `target` or free at `p`) and rebuild it. */
function setArrowEnd(arrow: ArrowItem, which: 'start' | 'end', target: Item | null, p: Vec2): ArrowItem {
  const end: ArrowEnd = target ? { itemId: target.id, anchor: { x: 0.5, y: 0.5 }, point: ZERO } : { point: ZERO };
  // Free ends keep their world position in `point` (relative to the current frame).
  if (!target) end.point = { x: p.x - arrow.x, y: p.y - arrow.y };
  const next = { ...arrow, [which]: end } as ArrowItem;
  const { a, b } = resolveArrowEnds(next, st().board.items);
  return arrowFromEnds(next, a, b);
}

function snapAngle(from: Vec2, p: Vec2): Vec2 {
  const step = Math.PI / 12;
  const ang = Math.round(Math.atan2(p.y - from.y, p.x - from.x) / step) * step;
  const L = len(sub(p, from));
  return { x: from.x + Math.cos(ang) * L, y: from.y + Math.sin(ang) * L };
}

export interface OverlayHints {
  bindTargetId: Id | null;
}
export const hints: OverlayHints = { bindTargetId: null };

/** Arrow tool: press on an item (or empty space) and drag to another item. */
export function startArrow(p: Vec2): ToolGesture {
  const prefs = toolPrefs.getState();
  const startTarget = bindTargetAt(p, new Set());
  const now = Date.now();
  let arrow: ArrowItem = {
    id: newId(),
    type: 'arrow',
    x: p.x,
    y: p.y,
    w: 1,
    h: 1,
    rotation: 0,
    opacity: 1,
    locked: false,
    title: '',
    description: '',
    sources: [],
    tags: [],
    territoryIds: [],
    createdAt: now,
    updatedAt: now,
    start: startTarget ? { itemId: startTarget.id, anchor: { x: 0.5, y: 0.5 }, point: ZERO } : { point: ZERO },
    end: { point: ZERO },
    bend: 0,
    strokeWidth: forZoom(prefs.arrowWidth, zoom()),
    ...(newItemScale(zoom()) !== 1 ? { scale: newItemScale(zoom()) } : {}),
    color: prefs.arrowColor,
    dash: prefs.arrowDash,
    startHead: prefs.arrowHeads === 'both' ? 'arrow' : 'none',
    endHead: prefs.arrowHeads === 'line' ? 'none' : 'arrow',
    label: '',
  };
  let added = false;
  const startPoint = p;
  return {
    move(q, e) {
      const exclude = new Set<Id>(startTarget ? [startTarget.id] : []);
      const target = bindTargetAt(q, exclude);
      hints.bindTargetId = target?.id ?? null;
      if (!added) {
        if (len(sub(q, startPoint)) * zoom() < 6) return;
        added = true;
        arrow = { ...arrow, x: startPoint.x, y: startPoint.y };
        actions.addItems([arrow], { select: false });
      }
      const from = startTarget ? { x: startTarget.x + startTarget.w / 2, y: startTarget.y + startTarget.h / 2 } : startPoint;
      const pt = e.shiftKey && !target ? snapAngle(from, q) : q;
      let next = setArrowEnd(arrow, 'end', target, pt);
      if (prefs.arrowCurved && !next.bend) {
        const { a, b } = resolveArrowEnds(next, st().board.items);
        next = arrowFromEnds({ ...next, bend: len(sub(b, a)) * 0.2 }, a, b);
      }
      arrow = next;
      actions.updateItems([arrow.id], arrow, { history: false });
    },
    up() {
      hints.bindTargetId = null;
      if (!added) return;
      actions.select([arrow.id]);
      actions.setTool('select');
    },
  };
}

/**
 * Shape tool: press and drag to draw the chosen shape; the drag sets its size.
 * Shift keeps equal sides, Alt draws from the centre. A plain click drops a
 * default-size shape centred on the click.
 */
export function startShape(p: Vec2): ToolGesture {
  const prefs = toolPrefs.getState();
  const k = newItemScale(zoom());
  const scaled = (s: ShapeItem): ShapeItem => ({ ...s, strokeWidth: s.strokeWidth * k, radius: s.radius * k });
  const style = { fill: prefs.shapeFill, stroke: prefs.shapeStroke };
  let shape: ShapeItem | null = null;
  const frameFor = (q: Vec2, e: { shiftKey: boolean; altKey: boolean }) => dragFrame(p, q, { square: e.shiftKey, fromCenter: e.altKey });
  const finish = (id: Id) => {
    actions.select([id]);
    actions.setTool('select');
  };
  return {
    move(q, e) {
      if (!shape) {
        if (len(sub(q, p)) * zoom() < 4) return;
        shape = scaled(createShape(frameFor(q, e), prefs.shapeKind, style));
        actions.addItems([shape], { select: false });
        return;
      }
      const f = frameFor(q, e);
      const min = 1 / zoom();
      actions.updateItems([shape.id], { ...f, w: Math.max(min, f.w), h: Math.max(min, f.h) }, { history: false });
    },
    up(q, e) {
      if (shape) return finish(shape.id);
      // A click without a drag: a default-size shape centred on the click.
      const side = CLICK_SHAPE_SIDE * k;
      const made = scaled(createShape({ x: q.x - side / 2, y: q.y - side / 2, w: side, h: side }, prefs.shapeKind, style));
      actions.addItems([made], { select: false });
      void e;
      finish(made.id);
    },
    cancel() {
      if (shape) actions.deleteItems([shape.id]);
    },
  };
}

/** Drag an arrow's end: snaps to items under the pointer, or floats free. */
export function startEndpointDrag(arrow: ArrowItem, which: 'start' | 'end'): ToolGesture {
  let started = false;
  const otherId = (which === 'start' ? arrow.end : arrow.start).itemId;
  return {
    move(p, e) {
      if (!started) {
        started = true;
        checkpoint();
      }
      const cur = st().board.items[arrow.id] as ArrowItem;
      if (!cur) return;
      const target = bindTargetAt(p, new Set(otherId ? [otherId] : []));
      hints.bindTargetId = target?.id ?? null;
      const other = which === 'start' ? { x: cur.x + cur.end.point.x, y: cur.y + cur.end.point.y } : { x: cur.x + cur.start.point.x, y: cur.y + cur.start.point.y };
      const pt = e.shiftKey && !target ? snapAngle(other, p) : p;
      actions.updateItems([arrow.id], setArrowEnd(cur, which, target, pt), { history: false });
    },
    up() {
      hints.bindTargetId = null;
    },
  };
}

/** World position of an arrow's middle (on the line): its label and bend handle sit here. */
export function arrowMidHandle(arrow: ArrowItem): Vec2 {
  const a = { x: arrow.x + arrow.start.point.x, y: arrow.y + arrow.start.point.y };
  const b = { x: arrow.x + arrow.end.point.x, y: arrow.y + arrow.end.point.y };
  if (arrow.via?.length) return pointAlong(arrowPoints(arrow, a, b), 0.5);
  return arrow.bend ? quadAt(a, arrowControl(a, b, arrow.bend), b, 0.5) : lerp(a, b, 0.5);
}

// ---------------------------------------------------------------- line points

/**
 * Point editing on a line or arrow: which one is in "Edit points" mode and
 * which of its extra points is selected (index into `via`).
 */
export const lineEdit = createStore<{ id: Id | null; index: number | null }>(() => ({ id: null, index: null }));
export const useLineEdit = <T>(sel: (s: { id: Id | null; index: number | null }) => T) => useStore(lineEdit, sel);
export const setLineEdit = (id: Id | null) => lineEdit.setState({ id, index: null });

/** World control polygon: start, extra points, end. */
export function arrowControlPoints(arrow: ArrowItem): Vec2[] {
  const a = { x: arrow.x + arrow.start.point.x, y: arrow.y + arrow.start.point.y };
  const b = { x: arrow.x + arrow.end.point.x, y: arrow.y + arrow.end.point.y };
  return [a, ...arrowViaWorld(arrow), b];
}

/** Where a new point can be dragged out of each segment (between control points). */
export function arrowInsertHandles(arrow: ArrowItem): Vec2[] {
  const ctrl = arrowControlPoints(arrow);
  if (!arrow.via?.length && arrow.bend) return [arrowMidHandle(arrow)];
  return ctrl.slice(1).map((q, i) => lerp(ctrl[i], q, 0.5));
}

/** Rebuild an arrow from new world extra points (ends re-aim at them). */
function withVia(arrow: ArrowItem, worldVia: Vec2[], extra: Partial<ArrowItem> = {}): ArrowItem {
  const next = { ...arrow, ...extra, via: worldVia.map((v) => ({ x: v.x - arrow.x, y: v.y - arrow.y })) } as ArrowItem;
  if (!worldVia.length) delete next.via;
  const { a, b } = resolveArrowEnds(next, st().board.items);
  return arrowFromEnds(next, a, b);
}

/** Insert a point into segment `seg` (0 = after the start) at world `p`. */
export function insertArrowPoint(arrow: ArrowItem, seg: number, p: Vec2): ArrowItem {
  const via = arrowViaWorld(arrow);
  // A curved line without points keeps its look: it becomes a smooth curve through the new point.
  const extra: Partial<ArrowItem> = !via.length && arrow.bend ? { bend: 0, curved: true } : {};
  via.splice(Math.max(0, Math.min(seg, via.length)), 0, { x: Math.round(p.x), y: Math.round(p.y) });
  return withVia(arrow, via, extra);
}

/** Segment of the control polygon nearest to `p`. */
export function nearestArrowSegment(arrow: ArrowItem, p: Vec2): number {
  const ctrl = arrowControlPoints(arrow);
  let best = 0;
  let bd = Infinity;
  for (let i = 1; i < ctrl.length; i++) {
    const d = distToPolyline(p, [ctrl[i - 1], ctrl[i]]);
    if (d < bd) {
      bd = d;
      best = i - 1;
    }
  }
  return best;
}

export function deleteArrowPoint(arrow: ArrowItem, index: number) {
  const via = arrowViaWorld(arrow);
  if (index < 0 || index >= via.length) return;
  via.splice(index, 1);
  actions.updateItems([arrow.id], withVia(arrow, via));
  lineEdit.setState({ index: null });
}

export function clearArrowPoints(arrow: ArrowItem) {
  actions.updateItems([arrow.id], withVia(arrow, []));
  lineEdit.setState({ index: null });
}

/** Add a point in the middle of the longest segment (the inspector's "Add point"). */
export function addArrowPoint(arrow: ArrowItem) {
  const ctrl = arrowControlPoints(arrow);
  let seg = 0;
  for (let i = 1; i < ctrl.length; i++) if (len(sub(ctrl[i], ctrl[i - 1])) > len(sub(ctrl[seg + 1], ctrl[seg]))) seg = i - 1;
  const at = !arrow.via?.length && arrow.bend ? arrowMidHandle(arrow) : lerp(ctrl[seg], ctrl[seg + 1], 0.5);
  actions.updateItems([arrow.id], insertArrowPoint(arrow, seg, at));
  lineEdit.setState({ index: seg });
}

/** Drag one of an arrow's points. Shift keeps it at 15° steps from the previous point. */
export function startArrowPointDrag(arrow: ArrowItem, index: number, started = false): ToolGesture {
  lineEdit.setState({ index });
  return {
    move(p, e) {
      if (!started) {
        started = true;
        checkpoint();
      }
      const cur = st().board.items[arrow.id] as ArrowItem | undefined;
      if (!cur || cur.type !== 'arrow') return;
      const via = arrowViaWorld(cur);
      if (!via[index]) return;
      const prev = arrowControlPoints(cur)[index];
      const q = e.shiftKey ? snapAngle(prev, p) : p;
      via[index] = { x: Math.round(q.x), y: Math.round(q.y) };
      actions.updateItems([cur.id], withVia(cur, via), { history: false });
    },
    up() {},
  };
}

/** Pull a new point out of segment `seg` and keep dragging it. */
export function startArrowPointInsert(arrow: ArrowItem, seg: number, p: Vec2): ToolGesture {
  checkpoint();
  actions.updateItems([arrow.id], insertArrowPoint(arrow, seg, p), { history: false });
  const drag = startArrowPointDrag(st().board.items[arrow.id] as ArrowItem, seg, true);
  return { move: (q, e) => drag.move(q, e), up: (q, e) => drag.up(q, e) };
}

/** Drag the middle handle to bend the arrow into a curve. */
export function startBendDrag(arrow: ArrowItem): ToolGesture {
  let started = false;
  return {
    move(p, e) {
      if (!started) {
        started = true;
        checkpoint();
      }
      const cur = st().board.items[arrow.id] as ArrowItem;
      const a = { x: cur.x + cur.start.point.x, y: cur.y + cur.start.point.y };
      const b = { x: cur.x + cur.end.point.x, y: cur.y + cur.end.point.y };
      const d = sub(b, a);
      const L = len(d) || 1;
      const n = { x: -d.y / L, y: d.x / L };
      let bend = (p.x - (a.x + b.x) / 2) * n.x + (p.y - (a.y + b.y) / 2) * n.y;
      if (Math.abs(bend) * zoom() < 8 || e.shiftKey) bend = e.shiftKey ? Math.round(bend / 20) * 20 : 0;
      const next = { ...cur, bend: Math.round(bend) };
      const ends = resolveArrowEnds(next, st().board.items);
      actions.updateItems([cur.id], arrowFromEnds(next, ends.a, ends.b), { history: false });
    },
    up() {},
  };
}

// ---------------------------------------------------------------- freehand

export function startStroke(p: Vec2, e: PointerEvent): ToolGesture {
  const prefs = toolPrefs.getState();
  const pressure = (ev: PointerEvent) => (ev.pointerType === 'pen' && ev.pressure > 0 ? ev.pressure : 0.5);
  const world: [number, number, number][] = [[p.x, p.y, pressure(e)]];
  const now = Date.now();
  const pad = forZoom(prefs.drawWidth, zoom());
  const build = (): StrokeItem => {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const [x, y] of world) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
    const x = minX - pad;
    const y = minY - pad;
    return {
      ...stroke,
      x,
      y,
      w: maxX - minX + pad * 2,
      h: maxY - minY + pad * 2,
      points: world.map(([px, py, pr]) => [px - x, py - y, pr]),
    };
  };
  let stroke: StrokeItem = {
    id: newId(),
    type: 'stroke',
    x: p.x,
    y: p.y,
    w: 1,
    h: 1,
    rotation: 0,
    opacity: 1,
    locked: false,
    title: '',
    description: '',
    sources: [],
    tags: [],
    territoryIds: [],
    createdAt: now,
    updatedAt: now,
    points: [],
    strokeWidth: pad,
    color: prefs.drawColor,
    smoothing: prefs.drawSmoothing,
  };
  stroke = build();
  actions.addItems([stroke], { select: false });
  // Commit to the store at most once per frame; input can arrive much faster.
  let frame = 0;
  const flush = () => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    actions.updateItems([stroke.id], build(), { history: false });
  };
  const add = (q: Vec2, ev: PointerEvent) => {
    const last = world[world.length - 1];
    if (Math.hypot(q.x - last[0], q.y - last[1]) * zoom() < 1.5) return false;
    world.push([q.x, q.y, pressure(ev)]);
    return true;
  };
  return {
    move(q, ev, samples) {
      let added = false;
      for (const s of samples?.length ? samples : [{ p: q, e: ev }]) added = add(s.p, s.e) || added;
      if (added && !frame) frame = requestAnimationFrame(flush);
    },
    up(q, ev) {
      add(q, ev);
      flush();
    },
    cancel() {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      // The stroke was added as one undo step; take it back.
      actions.undo();
    },
  };
}

// ---------------------------------------------------------------- pen tool

/** The path being drawn with the pen tool, across clicks. */
export const pen: { draftId: Id | null; cursor: Vec2 | null } = { draftId: null, cursor: null };

function draft(): PathItem | null {
  const it = pen.draftId ? st().board.items[pen.draftId] : null;
  return it && it.type === 'path' ? it : null;
}

function writePath(path: PathItem, worldNodes: PathNode[]) {
  actions.updateItems([path.id], pathFromWorld(path, worldNodes), { history: false });
}

/** Pen click: add a corner point; drag while pressing to pull out curve handles. */
export function penDown(p: Vec2): ToolGesture {
  const prefs = toolPrefs.getState();
  let path = draft();
  const node: PathNode = { id: newId(), point: p, handleIn: ZERO, handleOut: ZERO, kind: 'corner' };
  if (path) {
    const nodes = pathNodesWorld(path);
    const first = nodes[0];
    if (nodes.length >= 2 && len(sub(first.point, p)) * zoom() <= 10) {
      // Close the shape on the first point.
      checkpoint();
      actions.updateItems([path.id], { closed: true }, { history: false });
      finishPen();
      return { move() {}, up() {} };
    }
    writePath(path, [...nodes, node]);
  } else {
    const now = Date.now();
    path = {
      id: newId(),
      type: 'path',
      x: p.x,
      y: p.y,
      w: 1,
      h: 1,
      rotation: 0,
      opacity: 1,
      locked: false,
      title: '',
      description: '',
      sources: [],
      tags: [],
      territoryIds: [],
      createdAt: now,
      updatedAt: now,
      nodes: [],
      closed: false,
      strokeWidth: forZoom(prefs.penWidth, zoom()),
      color: prefs.penColor,
      fill: prefs.penFill,
      cornerRadius: 0,
    };
    actions.addItems([pathFromWorld(path, [node])], { select: false });
    pen.draftId = path.id;
  }
  const id = path.id;
  return {
    move(q, e) {
      const cur = st().board.items[id] as PathItem | undefined;
      if (!cur) return;
      const nodes = pathNodesWorld(cur);
      const last = nodes[nodes.length - 1];
      let out = sub(q, last.point);
      if (len(out) * zoom() < 3) out = ZERO;
      // Alt breaks the handle so the next segment can turn a corner.
      nodes[nodes.length - 1] = {
        ...last,
        handleOut: out,
        handleIn: e.altKey ? last.handleIn : mul(out, -1),
        kind: isZero(out) ? 'corner' : e.altKey ? 'corner' : 'symmetric',
      };
      writePath(cur, nodes);
    },
    up() {},
  };
}

/** End the current pen path. Paths with fewer than 2 points are removed. */
export function finishPen() {
  const path = draft();
  pen.draftId = null;
  pen.cursor = null;
  if (!path) return;
  if (path.nodes.length < 2) {
    actions.deleteItems([path.id]);
    return;
  }
  actions.select([path.id]);
  actions.setTool('select');
}

// ---------------------------------------------------------------- point editing

export type PathPart =
  | { kind: 'node'; index: number }
  | { kind: 'handle'; index: number; which: 'in' | 'out' }
  | { kind: 'segment'; index: number; t: number };

/** What part of a path (being edited) is under the screen point. */
export function hitPathPart(path: PathItem, p: Vec2, selectedNodeId: Id | null): PathPart | null {
  const z = zoom();
  const tol = 8 / z;
  const nodes = pathNodesWorld(path);
  const sel = nodes.findIndex((n) => n.id === selectedNodeId);
  // Handles of the selected node first.
  if (sel >= 0) {
    const n = nodes[sel];
    for (const which of ['out', 'in'] as const) {
      const h = which === 'in' ? n.handleIn : n.handleOut;
      if (!isZero(h) && len(sub(add(n.point, h), p)) <= tol) return { kind: 'handle', index: sel, which };
    }
  }
  for (let i = nodes.length - 1; i >= 0; i--) if (len(sub(nodes[i].point, p)) <= tol) return { kind: 'node', index: i };
  const segs = pathSegments({ nodes, closed: path.closed });
  for (let i = 0; i < segs.length; i++) {
    for (let k = 0; k <= 30; k++) {
      const t = k / 30;
      if (len(sub(cubicAt(segs[i], t), p)) <= tol) return { kind: 'segment', index: i, t };
    }
  }
  return null;
}

/** Enter point editing for a path (bakes rotation into the points first). */
export function editPath(path: PathItem) {
  if (path.rotation) {
    checkpoint();
    actions.updateItems([path.id], pathFromWorld(path, pathNodesWorld(path)), { history: false });
  }
  actions.select([path.id]);
  actions.setEditing(path.id);
}

/** Drag a node (moves its handles with it) or one of its handles. */
export function startPartDrag(path: PathItem, part: PathPart, e: PointerEvent): ToolGesture | null {
  if (part.kind === 'segment') return null;
  const nodeId = path.nodes[part.index].id;
  actions.selectNode(nodeId);
  let started = false;
  const alt = e.altKey;
  return {
    move(p, ev) {
      const cur = st().board.items[path.id] as PathItem;
      if (!cur) return;
      if (!started) {
        started = true;
        checkpoint();
      }
      const nodes = pathNodesWorld(cur);
      const i = nodes.findIndex((n) => n.id === nodeId);
      const n = nodes[i];
      if (part.kind === 'node') {
        nodes[i] = { ...n, point: p };
      } else {
        const h = sub(p, n.point);
        const breakIt = alt || ev.altKey || n.kind === 'corner';
        const other = part.which === 'in' ? n.handleOut : n.handleIn;
        let mirrored = other;
        if (!breakIt) {
          const L = n.kind === 'symmetric' ? len(h) : len(other);
          const u = len(h) ? mul(h, -1 / len(h)) : ZERO;
          mirrored = mul(u, L);
        }
        nodes[i] = {
          ...n,
          kind: alt || ev.altKey ? 'corner' : n.kind,
          handleIn: part.which === 'in' ? h : mirrored,
          handleOut: part.which === 'out' ? h : mirrored,
        };
      }
      writePath(cur, nodes);
    },
    up() {},
  };
}

/** Double-click on a node toggles corner / smooth; on a segment adds a point. */
export function pathDoubleClick(path: PathItem, part: PathPart) {
  const nodes = pathNodesWorld(path);
  checkpoint();
  if (part.kind === 'node' || part.kind === 'handle') {
    const i = part.index;
    const n = nodes[i];
    const prev = path.closed || i > 0 ? nodes[(i - 1 + nodes.length) % nodes.length].point : null;
    const next = path.closed || i < nodes.length - 1 ? nodes[(i + 1) % nodes.length].point : null;
    nodes[i] =
      n.kind === 'corner' ? { ...n, kind: 'smooth', ...autoHandles(prev, n.point, next) } : { ...n, kind: 'corner', handleIn: ZERO, handleOut: ZERO };
    actions.selectNode(n.id);
  } else {
    const segs = pathSegments({ nodes, closed: path.closed });
    const sp = splitCubic(segs[part.index], part.t);
    const a = part.index;
    const b = (part.index + 1) % nodes.length;
    const straight = isZero(nodes[a].handleOut) && isZero(nodes[b].handleIn);
    const mid: PathNode = {
      id: newId(),
      point: sp.m,
      handleIn: straight ? ZERO : sp.mIn,
      handleOut: straight ? ZERO : sp.mOut,
      kind: straight ? 'corner' : 'smooth',
    };
    if (!straight) {
      nodes[a] = { ...nodes[a], handleOut: sp.aOut };
      nodes[b] = { ...nodes[b], handleIn: sp.bIn };
    }
    nodes.splice(part.index + 1, 0, mid);
    actions.selectNode(mid.id);
  }
  writePath(path, nodes);
}

/** Change the selected point's kind from the inspector. */
export function setNodeKind(path: PathItem, nodeId: Id, kind: PathNode['kind']) {
  const nodes = pathNodesWorld(path);
  const i = nodes.findIndex((n) => n.id === nodeId);
  if (i < 0) return;
  const n = nodes[i];
  const prev = path.closed || i > 0 ? nodes[(i - 1 + nodes.length) % nodes.length].point : null;
  const next = path.closed || i < nodes.length - 1 ? nodes[(i + 1) % nodes.length].point : null;
  if (kind === 'corner') nodes[i] = { ...n, kind, handleIn: ZERO, handleOut: ZERO };
  else {
    const base = isZero(n.handleIn) && isZero(n.handleOut) ? autoHandles(prev, n.point, next) : { handleIn: n.handleIn, handleOut: n.handleOut };
    let { handleIn, handleOut } = base;
    if (kind === 'symmetric') {
      const L = (len(handleIn) + len(handleOut)) / 2;
      const u = len(handleOut) ? mul(handleOut, 1 / len(handleOut)) : len(handleIn) ? mul(handleIn, -1 / len(handleIn)) : { x: 1, y: 0 };
      handleOut = mul(u, L);
      handleIn = mul(u, -L);
    } else if (kind === 'smooth') {
      const u = len(handleOut) ? mul(handleOut, 1 / len(handleOut)) : { x: 1, y: 0 };
      handleIn = mul(u, -len(handleIn));
    }
    nodes[i] = { ...n, kind, handleIn, handleOut };
  }
  checkpoint();
  writePath(path, nodes);
}

export function deleteNode(path: PathItem, nodeId: Id) {
  const min = path.closed ? 3 : 2;
  if (path.nodes.length <= min) return;
  checkpoint();
  writePath(
    path,
    pathNodesWorld(path).filter((n) => n.id !== nodeId),
  );
  actions.selectNode(null);
}

/** Replace a path's points (in item-local coordinates) and re-fit its frame. */
export function setPathNodes(path: PathItem, localNodes: PathNode[], coalesce?: string) {
  const origin = { x: path.x, y: path.y };
  const world = localNodes.map((n) => ({ ...n, point: add(n.point, origin) }));
  actions.updateItems([path.id], pathFromWorld(path, world), { coalesce });
}
