import { Application, Container, Graphics, Rectangle, Text } from 'pixi.js';
import { canvasTheme } from '../theme/theme';
import { groupingOf, territoryShape } from '../model/territories';
import type { Board, Camera, Id, Item, PathItem, Vec2 } from '../model/types';
import { add, arrowPoints, arrowViaWorld, pathNodesWorld, pathPolyline, resolveArrowEnds } from '../model/curves';
import { arrowInsertHandles, arrowMidHandle, lineEdit } from './tools';
import { aabb, corners, unionRects, type Rect } from '../model/geometry';
import { createView, type ItemView } from './views';
import { arrowEnds } from '../model/factory';

export const HANDLE = 8; // screen px
export const ROTATE_OFFSET = 24; // screen px above the top edge

export interface OverlayState {
  selection: Item[];
  hoverId: Id | null;
  marquee: Rect | null; // world
  editingId: Id | null;
  showHandles: boolean;
  /** Item an arrow end will attach to on release. */
  bindTargetId?: Id | null;
  /** Pen tool rubber band from the last point to the cursor. */
  pen?: { pathId: Id; cursor: Vec2 } | null;
  /** Point editing of a pen path. */
  pathEdit?: { item: PathItem; nodeId: Id | null } | null;
}

/** Owns the Pixi application and keeps it in sync with the board. */
export class Renderer {
  app = new Application();
  world = new Container();
  items = new Container();
  overlay = new Graphics();
  views = new Map<Id, ItemView>();
  /** Territory fills sit under items; their names float above. */
  regions = new Container();
  labels = new Container();
  private regionViews = new Map<Id, { g: Graphics; label: Text; key: string }>();
  private hoverTerritoryId: Id | null = null;
  camera: Camera = { x: 0, y: 0, zoom: 1 };
  private lastBoard: Board | null = null;
  /** Dotted map routes for arrows that run between areas; shown in map mode. */
  private routes = new Graphics();
  private textResTimer: number | undefined;
  private editingId: Id | null = null;

  async init(host: HTMLElement) {
    await this.app.init({
      resizeTo: host,
      backgroundAlpha: 0,
      antialias: true,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      preference: 'webgl',
    });
    host.appendChild(this.app.canvas);
    this.world.addChild(this.regions, this.items, this.routes, this.labels);
    this.app.stage.addChild(this.world, this.overlay);
  }

  get canvas() {
    return this.app.canvas;
  }

  /** Pixi only follows window resizes; call this when the host changes size for another reason (a panel opens, closes or is dragged). */
  fitHost() {
    if (this.app.renderer) this.app.resize();
  }

  destroy() {
    clearTimeout(this.textResTimer);
    for (const v of this.views.values()) v.destroy();
    this.views.clear();
    this.app.destroy(true, { children: true });
  }

  /** Redraw every item after a theme change (default ink and canvas colours follow the theme). */
  refreshTheme() {
    for (const v of this.views.values()) v.destroy();
    this.views.clear();
    for (const v of this.regionViews.values()) {
      v.g.destroy();
      v.label.destroy();
    }
    this.regionViews.clear();
    const board = this.lastBoard;
    this.lastBoard = null;
    if (board) this.sync(board);
  }

  sync(board: Board) {
    const prev = this.lastBoard;
    this.lastBoard = board;
    if (!prev || prev.territories !== board.territories || prev.items !== board.items || prev.grouping !== board.grouping)
      this.syncTerritories(board);
    if (prev && prev.items === board.items && prev.order === board.order) return;
    // Remove deleted
    for (const [id, v] of this.views) {
      if (!board.items[id]) {
        v.destroy();
        this.views.delete(id);
      }
    }
    // Add / update
    for (const id of board.order) {
      const it = board.items[id];
      const v = this.views.get(id);
      if (!v) {
        const nv = createView(it);
        nv.setTextResolution(this.textResolution());
        nv.setDetail(this.detailLevel());
        nv.setEditing(id === this.editingId);
        this.views.set(id, nv);
        this.items.addChild(nv.root);
      } else if (v.item !== it) {
        if (v.item.type !== it.type) {
          v.destroy();
          const nv = createView(it);
          nv.setTextResolution(this.textResolution());
          nv.setDetail(this.detailLevel());
          this.views.set(id, nv);
          this.items.addChild(nv.root);
        } else v.update(it as never);
      }
    }
    // Order
    if (!prev || prev.order !== board.order) {
      board.order.forEach((id, i) => {
        const v = this.views.get(id);
        if (v && this.items.getChildIndex(v.root) !== i) this.items.setChildIndex(v.root, i);
      });
    }
  }

