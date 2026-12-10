import type { AssetMeta, Id, Item, Vec2 } from '../model/types';
import { aabb, rectFromPoints, rectsIntersect, unionRects, type Rect } from '../model/geometry';
import { arrowEnds, newId } from '../model/factory';
import type { ArrowItem, PathItem } from '../model/types';
import {
  arrowInsertHandles,
  arrowMidHandle,
  deleteArrowPoint,
  deleteNode,
  insertArrowPoint,
  lineEdit,
  nearestArrowSegment,
  setLineEdit,
  startArrowPointDrag,
  startArrowPointInsert,
  editPath,
  finishPen,
  hints,
  hitPathPart,
  hitTestItem,
  pathDoubleClick,
  pen,
  penDown,
  scaleGeometry,
  startArrow,
  startShape,
  startBendDrag,
  startEndpointDrag,
  startPartDrag,
  startStroke,
  type ToolGesture,
} from './tools';
import { arrowFromEnds, arrowViaWorld, pathNodesWorld } from '../model/curves';
import { assetDragType, placeAsset } from './insert';
import { setToolPrefs } from '../store/toolPrefs';
import { actions, checkpoint, editor } from '../store/store';
import { CORNERS, HANDLE, handlePositions, keepsAspect, rotateHandle, type Renderer } from './renderer';
import { insertFiles, insertLink, insertText, viewportCenter } from './insert';
import { measureTextHeight } from './textStyle';

const MIN_SIZE = 16;
const MIN_ZOOM = 0.02;
const MAX_ZOOM = 8;
const CLIP_MARKER = 'infinite-canvas-story/items:';

type Frame = { x: number; y: number; w: number; h: number; arrow?: ArrowItem; orig: Item };

type Gesture =
  | { kind: 'pan'; start: Vec2; cam: { x: number; y: number } }
  | { kind: 'move'; start: Vec2; origins: Map<Id, Vec2>; moved: boolean }
  | { kind: 'resize'; sx: number; sy: number; item: Item; anchor: Vec2; started: boolean }
  | { kind: 'groupResize'; sx: number; sy: number; bounds: Rect; origins: Map<Id, Frame>; started: boolean }
  | { kind: 'rotate'; item: Item; started: boolean }
  | { kind: 'marquee'; start: Vec2; base: Id[] };

const isEditable = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

const RESIZE_CURSORS = ['ns-resize', 'nesw-resize', 'ew-resize', 'nwse-resize'];
function resizeCursor(sx: number, sy: number, rotation: number) {
  const ang = Math.atan2(sy, sx) + rotation;
  const idx = Math.round(((ang * 180) / Math.PI + 90) / 45);
  return RESIZE_CURSORS[((idx % 4) + 4) % 4];
}

/** Pointer, wheel, keyboard, drop and clipboard handling for the canvas. */
export class Interaction {
  private gesture: Gesture | null = null;
  /** Gesture owned by a drawing tool (arrow, draw, pen, point editing). */
  private tg: ToolGesture | null = null;
  private hoverId: Id | null = null;
  private marquee: Rect | null = null;
  private spaceDown = false;
  private overlayQueued = false;
  private cleanup: (() => void)[] = [];

  constructor(private r: Renderer) {
    const el = r.canvas;
    const on = <K extends keyof HTMLElementEventMap>(
      t: HTMLElement | Window | Document,
      type: K | string,
      fn: (e: never) => void,
      opts?: AddEventListenerOptions,
    ) => {
      t.addEventListener(type, fn as EventListener, opts);
      this.cleanup.push(() => t.removeEventListener(type, fn as EventListener, opts));
    };
    on(el, 'pointerdown', this.onPointerDown);
    on(el, 'pointermove', this.onPointerMove);
    on(el, 'pointerup', this.onPointerUp);
    on(el, 'pointercancel', this.onPointerUp);
    on(el, 'pointerleave', () => this.setHover(null));
    on(el, 'dblclick', this.onDoubleClick);
    on(el, 'wheel', this.onWheel, { passive: false });
    on(el, 'dragover', (e: DragEvent) => e.preventDefault());
    on(el, 'drop', this.onDrop);
    on(el, 'contextmenu', (e: MouseEvent) => e.preventDefault());
    on(window, 'keydown', this.onKeyDown);
    on(window, 'keyup', this.onKeyUp);
    on(document, 'copy', this.onCopy);
    on(document, 'cut', this.onCut);
    on(document, 'paste', this.onPaste);
    // Leaving the pen tool finishes the path being drawn.
    this.cleanup.push(
      editor.subscribe((s, prev) => {
        if (s.tool !== prev.tool && prev.tool === 'pen' && pen.draftId) finishPen();
        if (s.tool !== prev.tool) this.setCursor(this.toolCursor());
        // Point editing on a line ends when it is no longer the only selection.
        const le = lineEdit.getState().id;
        if (le && s.selection !== prev.selection && !(s.selection.length === 1 && s.selection[0] === le)) setLineEdit(null);
      }),
      lineEdit.subscribe(() => this.requestOverlay()),
    );
  }

