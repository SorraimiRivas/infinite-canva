import type { BaseItem, Vec2 } from './types';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

type Framed = Pick<BaseItem, 'x' | 'y' | 'w' | 'h' | 'rotation'>;

export const center = (r: Rect): Vec2 => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

export function rotate(v: Vec2, a: number): Vec2 {
  if (!a) return { x: v.x, y: v.y };
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c };
}

/** World point -> item-local point relative to its center (unrotated). */
export function toLocal(item: Framed, p: Vec2): Vec2 {
  const c = center(item);
  return rotate({ x: p.x - c.x, y: p.y - c.y }, -item.rotation);
}

export function hitItem(item: Framed, p: Vec2, pad = 0): boolean {
  const l = toLocal(item, p);
  return Math.abs(l.x) <= item.w / 2 + pad && Math.abs(l.y) <= item.h / 2 + pad;
}

/** The four corners in world space, clockwise from top-left. */
export function corners(item: Framed): Vec2[] {
  const c = center(item);
  return [
    { x: -item.w / 2, y: -item.h / 2 },
    { x: item.w / 2, y: -item.h / 2 },
    { x: item.w / 2, y: item.h / 2 },
    { x: -item.w / 2, y: item.h / 2 },
  ].map((v) => {
    const r = rotate(v, item.rotation);
    return { x: r.x + c.x, y: r.y + c.y };
  });
}

/** Axis-aligned bounds of a (possibly rotated) item. */
export function aabb(item: Framed): Rect {
  if (!item.rotation) return { x: item.x, y: item.y, w: item.w, h: item.h };
  return boundsOfPoints(corners(item));
}

export function boundsOfPoints(pts: Vec2[]): Rect {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function unionRects(rects: Rect[]): Rect | null {
  if (!rects.length) return null;
  return boundsOfPoints(rects.flatMap((r) => [{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y + r.h }]));
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
}

export function rectFromPoints(a: Vec2, b: Vec2): Rect {
  return boundsOfPoints([a, b]);
}

/** Fit (w, h) inside a max box, keeping aspect ratio. */
/**
 * Size for a picture dropped on the board. Ordinary pictures fit their longest
 * side to `max`. Long, thin ones (a full-page screenshot, a panorama) fit their
 * short side instead, so they are not shrunk to an unreadable sliver. Never
 * larger than the picture's own pixels.
 */
export function placeSize(w: number, h: number, max: number): { w: number; h: number } {
  if (!w || !h) return { w: max, h: max };
  const long = Math.max(w, h);
  const short = Math.min(w, h);
  if (long / short <= 2) return fitSize(w, h, max);
  const s = Math.min(1, max / short, (max * 16) / long);
  return { w: Math.round(w * s), h: Math.round(h * s) };
}

export function fitSize(w: number, h: number, max: number): { w: number; h: number } {
  if (!w || !h) return { w: max, h: max };
  const s = Math.min(1, max / Math.max(w, h));
  return { w: Math.round(w * s), h: Math.round(h * s) };
}

/**
 * The next zoom level one step in or out: whole tens of percent (87% goes to
 * 90% or 80%), and single percents below 10% so far-out views still step.
 */
export function stepZoom(zoom: number, dir: 1 | -1, min = 0.02, max = 8): number {
  const pct = zoom * 100;
  const step = dir > 0 ? (pct >= 10 ? 10 : 1) : pct > 10 ? 10 : 1;
  const eps = 1e-6;
  const next = dir > 0 ? (Math.floor(pct / step + eps) + 1) * step : (Math.ceil(pct / step - eps) - 1) * step;
  return Math.min(max, Math.max(min, next / 100));
}

/** Largest texture side we upload. Every GPU the app runs on takes this; bigger pictures are cut into tiles. */
export const TILE = 4096;

/** Where to cut a picture of this size so that no piece is larger than `tile` on a side. */
export function tileRects(width: number, height: number, tile = TILE): { x: number; y: number; w: number; h: number }[] {
  const out: { x: number; y: number; w: number; h: number }[] = [];
  for (let y = 0; y < height; y += tile)
    for (let x = 0; x < width; x += tile) out.push({ x, y, w: Math.min(tile, width - x), h: Math.min(tile, height - y) });
  return out;
}