  setHoverTerritory(id: Id | null) {
    if (this.hoverTerritoryId === id) return;
    this.hoverTerritoryId = id;
    this.updateTerritoryFade();
  }

  private syncTerritories(board: Board) {
    const { gap } = groupingOf(board);
    const z = this.camera.zoom;
    const seen = new Set<Id>();
    for (const t of Object.values(board.territories)) {
      const shape = territoryShape(t, board.items, gap);
      if (!shape) continue;
      seen.add(t.id);
      let v = this.regionViews.get(t.id);
      if (!v) {
        const label = new Text({
          text: '',
          anchor: 0.5,
          resolution: this.app.renderer.resolution * 2,
          style: {
            fontFamily: '"Spectral SC", Spectral, Georgia, serif',
            fontSize: 17,
            fontWeight: '500',
            letterSpacing: 2,
            fill: canvasTheme.mapInk,
            stroke: { color: canvasTheme.mapGround, width: 5, join: 'round' },
          },
        });
        v = { g: new Graphics(), label, key: '' };
        this.regions.addChild(v.g);
        this.labels.addChild(label);
        this.regionViews.set(t.id, v);
      }
      const key = `${shape.key}|${t.color}|${Math.round(z * 100)}`;
      if (v.key !== key) {
        v.key = key;
        drawRegion(v.g, shape.loops, t.color, z);
      }
      v.label.text = t.name || 'Untitled';
      const big = shape.bounds.w * z > 420;
      v.label.style.fontSize = big ? 24 : 17;
      v.label.style.letterSpacing = big ? 3 : 2;
      v.label.style.fill = canvasTheme.mapInk;
      v.label.position.set(shape.labelAt.x, shape.labelAt.y);
      v.label.scale.set(1 / z);
    }
    for (const [id, v] of this.regionViews) {
      if (seen.has(id)) continue;
      v.g.destroy();
      v.label.destroy();
      this.regionViews.delete(id);
    }
    this.drawRoutes(board, z);
    this.updateTerritoryFade();
  }

  /** Arrows whose ends sit in two different areas read as dotted routes on the map. */
  private drawRoutes(board: Board, z: number) {
    const g = this.routes.clear();
    const areaOf = new Map<Id, Id>();
    for (const t of Object.values(board.territories)) for (const id of t.memberIds) areaOf.set(id, t.id);
    const step = 9 / z;
    const r = 2.2 / z;
    for (const it of Object.values(board.items)) {
      if (it.type !== 'arrow') continue;
      const sa = it.start.itemId && areaOf.get(it.start.itemId);
      const ea = it.end.itemId && areaOf.get(it.end.itemId);
      if (!sa || !ea || sa === ea) continue;
      const { a, b } = resolveArrowEnds(it, board.items);
      const pts = arrowPoints(it, a, b);
      let carry = 0;
      for (let i = 0; i + 1 < pts.length; i++) {
        const p = pts[i];
        const q = pts[i + 1];
        const len = Math.hypot(q.x - p.x, q.y - p.y);
        let d = carry;
        while (d <= len) {
          const k = len ? d / len : 0;
          g.circle(p.x + (q.x - p.x) * k, p.y + (q.y - p.y) * k, r);
          d += step;
        }
        carry = d - len;
      }
    }
    g.fill({ color: canvasTheme.mapGold, alpha: 0.95 });
  }

  /** Called with the map-mode amount (0 = board, 1 = chart) as zoom changes. */
  onMapAmount: ((m: number) => void) | null = null;

  /** Territories show when zoomed out and fade away as you zoom in. Below ~55% the board turns into a map. */
  private updateTerritoryFade() {
    const z = this.camera.zoom;
    const t = Math.min(1, Math.max(0, (1.1 - z) / (1.1 - 0.45)));
    const vis = t * t * (3 - 2 * t);
    const mt = Math.min(1, Math.max(0, (0.65 - z) / (0.65 - 0.42)));
    const m = mt * mt * (3 - 2 * mt);
    this.items.alpha = 1 - 0.5 * m;
    this.onMapAmount?.(m);
    this.routes.alpha = m;
    this.routes.visible = m > 0.01;
    for (const [id, v] of this.regionViews) {
      const a = id === this.hoverTerritoryId ? 1 : vis;
      v.g.alpha = a;
      v.label.alpha = a;
      v.label.visible = v.g.visible = a > 0.01;
      v.label.scale.set(1 / z);
    }
  }