  private toolCursor() {
    const t = this.state().tool;
    if (t === 'hand') return 'grab';
    if (t === 'text') return 'text';
    if (t === 'arrow' || t === 'draw' || t === 'pen') return 'crosshair';
    return 'default';
  }

  private editingPath(): PathItem | null {
    const s = this.state();
    const it = s.editingId ? s.board.items[s.editingId] : null;
    return it && it.type === 'path' ? it : null;
  }

  destroy() {
    this.cleanup.forEach((f) => f());
  }

  // ---------- helpers ----------

  private local(e: { clientX: number; clientY: number }): Vec2 {
    const b = this.r.canvas.getBoundingClientRect();
    return { x: e.clientX - b.left, y: e.clientY - b.top };
  }

  private world(e: { clientX: number; clientY: number }): Vec2 {
    return this.r.screenToWorld(this.local(e));
  }

  private state() {
    return editor.getState();
  }

  private selectedItems(): Item[] {
    const { board, selection } = this.state();
    return selection.map((id) => board.items[id]).filter(Boolean);
  }

  hitTest(p: Vec2): Item | null {
    const { board, camera } = this.state();
    const pad = 3 / camera.zoom;
    for (let i = board.order.length - 1; i >= 0; i--) {
      const it = board.items[board.order[i]];
      if (!it) continue;
      const tol = it.type === 'arrow' || it.type === 'stroke' || it.type === 'path' ? Math.max(pad, 6 / camera.zoom) : pad;
      if (hitTestItem(it, p, tol)) return it;
    }
    return null;
  }

  /** Fingers are less precise than a mouse: handles get a bigger hit area on touch. */
  private handleSlop = HANDLE;

  private hitHandle(screen: Vec2):
    | { kind: 'rotate'; item: Item }
    | { kind: 'resize'; item: Item; sx: number; sy: number }
    | { kind: 'groupResize'; sx: number; sy: number; bounds: Rect }
    | { kind: 'endpoint'; item: ArrowItem; end: 'start' | 'end' }
    | { kind: 'bend'; item: ArrowItem }
    | { kind: 'arrowPoint'; item: ArrowItem; index: number }
    | { kind: 'arrowInsert'; item: ArrowItem; seg: number; at: Vec2 }
    | null {
    const sel = this.selectedItems();
    const near = (w: Vec2) => {
      const s = this.r.worldToScreen(w);
      return Math.abs(s.x - screen.x) <= this.handleSlop && Math.abs(s.y - screen.y) <= this.handleSlop;
    };
    if (sel.length === 1) {
      const it = sel[0];
      if (it.locked || this.state().editingId === it.id) return null;
      if (it.type === 'arrow') {
        const { a, b } = arrowEnds(it);
        if (near(b)) return { kind: 'endpoint', item: it, end: 'end' };
        if (near(a)) return { kind: 'endpoint', item: it, end: 'start' };
        const via = arrowViaWorld(it);
        for (let i = 0; i < via.length; i++) if (near(via[i])) return { kind: 'arrowPoint', item: it, index: i };
        if (lineEdit.getState().id === it.id) {
          const ins = arrowInsertHandles(it);
          for (let i = 0; i < ins.length; i++) if (near(ins[i])) return { kind: 'arrowInsert', item: it, seg: i, at: ins[i] };
        } else if (!via.length && near(arrowMidHandle(it))) return { kind: 'bend', item: it };
        return null;
      }
      if (near(rotateHandle(it, this.state().camera.zoom))) return { kind: 'rotate', item: it };
      for (const h of handlePositions(it)) if (near(h.world)) return { kind: 'resize', item: it, sx: h.sx, sy: h.sy };
    } else if (sel.length > 1) {
      const b = unionRects(sel.map(aabb));
      if (!b) return null;
      for (const [sx, sy] of CORNERS)
        if (near({ x: b.x + ((sx + 1) / 2) * b.w, y: b.y + ((sy + 1) / 2) * b.h }))
          return { kind: 'groupResize', sx, sy, bounds: b };
    }
    return null;
  }

