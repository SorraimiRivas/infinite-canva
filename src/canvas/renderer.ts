import { Application, Container, Graphics } from 'pixi.js';
import type { Board, Camera, Id, Item, Vec2 } from '../model/types';
import { aabb, corners, unionRects, type Rect } from '../model/geometry';
import { createView, type ItemView } from './views';
import { arrowEnds } from '../model/factory';

export const HANDLE = 8; // screen px
export const ROTATE_OFFSET = 24; // screen px above the top edge
const ACCENT = 0x3a6ee8;

export interface OverlayState {
  selection: Item[];
  hoverId: Id | null;
  marquee: Rect | null; // world
  editingId: Id | null;
  showHandles: boolean;
}

/** Owns the Pixi application and keeps it in sync with the board. */
export class Renderer {
  app = new Application();
  world = new Container();
  items = new Container();
  overlay = new Graphics();
  views = new Map<Id, ItemView>();
  camera: Camera = { x: 0, y: 0, zoom: 1 };
  private lastBoard: Board | null = null;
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
    this.world.addChild(this.items);
    this.app.stage.addChild(this.world, this.overlay);
  }

  get canvas() {
    return this.app.canvas;
  }

  destroy() {
    clearTimeout(this.textResTimer);
    for (const v of this.views.values()) v.destroy();
    this.views.clear();
    this.app.destroy(true, { children: true });
  }

  sync(board: Board) {
    const prev = this.lastBoard;
    this.lastBoard = board;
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
        nv.setEditing(id === this.editingId);
        this.views.set(id, nv);
        this.items.addChild(nv.root);
      } else if (v.item !== it) {
        if (v.item.type !== it.type) {
          v.destroy();
          const nv = createView(it);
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
      clearTimeout(this.textResTimer);
      this.textResTimer = window.setTimeout(() => {
        const r = this.textResolution();
        for (const v of this.views.values()) v.setTextResolution(r);
      }, 200);
    }
  }

  private textResolution() {
    const dpr = window.devicePixelRatio || 1;
    return Math.min(4, Math.max(1, Math.ceil(this.camera.zoom * dpr * 2) / 2));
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
        const sa = toS(a);
        const sb = toS(b);
        g.moveTo(sa.x, sa.y).lineTo(sb.x, sb.y).stroke({ width: width + 2, color: ACCENT, alpha: alpha * 0.5 });
        return;
      }
      const c = corners(it).map(toS);
      g.poly(c.flatMap((p) => [p.x, p.y]), true).stroke({ width, color: ACCENT, alpha });
    };

    const selIds = new Set(s.selection.map((i) => i.id));
    if (s.hoverId && !selIds.has(s.hoverId)) {
      const hv = this.views.get(s.hoverId);
      if (hv) outline(hv.item, 1.5, 0.6);
    }

    if (s.selection.length === 1) {
      const it = s.selection[0];
      outline(it, 1.5, 1);
      if (it.type === 'arrow') {
        if (s.showHandles && !it.locked) {
          const { a, b } = arrowEnds(it);
          for (const p of [toS(a), toS(b)]) g.circle(p.x, p.y, HANDLE / 2 + 1).fill(0xffffff).stroke({ width: 1.5, color: ACCENT });
        }
      } else if (s.showHandles && !it.locked && s.editingId !== it.id) {
        for (const h of handlePositions(it)) {
          const p = toS(h.world);
          g.rect(p.x - HANDLE / 2, p.y - HANDLE / 2, HANDLE, HANDLE).fill(0xffffff).stroke({ width: 1.5, color: ACCENT });
        }
        const rp = rotateHandle(it, this.camera.zoom);
        const top = toS(handleWorld(it, 0, -1));
        const r = toS(rp);
        g.moveTo(top.x, top.y).lineTo(r.x, r.y).stroke({ width: 1, color: ACCENT });
        g.circle(r.x, r.y, HANDLE / 2 + 1).fill(0xffffff).stroke({ width: 1.5, color: ACCENT });
      }
    } else if (s.selection.length > 1) {
      for (const it of s.selection) outline(it, 1, 0.7);
      const b = unionRects(s.selection.map(aabb));
      if (b) {
        const a = toS(b);
        const z = this.camera.zoom;
        g.rect(a.x, a.y, b.w * z, b.h * z).stroke({ width: 1.5, color: ACCENT });
        if (s.showHandles)
          for (const [sx, sy] of CORNERS) {
            const p = toS({ x: b.x + ((sx + 1) / 2) * b.w, y: b.y + ((sy + 1) / 2) * b.h });
            g.rect(p.x - HANDLE / 2, p.y - HANDLE / 2, HANDLE, HANDLE).fill(0xffffff).stroke({ width: 1.5, color: ACCENT });
          }
      }
    }

    if (s.marquee) {
      const a = toS(s.marquee);
      const z = this.camera.zoom;
      g.rect(a.x, a.y, s.marquee.w * z, s.marquee.h * z)
        .fill({ color: ACCENT, alpha: 0.08 })
        .stroke({ width: 1, color: ACCENT });
    }
  }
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