  /**
   * Render a world rect to a JPEG for agents. Areas are drawn fully when
   * `showAreas`, whatever the current zoom.
   */
  /** Grow `r` so area names on the border of areas inside it are in the picture too. */
  private withAreaLabels(r: Rect): Rect {
    const board = this.lastBoard;
    if (!board) return r;
    const { gap } = groupingOf(board);
    const extra: Rect[] = [];
    for (const t of Object.values(board.territories)) {
      const inside = t.memberIds.some((id) => {
        const it = board.items[id];
        if (!it) return false;
        const b = aabb(it);
        return b.x < r.x + r.w && r.x < b.x + b.w && b.y < r.y + r.h && r.y < b.y + b.h;
      });
      const shape = inside ? territoryShape(t, board.items, gap) : null;
      // Room for the label straddling the top edge (its size in world units depends on the final scale; 60 covers it).
      if (shape) extra.push({ x: shape.labelAt.x - 10, y: shape.labelAt.y - 60, w: 20, h: 60 });
    }
    return unionRects([r, ...extra]) ?? r;
  }

  /** Wait (up to `timeoutMs`) until images, GIFs and videos overlapping `r` have loaded. */
  async whenMediaReady(board: Board, r: Rect, timeoutMs = 5000) {
    this.sync(board);
    const pending: Promise<void>[] = [];
    for (const v of this.views.values()) {
      const b = aabb(v.item);
      if (b.x > r.x + r.w || b.y > r.y + r.h || b.x + b.w < r.x || b.y + b.h < r.y) continue;
      pending.push(v.ready);
    }
    if (!pending.length) return;
    await Promise.race([Promise.all(pending), new Promise((res) => setTimeout(res, timeoutMs))]);
  }

  snapshot(r: Rect, maxSide: number, showAreas: boolean) {
    if (showAreas) r = this.withAreaLabels(r);
    const pad = Math.max(24, Math.max(r.w, r.h) * 0.04);
    const frame = new Rectangle(r.x - pad, r.y - pad, r.w + pad * 2, r.h + pad * 2);
    const scale = Math.min(4, maxSide / Math.max(frame.width, frame.height));
    const saved = [...this.regionViews.values()].map((v) => [v, v.g.alpha, v.g.visible] as const);
    for (const [v] of saved) {
      v.g.alpha = v.label.alpha = showAreas ? 1 : 0;
      v.g.visible = v.label.visible = showAreas;
      v.label.scale.set(1 / scale);
    }
    // Draw for the picture's scale, not the app's current zoom: area edges and labels keep
    // their on-screen size, and the map-mode fade of items doesn't leak into the picture.
    const board = this.lastBoard;
    if (showAreas && board) {
      const { gap } = groupingOf(board);
      for (const [id, v] of this.regionViews) {
        const t = board.territories[id];
        const shape = t && territoryShape(t, board.items, gap);
        if (!shape) continue;
        drawRegion(v.g, shape.loops, t.color, scale);
        v.key = '';
      }
    }
    const itemsAlpha = this.items.alpha;
    const routesVisible = this.routes.visible;
    this.items.alpha = 1;
    this.routes.visible = false;
    const ws = this.world.scale.x;
    const wp = { x: this.world.position.x, y: this.world.position.y };
    this.world.scale.set(1);
    this.world.position.set(0, 0);
    try {
      const canvas = this.app.renderer.extract.canvas({
        target: this.world,
        frame,
        resolution: scale,
        clearColor: canvasTheme.ground,
      }) as HTMLCanvasElement;
      const url = canvas.toDataURL('image/jpeg', 0.85);
      return {
        mime: 'image/jpeg',
        base64: url.slice(url.indexOf(',') + 1),
        width: canvas.width,
        height: canvas.height,
        region: [Math.round(frame.x), Math.round(frame.y), Math.round(frame.width), Math.round(frame.height)],
      };
    } finally {
      this.world.scale.set(ws);
      this.world.position.set(wp.x, wp.y);
      this.items.alpha = itemsAlpha;
      this.routes.visible = routesVisible;
      for (const [v, a, vis] of saved) {
        v.g.alpha = v.label.alpha = a;
        v.g.visible = v.label.visible = vis;
      }
      if (board) this.syncTerritories(board);
      this.updateTerritoryFade();
    }
  }