  requestOverlay = () => {
    if (this.overlayQueued) return;
    this.overlayQueued = true;
    requestAnimationFrame(() => {
      this.overlayQueued = false;
      const s = this.state();
      this.r.drawOverlay({
        selection: this.selectedItems(),
        hoverId: this.gesture ? null : this.hoverId,
        marquee: this.marquee,
        editingId: s.editingId,
        showHandles: (!this.gesture && !this.tg) || this.gesture?.kind === 'resize' || this.gesture?.kind === 'groupResize',
        bindTargetId: hints.bindTargetId,
        pen: pen.draftId && pen.cursor ? { pathId: pen.draftId, cursor: pen.cursor } : null,
        pathEdit: this.editingPath() ? { item: this.editingPath()!, nodeId: s.nodeId } : null,
      });
    });
  };

  private setHover(id: Id | null) {
    if (this.hoverId === id) return;
    this.hoverId = id;
    this.requestOverlay();
  }

  private setCursor(c: string) {
    if (this.r.canvas.style.cursor !== c) this.r.canvas.style.cursor = c;
  }

  private panning() {
    return this.spaceDown || this.state().tool === 'hand';
  }

  zoomAt(screen: Vec2, factor: number) {
    const cam = this.state().camera;
    const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, cam.zoom * factor));
    const w = this.r.screenToWorld(screen);
    actions.setCamera({ zoom, x: w.x - screen.x / zoom, y: w.y - screen.y / zoom });
  }

  // ---------- pointer ----------

  private onPointerDown = (e: PointerEvent) => {
    cancelAnimationFrame(this.flight);
    const el = this.r.canvas;
    el.setPointerCapture(e.pointerId);
    const s = this.state();
    const screen = this.local(e);
    this.handleSlop = e.pointerType === 'touch' ? HANDLE * 2.5 : HANDLE;
    if (e.pointerType === 'touch') {
      this.touches.set(e.pointerId, screen);
      if (this.touches.size === 2) {
        this.startPinch();
        return;
      }
      if (this.touches.size > 2 || this.pinch) return;
    }
    const p = this.r.screenToWorld(screen);
    const editing = this.editingPath();
    if (editing && e.button === 0 && !this.panning()) {
      const part = hitPathPart(editing, p, s.nodeId);
      if (part) {
        e.preventDefault();
        this.tg = startPartDrag(editing, part, e);
        if (!this.tg) actions.selectNode(null);
        this.requestOverlay();
        return;
      }
      if (this.hitTest(p)?.id === editing.id) return;
    }
    if (s.editingId) actions.setEditing(null);

    if (e.button === 1 || e.button === 2 || (e.button === 0 && this.panning())) {
      this.gesture = { kind: 'pan', start: screen, cam: { x: s.camera.x, y: s.camera.y } };
      this.setCursor('grabbing');
      return;
    }
    if (e.button !== 0) return;

    if (s.tool === 'arrow' || s.tool === 'draw' || s.tool === 'pen' || s.tool === 'shape') {
      e.preventDefault();
      actions.select([]);
      this.tg = s.tool === 'arrow' ? startArrow(p) : s.tool === 'draw' ? startStroke(p, e) : s.tool === 'shape' ? startShape(p) : penDown(p);
      this.requestOverlay();
      return;
    }

    if (s.tool === 'text') {
      // Keep the browser from moving focus off the new note's editor on mousedown.
      e.preventDefault();
      insertText('', p, { edit: true });
      actions.setTool('select');
      return;
    }

    const h = this.hitHandle(screen);
    if (h?.kind === 'endpoint') {
      this.tg = startEndpointDrag(h.item, h.end);
      return;
    }
    if (h?.kind === 'bend') {
      this.tg = startBendDrag(h.item);
      return;
    }
    if (h?.kind === 'arrowPoint') {
      this.tg = startArrowPointDrag(h.item, h.index);
      return;
    }
    if (h?.kind === 'arrowInsert') {
      this.tg = startArrowPointInsert(h.item, h.seg, h.at);
      return;
    }
    if (h?.kind === 'rotate') {
      this.gesture = { kind: 'rotate', item: h.item, started: false };
      return;
    }
    if (h?.kind === 'resize') {
      const it = h.item;
      const anchor = handleOpposite(it, h.sx, h.sy);
      this.gesture = { kind: 'resize', sx: h.sx, sy: h.sy, item: it, anchor, started: false };
      return;
    }
    if (h?.kind === 'groupResize') {
      const origins = new Map(
        this.selectedItems().map((i) => [i.id, { x: i.x, y: i.y, w: i.w, h: i.h, arrow: i.type === 'arrow' ? i : undefined, orig: i }]),
      );
      this.gesture = { kind: 'groupResize', sx: h.sx, sy: h.sy, bounds: h.bounds, origins, started: false };
      return;
    }

    const hit = this.hitTest(p);
    if (hit) {
      let sel = s.selection;
      if (e.shiftKey) {
        sel = sel.includes(hit.id) ? sel.filter((id) => id !== hit.id) : [...sel, hit.id];
        actions.select(sel);
        if (!sel.includes(hit.id)) return;
      } else if (!sel.includes(hit.id)) {
        sel = [hit.id];
        actions.select(sel);
      }
      const items = this.state().board.items;
      const origins = new Map(
        sel.filter((id) => items[id] && !items[id].locked).map((id) => [id, { x: items[id].x, y: items[id].y }]),
      );
      this.gesture = { kind: 'move', start: p, origins, moved: false };
      return;
    }

    if (!e.shiftKey) actions.select([]);
    if (e.pointerType === 'touch') {
      // On touch, dragging empty space moves the view.
      this.gesture = { kind: 'pan', start: screen, cam: { x: s.camera.x, y: s.camera.y } };
      return;
    }
    this.gesture = { kind: 'marquee', start: p, base: e.shiftKey ? s.selection : [] };
  };

  private onPointerMove = (e: PointerEvent) => {
    const screen = this.local(e);
    if (e.pointerType === 'touch' && this.touches.has(e.pointerId)) {
      this.touches.set(e.pointerId, screen);
      if (this.pinch) {
        if (this.touches.size >= 2) this.movePinch();
        return;
      }
      if (this.pinchTail.has(e.pointerId)) return;
    }
    const p = this.r.screenToWorld(screen);
    const g = this.gesture;

    if (this.tg) {
      // Fast pen/mouse movement batches several samples into one event; keep them all.
      const coalesced = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
      const samples = coalesced.map((ce) => ({ p: this.world(ce), e: ce }));
      this.tg.move(p, e, samples);
      this.requestOverlay();
      return;
    }
    if (!g && this.state().tool === 'pen' && pen.draftId) {
      pen.cursor = p;
      this.requestOverlay();
    }

    if (!g) {
      const tool = this.state().tool;
      if (tool === 'arrow' || tool === 'draw' || tool === 'pen' || tool === 'shape') {
        this.setCursor('crosshair');
        return;
      }
      const ep = this.editingPath();
      if (ep) {
        const part = hitPathPart(ep, p, this.state().nodeId);
        this.setCursor(part?.kind === 'segment' ? 'copy' : part ? 'move' : 'default');
        return;
      }
      if (this.panning()) {
        this.setCursor('grab');
        return;
      }
      if (this.state().tool === 'text') {
        this.setCursor('text');
        return;
      }
      const h = this.hitHandle(screen);
      if (h?.kind === 'rotate' || h?.kind === 'endpoint' || h?.kind === 'bend') this.setCursor('crosshair');
      else if (h?.kind === 'resize') this.setCursor(resizeCursor(h.sx, h.sy, h.item.rotation));
      else if (h?.kind === 'groupResize') this.setCursor(resizeCursor(h.sx, h.sy, 0));
      else this.setCursor('default');
      this.setHover(h ? null : (this.hitTest(p)?.id ?? null));
      return;
    }

    switch (g.kind) {
      case 'pan': {
        const z = this.state().camera.zoom;
        actions.setCamera({ zoom: z, x: g.cam.x - (screen.x - g.start.x) / z, y: g.cam.y - (screen.y - g.start.y) / z });
        break;
      }
      case 'move': {
        let dx = p.x - g.start.x;
        let dy = p.y - g.start.y;
        if (!g.moved) {
          const z = this.state().camera.zoom;
          if (Math.hypot(dx, dy) * z < 3) return;
          g.moved = true;
          checkpoint();
          // Arrows dragged without the items they connect let go of them.
          const { board } = this.state();
          const unbind = [...g.origins.keys()].filter((id) => board.items[id]?.type === 'arrow');
          actions.updateItems(
            unbind,
            (it) => {
              const ar = it as ArrowItem;
              const keep = (end: ArrowItem['start']) => (end.itemId && !g.origins.has(end.itemId) ? { point: end.point } : end);
              return { start: keep(ar.start), end: keep(ar.end) } as Partial<Item>;
            },
            { history: false },
          );
        }
        if (e.shiftKey) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0);
        actions.updateItems(
          [...g.origins.keys()],
          (it) => {
            const o = g.origins.get(it.id)!;
            return { x: Math.round(o.x + dx), y: Math.round(o.y + dy) };
          },
          { history: false },
        );
        break;
      }
      case 'resize': {
        if (!g.started) {
          g.started = true;
          checkpoint();
        }
        actions.updateItems([g.item.id], scaleGeometry(g.item, resizeFrame(g.item, g.sx, g.sy, g.anchor, p, e.shiftKey)), { history: false });
        break;
      }
      case 'groupResize': {
        if (!g.started) {
          g.started = true;
          checkpoint();
        }
        const b = g.bounds;
        const ax = g.sx < 0 ? b.x + b.w : b.x;
        const ay = g.sy < 0 ? b.y + b.h : b.y;
        const s = Math.max(
          0.05,
          Math.max(((p.x - ax) * g.sx) / b.w, ((p.y - ay) * g.sy) / b.h),
        );
        actions.updateItems(
          [...g.origins.keys()],
          (it) => {
            const o = g.origins.get(it.id)!;
            const next = { x: ax + (o.x - ax) * s, y: ay + (o.y - ay) * s, w: Math.max(MIN_SIZE, o.w * s), h: Math.max(MIN_SIZE, o.h * s) };
            if (it.type === 'arrow' && o.arrow) {
              const scaleP = (q: Vec2) => ({ x: ax + (q.x - ax) * s, y: ay + (q.y - ay) * s });
              const { a, b } = arrowEnds(o.arrow);
              return arrowFromEnds(it as ArrowItem, scaleP(a), scaleP(b));
            }
            if (it.type === 'text') return { ...next, fontSize: Math.max(0.5, Math.round(it.fontSize * (next.w / it.w) * 100) / 100) };
            return scaleGeometry(o.orig, next);
          },
          { history: false },
        );
        break;
      }
      case 'rotate': {
        if (!g.started) {
          g.started = true;
          checkpoint();
        }
        const it = g.item;
        const c = { x: it.x + it.w / 2, y: it.y + it.h / 2 };
        let a = Math.atan2(p.y - c.y, p.x - c.x) + Math.PI / 2;
        const step = e.shiftKey ? Math.PI / 12 : Math.PI / 180;
        a = Math.round(a / step) * step;
        a = Math.atan2(Math.sin(a), Math.cos(a));
        actions.updateItems([it.id], { rotation: Math.abs(a) < 1e-6 ? 0 : a }, { history: false });
        break;
      }
      case 'marquee': {
        const rect = rectFromPoints(g.start, p);
        this.marquee = rect;
        const { board } = this.state();
        const inside = board.order.filter((id) => rectsIntersect(aabb(board.items[id]), rect));
        actions.select([...new Set([...g.base, ...inside])]);
        this.requestOverlay();
        break;
      }
    }
  };

  private onPointerUp = (e: PointerEvent) => {
    if (e.pointerType === 'touch') {
      this.touches.delete(e.pointerId);
      if (this.pinch || this.pinchTail.has(e.pointerId)) {
        if (this.pinch && this.touches.size < 2) {
          this.pinch = null;
          for (const id of this.touches.keys()) this.pinchTail.add(id);
        }
        this.pinchTail.delete(e.pointerId);
        if (this.r.canvas.hasPointerCapture(e.pointerId)) this.r.canvas.releasePointerCapture(e.pointerId);
        return;
      }
    }
    if (this.tg) {
      this.tg.up(this.world(e), e);
      this.tg = null;
    }
    const g = this.gesture;
    this.gesture = null;
    this.marquee = null;
    if (this.r.canvas.hasPointerCapture(e.pointerId)) this.r.canvas.releasePointerCapture(e.pointerId);
    if (g?.kind === 'pan') this.setCursor(this.panning() ? 'grab' : 'default');
    this.requestOverlay();
  };

  private onDoubleClick = (e: MouseEvent) => {
    const p = this.world(e);
    const s = this.state();
    if (s.tool === 'pen') {
      // The two clicks of a double-click each added a point; drop the duplicate.
      const path = pen.draftId ? (s.board.items[pen.draftId] as PathItem | undefined) : undefined;
      if (path && path.nodes.length >= 3) {
        const nodes = pathNodesWorld(path);
        const [a, b] = nodes.slice(-2);
        if (Math.hypot(a.point.x - b.point.x, a.point.y - b.point.y) * s.camera.zoom < 6) {
          actions.updateItems([path.id], { nodes: path.nodes.slice(0, -1) }, { history: false });
        }
      }
      finishPen();
      return;
    }
    if (s.tool !== 'select') return;
    const ep = this.editingPath();
    if (ep) {
      const part = hitPathPart(ep, p, s.nodeId);
      if (part) pathDoubleClick(this.editingPath()!, part);
      return;
    }
    const hit = this.hitTest(p);
    if (hit?.type === 'path' && !hit.locked) {
      editPath(hit);
      return;
    }
    if (hit?.type === 'arrow' && !hit.locked) {
      if (lineEdit.getState().id === hit.id) {
        // Editing points: double-click a point to remove it, or the line to add one right there.
        const h = this.hitHandle(this.local(e));
        if (h?.kind === 'arrowPoint') deleteArrowPoint(hit, h.index);
        else if (!h) {
          const seg = nearestArrowSegment(hit, p);
          actions.updateItems([hit.id], insertArrowPoint(hit, seg, p));
          lineEdit.setState({ index: seg });
        }
        return;
      }
      actions.select([hit.id]);
      actions.setEditing(hit.id);
      return;
    }
    if (hit?.type === 'text' && !hit.locked) {
      actions.select([hit.id]);
      actions.setEditing(hit.id);
    } else if (!hit) {
      insertText('', p, { edit: true });
    }
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    cancelAnimationFrame(this.flight);
    const screen = this.local(e);
    // Pinch on trackpads arrives as ctrl+wheel.
    if (e.ctrlKey || e.metaKey) {
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      this.zoomAt(screen, Math.exp(-dy * 0.01));
      return;
    }
    const cam = this.state().camera;
    const k = e.deltaMode === 1 ? 16 : 1;
    const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
    const dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY;
    actions.setCamera({ ...cam, x: cam.x + (dx * k) / cam.zoom, y: cam.y + (dy * k) / cam.zoom });
  };

  // ---------- drop / clipboard ----------

  private onDrop = (e: DragEvent) => {
    e.preventDefault();
    const p = this.world(e);
    const assetId = e.dataTransfer?.getData(assetDragType);
    if (assetId) {
      const meta = this.state().board.assets[assetId];
      if (meta) placeAsset(meta, p);
      return;
    }
    const files = [...(e.dataTransfer?.files ?? [])];
    if (files.length) {
      void insertFiles(files, p);
      return;
    }
    const uri = e.dataTransfer?.getData('text/uri-list') || e.dataTransfer?.getData('text/plain');
    if (uri && !insertLink(uri.split('\n')[0], '', p)) insertText(uri, p, { centered: true });
  };

  private onCopy = (e: ClipboardEvent) => {
    if (isEditable(e.target) || this.state().editingId) return;
    const items = this.selectedItems();
    if (!items.length) return;
    const assets: AssetMeta[] = items.flatMap((i) => ('assetId' in i ? [this.state().board.assets[i.assetId]] : [])).filter(Boolean);
    e.clipboardData?.setData('text/plain', CLIP_MARKER + JSON.stringify({ items, assets }));
    e.preventDefault();
  };

  private onCut = (e: ClipboardEvent) => {
    if (isEditable(e.target) || this.state().editingId) return;
    this.onCopy(e);
    actions.deleteItems(this.state().selection);
  };

  private onPaste = (e: ClipboardEvent) => {
    if (isEditable(e.target) || this.state().editingId) return;
    const dt = e.clipboardData;
    if (!dt) return;
    const files = [...dt.files];
    if (files.length) {
      e.preventDefault();
      void insertFiles(files);
      return;
    }
    const text = dt.getData('text/plain');
    if (!text) return;
    e.preventDefault();
    if (text.startsWith(CLIP_MARKER)) {
      try {
        const { items, assets } = JSON.parse(text.slice(CLIP_MARKER.length)) as { items: Item[]; assets: AssetMeta[] };
        this.pasteItems(items, assets);
      } catch {
        /* ignore malformed clipboard */
      }
      return;
    }
    if (!insertLink(text)) insertText(text.trim(), viewportCenter(), { centered: true });
  };

  private pasteItems(items: Item[], assets: AssetMeta[] = [], offset = 24) {
    actions.addAssets(assets);
    const now = Date.now();
    const copies = items.map((it) => ({ ...structuredClone(it), id: newId(), x: it.x + offset, y: it.y + offset, createdAt: now, updatedAt: now }));
    actions.addItems(copies);
  }

  // ---------- keyboard ----------

  private onKeyDown = (e: KeyboardEvent) => {
    if (isEditable(e.target)) return;
    const s = this.state();
    const mod = e.metaKey || e.ctrlKey;
    const k = e.key.toLowerCase();

    if (e.code === 'Space') {
      if (!this.spaceDown) {
        this.spaceDown = true;
        this.setCursor('grab');
      }
      e.preventDefault();
      return;
    }
    if (mod && k === 'z') {
      e.preventDefault();
      e.shiftKey ? actions.redo() : actions.undo();
      return;
    }
    if (mod && k === 'y') {
      e.preventDefault();
      actions.redo();
      return;
    }
    if (mod && k === 'a') {
      e.preventDefault();
      actions.select([...s.board.order]);
      return;
    }
    if (mod && k === 'd') {
      e.preventDefault();
      this.pasteItems(this.selectedItems());
      return;
    }
    if (mod && (k === '=' || k === '+')) {
      e.preventDefault();
      this.zoomAt(this.centerScreen(), 1.25);
      return;
    }
    if (mod && k === '-') {
      e.preventDefault();
      this.zoomAt(this.centerScreen(), 0.8);
      return;
    }
    if (mod && k === '0') {
      e.preventDefault();
      this.zoomAt(this.centerScreen(), 1 / s.camera.zoom);
      return;
    }
    if (mod) return;

    const ep = this.editingPath();
    const le = lineEdit.getState();
    const leItem = le.id ? s.board.items[le.id] : undefined;
    if (leItem?.type === 'arrow' && (k === 'delete' || k === 'backspace' || k === 'escape' || k === 'enter')) {
      e.preventDefault();
      if (k === 'escape' || k === 'enter') setLineEdit(null);
      else if (le.index !== null) deleteArrowPoint(leItem, le.index);
      return;
    }
    if (k === 'delete' || k === 'backspace') {
      e.preventDefault();
      if (ep && s.nodeId) deleteNode(ep, s.nodeId);
      else if (!ep) actions.deleteItems(s.selection);
    } else if (k === 'escape' || (k === 'enter' && (ep || pen.draftId))) {
      e.preventDefault();
      if (pen.draftId) finishPen();
      else if (ep) actions.setEditing(null);
      else {
        actions.select([]);
        actions.setTool('select');
      }
    } else if (k === 'v') actions.setTool('select');
    else if (k === 'a') actions.setTool('arrow');
    else if (k === 'd') actions.setTool('draw');
    else if (k === 'p') actions.setTool('pen');
    else if (k === 'r' || k === 'o') {
      setToolPrefs({ shapeKind: k === 'r' ? 'rect' : 'ellipse' });
      actions.setTool('shape');
    }
    else if (k === 'h') actions.setTool('hand');
    else if (k === 't') actions.setTool('text');
    else if (e.key === '!' || (e.shiftKey && e.code === 'Digit1')) this.zoomToFit();
    else if (e.key === '@' || (e.shiftKey && e.code === 'Digit2')) this.zoomToFit(true);
    else if (k === ']') actions.reorder(s.selection, e.altKey ? 'forward' : 'front');
    else if (k === '[') actions.reorder(s.selection, e.altKey ? 'backward' : 'back');
    else if (k === 'enter' && s.selection.length === 1 && s.board.items[s.selection[0]]) {
      e.preventDefault();
      const it = s.board.items[s.selection[0]];
      if (it.type === 'path') editPath(it);
      else if (it.type === 'text' || it.type === 'arrow') actions.setEditing(it.id);
    } else if (k.startsWith('arrow') && s.selection.length) {
      e.preventDefault();
      const d = e.shiftKey ? 10 : 1;
      const dx = k === 'arrowleft' ? -d : k === 'arrowright' ? d : 0;
      const dy = k === 'arrowup' ? -d : k === 'arrowdown' ? d : 0;
      actions.updateItems(s.selection, (it) => (it.locked ? {} : { x: it.x + dx, y: it.y + dy }), { coalesce: 'nudge' });
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    if (e.code === 'Space') {
      this.spaceDown = false;
      if (!this.gesture) this.setCursor('default');
    }
  };

  private centerScreen(): Vec2 {
    const b = this.r.canvas.getBoundingClientRect();
    return { x: b.width / 2, y: b.height / 2 };
  }

  private flight = 0;

  // ---------- touch: one finger pans empty space, two fingers pinch ----------
  private touches = new Map<number, Vec2>();
  private pinch: { d0: number; zoom0: number; world0: Vec2 } | null = null;
  /** After a pinch, ignore the finger left on the glass until it lifts. */
  private pinchTail = new Set<number>();

  private startPinch() {
    // Drop whatever the first finger started.
    if (this.tg) {
      this.tg.cancel?.();
      this.tg = null;
    }
    const g = this.gesture;
    if (g?.kind === 'move' && g.moved) {
      const o = g.origins;
      actions.updateItems([...o.keys()], (it) => o.get(it.id)!, { history: false });
    }
    this.gesture = null;
    this.marquee = null;
    const [a, b] = [...this.touches.values()];
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const cam = this.state().camera;
    this.pinch = { d0: Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)), zoom0: cam.zoom, world0: this.r.screenToWorld(mid) };
    this.requestOverlay();
  }

  private movePinch() {
    const pc = this.pinch!;
    const [a, b] = [...this.touches.values()];
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, (pc.zoom0 * d) / pc.d0));
    actions.setCamera({ zoom, x: pc.world0.x - mid.x / zoom, y: pc.world0.y - mid.y / zoom });
  }

  cancelFlight() {
    cancelAnimationFrame(this.flight);
  }

  /** Glide the camera to show `r` (world units), easing zoom in log space. */
  flyTo(r: Rect, opts: { pad?: number; maxZoom?: number; ms?: number } = {}) {
    const vb = this.r.canvas.getBoundingClientRect();
    const pad = opts.pad ?? 80;
    const zoom = Math.min(
      MAX_ZOOM,
      Math.max(MIN_ZOOM, Math.min((vb.width - pad * 2) / Math.max(r.w, 1), (vb.height - pad * 2) / Math.max(r.h, 1), opts.maxZoom ?? 2)),
    );
    this.flyToCenter({ x: r.x + r.w / 2, y: r.y + r.h / 2 }, zoom, opts.ms);
  }

  /** Glide so that world point `c` is centered at `zoom`. */
  flyToCenter(c: Vec2, zoom: number, ms = 450) {
    cancelAnimationFrame(this.flight);
    const vb = this.r.canvas.getBoundingClientRect();
    const from = this.state().camera;
    const fc = { x: from.x + vb.width / 2 / from.zoom, y: from.y + vb.height / 2 / from.zoom };
    const z0 = Math.log(from.zoom);
    const z1 = Math.log(zoom);
    const t0 = performance.now();
    const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / ms);
      const k = ease(t);
      const z = Math.exp(z0 + (z1 - z0) * k);
      const cx = fc.x + (c.x - fc.x) * k;
      const cy = fc.y + (c.y - fc.y) * k;
      actions.setCamera({ zoom: z, x: cx - vb.width / 2 / z, y: cy - vb.height / 2 / z });
      if (t < 1) this.flight = requestAnimationFrame(step);
    };
    this.flight = requestAnimationFrame(step);
  }

  /** Fit all items (or the selection) in view. */
  zoomToFit(selectionOnly = false) {
    const s = this.state();
    const ids = selectionOnly && s.selection.length ? s.selection : s.board.order;
    const b = unionRects(ids.map((id) => aabb(s.board.items[id])));
    const vb = this.r.canvas.getBoundingClientRect();
    if (!b) {
      actions.setCamera({ zoom: 1, x: -vb.width / 2, y: -vb.height / 2 });
      return;
    }
    const pad = 80;
    const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.min((vb.width - pad * 2) / b.w, (vb.height - pad * 2) / b.h, 2)));
    actions.setCamera({ zoom, x: b.x + b.w / 2 - vb.width / 2 / zoom, y: b.y + b.h / 2 - vb.height / 2 / zoom });
  }
}