  setEditing(id: Id | null) {
    if (this.editingId === id) return;
    if (this.editingId) this.views.get(this.editingId)?.setEditing(false);
    this.editingId = id;
    if (id) this.views.get(id)?.setEditing(true);
  }

  setCamera(cam: Camera) {
    const zoomChanged = cam.zoom !== this.camera.zoom;
    this.camera = cam;
    this.world.scale.set(cam.zoom);
    this.world.position.set(-cam.x * cam.zoom, -cam.y * cam.zoom);
    if (zoomChanged) {
      this.updateTerritoryFade();
      clearTimeout(this.textResTimer);
      this.textResTimer = window.setTimeout(() => {
        const r = this.textResolution();
        const k = this.detailLevel();
        for (const v of this.views.values()) {
          v.setTextResolution(r);
          v.setDetail(k);
        }
        // Region borders keep a constant on-screen width.
        if (this.lastBoard) this.syncTerritories(this.lastBoard);
      }, 200);
    }
  }

  /** Geometry detail multiplier for vector items: next power of two of on-screen scale. */
  private detailLevel() {
    const px = this.camera.zoom * this.app.renderer.resolution;
    return Math.min(32, Math.max(1, 2 ** Math.ceil(Math.log2(Math.max(1, px)))));
  }

  /** Pixels per canvas unit that text wants at this zoom. Each view caps it by its own size (see fitTextResolution). */
  private textResolution() {
    const dpr = window.devicePixelRatio || 1;
    return Math.min(16, Math.max(0.5, Math.ceil(this.camera.zoom * dpr * 2) / 2));
  }

  worldToScreen(p: Vec2): Vec2 {
    return { x: (p.x - this.camera.x) * this.camera.zoom, y: (p.y - this.camera.y) * this.camera.zoom };
  }

  screenToWorld(p: Vec2): Vec2 {
    return { x: p.x / this.camera.zoom + this.camera.x, y: p.y / this.camera.zoom + this.camera.y };
  }

  /** Screen-space overlay: hover outline, selection box, handles, marquee. */
  drawOverlay(s: OverlayState) {
    const g = this.overlay.clear();
    const toS = (p: Vec2) => this.worldToScreen(p);
    const outline = (it: Item, width: number, alpha: number) => {
      if (it.type === 'arrow') {
        const { a, b } = arrowEnds(it);
        const pts = arrowPoints(it, a, b).map(toS);
        g.moveTo(pts[0].x, pts[0].y);
        for (const q of pts.slice(1)) g.lineTo(q.x, q.y);
        g.stroke({ width: width + 2, color: canvasTheme.selection, alpha: alpha * 0.5 });
        return;
      }
      const c = corners(it).map(toS);
      g.poly(c.flatMap((p) => [p.x, p.y]), true).stroke({ width, color: canvasTheme.selection, alpha });
    };

    const selIds = new Set(s.selection.map((i) => i.id));
    if (s.hoverId && !selIds.has(s.hoverId)) {
      const hv = this.views.get(s.hoverId);
      if (hv) outline(hv.item, 1.5, 0.6);
    }

    if (s.bindTargetId) {
      const t = this.views.get(s.bindTargetId)?.item;
      if (t) {
        const c = corners(t).map(toS);
        g.poly(c.flatMap((p) => [p.x, p.y]), true).stroke({ width: 3, color: canvasTheme.selection, alpha: 0.9 });
      }
    }

    if (s.pathEdit) {
      this.drawPathEdit(s.pathEdit.item, s.pathEdit.nodeId);
    } else if (s.selection.length === 1) {
      const it = s.selection[0];
      outline(it, 1.5, 1);
      if (it.type === 'arrow') {
        if (s.showHandles && !it.locked) {
          const { a, b } = arrowEnds(it);
          const via = arrowViaWorld(it).map(toS);
          const le = lineEdit.getState();
          const editingPoints = le.id === it.id;
          if (editingPoints && via.length) {
            // Thin guide through the control points, like a pen path's handles.
            const ctrl = [toS(a), ...via, toS(b)];
            g.moveTo(ctrl[0].x, ctrl[0].y);
            for (const q of ctrl.slice(1)) g.lineTo(q.x, q.y);
            g.stroke({ width: 1, color: canvasTheme.selection, alpha: 0.35 });
          }
          for (const p of [toS(a), toS(b)]) g.circle(p.x, p.y, HANDLE / 2 + 1).fill(0xffffff).stroke({ width: 1.5, color: canvasTheme.selection });
          via.forEach((q, i) => {
            const on = editingPoints && le.index === i;
            g.rect(q.x - HANDLE / 2, q.y - HANDLE / 2, HANDLE, HANDLE)
              .fill(on ? canvasTheme.selection : 0xffffff)
              .stroke({ width: 1.5, color: on ? 0xffffff : canvasTheme.selection });
          });
          if (editingPoints) {
            // "+" handles: drag one out to add a point there.
            for (const h of arrowInsertHandles(it).map(toS)) {
              const r = HANDLE / 2;
              g.circle(h.x, h.y, r).fill({ color: 0xffffff, alpha: 0.9 }).stroke({ width: 1, color: canvasTheme.selection, alpha: 0.8 });
              g.moveTo(h.x - r * 0.55, h.y).lineTo(h.x + r * 0.55, h.y).moveTo(h.x, h.y - r * 0.55).lineTo(h.x, h.y + r * 0.55);
              g.stroke({ width: 1.25, color: canvasTheme.selection });
            }
          } else if (!via.length) {
            const m = toS(arrowMidHandle(it));
            g.circle(m.x, m.y, HANDLE / 2 - 0.5).fill(canvasTheme.selection).stroke({ width: 1.5, color: 0xffffff });
          }
        }
      } else if (s.showHandles && !it.locked && s.editingId !== it.id) {
        for (const h of handlePositions(it)) {
          const p = toS(h.world);
          g.rect(p.x - HANDLE / 2, p.y - HANDLE / 2, HANDLE, HANDLE).fill(0xffffff).stroke({ width: 1.5, color: canvasTheme.selection });
        }
        const rp = rotateHandle(it, this.camera.zoom);
        const top = toS(handleWorld(it, 0, -1));
        const r = toS(rp);
        g.moveTo(top.x, top.y).lineTo(r.x, r.y).stroke({ width: 1, color: canvasTheme.selection });
        g.circle(r.x, r.y, HANDLE / 2 + 1).fill(0xffffff).stroke({ width: 1.5, color: canvasTheme.selection });
      }
    } else if (s.selection.length > 1) {
      for (const it of s.selection) outline(it, 1, 0.7);
      const b = unionRects(s.selection.map(aabb));
      if (b) {
        const a = toS(b);
        const z = this.camera.zoom;
        g.rect(a.x, a.y, b.w * z, b.h * z).stroke({ width: 1.5, color: canvasTheme.selection });
        if (s.showHandles)
          for (const [sx, sy] of CORNERS) {
            const p = toS({ x: b.x + ((sx + 1) / 2) * b.w, y: b.y + ((sy + 1) / 2) * b.h });
            g.rect(p.x - HANDLE / 2, p.y - HANDLE / 2, HANDLE, HANDLE).fill(0xffffff).stroke({ width: 1.5, color: canvasTheme.selection });
          }
      }
    }

    if (s.pen) {
      const path = this.views.get(s.pen.pathId)?.item;
      if (path && path.type === 'path' && path.nodes.length) {
        const nodes = pathNodesWorld(path);
        const last = toS(nodes[nodes.length - 1].point);
        const cur = toS(s.pen.cursor);
        g.moveTo(last.x, last.y).lineTo(cur.x, cur.y).stroke({ width: 1, color: canvasTheme.selection, alpha: 0.8 });
        nodes.forEach((n, i) => {
          const q = toS(n.point);
          if (i === 0 && nodes.length >= 2) g.circle(q.x, q.y, HANDLE / 2 + 2).stroke({ width: 1.5, color: canvasTheme.selection });
          g.rect(q.x - 3, q.y - 3, 6, 6).fill(0xffffff).stroke({ width: 1.5, color: canvasTheme.selection });
        });
      }
    }

    if (s.marquee) {
      const a = toS(s.marquee);
      const z = this.camera.zoom;
      g.rect(a.x, a.y, s.marquee.w * z, s.marquee.h * z)
        .fill({ color: canvasTheme.selection, alpha: 0.08 })
        .stroke({ width: 1, color: canvasTheme.selection });
    }
  }
  private drawPathEdit(path: PathItem, nodeId: Id | null) {
    const g = this.overlay;
    const toS = (p: Vec2) => this.worldToScreen(p);
    const nodes = pathNodesWorld(path);
    const line = pathPolyline({ nodes, closed: path.closed }).map(toS);
    if (line.length > 1) {
      g.moveTo(line[0].x, line[0].y);
      for (const q of line.slice(1)) g.lineTo(q.x, q.y);
      g.stroke({ width: 1.5, color: canvasTheme.selection });
    }
    const sel = nodes.findIndex((n) => n.id === nodeId);
    const showHandles = new Set<number>([sel, sel - 1, sel + 1].filter((i) => i >= 0 && i < nodes.length));
    if (path.closed && sel >= 0) {
      showHandles.add((sel - 1 + nodes.length) % nodes.length);
      showHandles.add((sel + 1) % nodes.length);
    }
    for (const i of showHandles) {
      const n = nodes[i];
      const p = toS(n.point);
      for (const h of [n.handleIn, n.handleOut]) {
        if (Math.abs(h.x) < 1e-6 && Math.abs(h.y) < 1e-6) continue;
        const q = toS(add(n.point, h));
        g.moveTo(p.x, p.y).lineTo(q.x, q.y).stroke({ width: 1, color: canvasTheme.selection, alpha: 0.8 });
        g.circle(q.x, q.y, 4).fill(i === sel ? canvasTheme.selection : 0xffffff).stroke({ width: 1.5, color: canvasTheme.selection });
      }
    }
    nodes.forEach((n, i) => {
      const p = toS(n.point);
      const r = i === sel ? 5 : 4;
      if (n.kind === 'corner') g.rect(p.x - r, p.y - r, r * 2, r * 2);
      else g.circle(p.x, p.y, r);
      g.fill(i === sel ? canvasTheme.selection : 0xffffff).stroke({ width: 1.5, color: canvasTheme.selection });
    });
  }
}