/** World position of the handle opposite (sx, sy). */
function handleOpposite(it: Item, sx: number, sy: number): Vec2 {
  const c = { x: it.x + it.w / 2, y: it.y + it.h / 2 };
  const lx = (-sx * it.w) / 2;
  const ly = (-sy * it.h) / 2;
  const cos = Math.cos(it.rotation);
  const sin = Math.sin(it.rotation);
  return { x: c.x + lx * cos - ly * sin, y: c.y + lx * sin + ly * cos };
}

/**
 * Resize a (possibly rotated) item by dragging handle (sx, sy) to `p`,
 * keeping the opposite handle fixed in world space.
 */
function resizeFrame(it: Item, sx: number, sy: number, anchor: Vec2, p: Vec2, shift: boolean): Partial<Item> {
  const cos = Math.cos(-it.rotation);
  const sin = Math.sin(-it.rotation);
  const dx = p.x - anchor.x;
  const dy = p.y - anchor.y;
  const lx = dx * cos - dy * sin;
  const ly = dx * sin + dy * cos;
  let w = sx ? Math.max(MIN_SIZE, sx * lx) : it.w;
  let h = sy ? Math.max(MIN_SIZE, sy * ly) : it.h;
  const lockAspect = keepsAspect(it) !== shift && sx !== 0 && sy !== 0;
  if (lockAspect) {
    const ratio = it.w / it.h;
    if (w / h > ratio) h = w / ratio;
    else w = h * ratio;
  }
  if (it.type === 'text') h = Math.max(h, measureTextHeight({ ...it, w }));
  // New center = anchor + R(sx*w/2, sy*h/2) (edge handles keep the other axis centered)
  const ox = (sx * w) / 2;
  const oy = (sy * h) / 2;
  const c2 = Math.cos(it.rotation);
  const s2 = Math.sin(it.rotation);
  const cx = anchor.x + ox * c2 - oy * s2;
  const cy = anchor.y + ox * s2 + oy * c2;
  return { x: Math.round(cx - w / 2), y: Math.round(cy - h / 2), w: Math.round(w), h: Math.round(h) };
}