function drawRegion(g: Graphics, loops: Vec2[][], color: string, zoom: number) {
  g.clear();
  // Map-style territory: a light wash and a dashed inked edge of constant on-screen size.
  for (const loop of loops) g.poly(loop.flatMap((p) => [p.x, p.y]), true).fill({ color, alpha: 0.18 });
  const dash = 7 / zoom;
  const gap = 5 / zoom;
  for (const loop of loops) {
    let on = true;
    let left = dash;
    for (let i = 0; i < loop.length; i++) {
      let a = loop[i];
      const b = loop[(i + 1) % loop.length];
      let len = Math.hypot(b.x - a.x, b.y - a.y);
      while (len > 0) {
        const step = Math.min(left, len);
        const k = step / len;
        const c = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
        if (on) g.moveTo(a.x, a.y).lineTo(c.x, c.y);
        a = c;
        len -= step;
        left -= step;
        if (left <= 1e-9) {
          on = !on;
          left = on ? dash : gap;
        }
      }
    }
  }
  g.stroke({ width: 1.5 / zoom, color, alpha: 0.95, cap: 'round' });
}


export const CORNERS: [number, number][] = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];
const EDGES: [number, number][] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

/** Media keeps its aspect ratio, so it only gets corner handles. */
export const keepsAspect = (it: Item) => it.type === 'image' || it.type === 'gif' || it.type === 'video';

export function handleWorld(it: Item, sx: number, sy: number): Vec2 {
  const c = { x: it.x + it.w / 2, y: it.y + it.h / 2 };
  const cos = Math.cos(it.rotation);
  const sin = Math.sin(it.rotation);
  const lx = (sx * it.w) / 2;
  const ly = (sy * it.h) / 2;
  return { x: c.x + lx * cos - ly * sin, y: c.y + lx * sin + ly * cos };
}

export function handlePositions(it: Item) {
  const list = keepsAspect(it) ? CORNERS : [...CORNERS, ...EDGES];
  return list.map(([sx, sy]) => ({ sx, sy, world: handleWorld(it, sx, sy) }));
}

export function rotateHandle(it: Item, zoom: number): Vec2 {
  const top = handleWorld(it, 0, -1);
  const d = ROTATE_OFFSET / zoom;
  return { x: top.x + Math.sin(it.rotation) * d, y: top.y - Math.cos(it.rotation) * d };
}
