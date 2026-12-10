import { nanoid } from 'nanoid';
import {
  BOARD_SCHEMA,
  BOARD_VERSION,
  type ArrowItem,
  type BaseItem,
  type Board,
  type GifItem,
  type ImageItem,
  type LinkItem,
  type ShapeItem,
  type Source,
  type TextItem,
  type VideoItem,
} from './types';

export const newId = () => nanoid(12);

export function createBoard(name = 'Untitled board'): Board {
  const now = Date.now();
  return {
    schema: BOARD_SCHEMA,
    version: BOARD_VERSION,
    id: newId(),
    name,
    createdAt: now,
    updatedAt: now,
    items: {},
    order: [],
    territories: {},
    assets: {},
    camera: { x: -200, y: -150, zoom: 1 },
  };
}

type Frame = Pick<BaseItem, 'x' | 'y' | 'w' | 'h'>;

function base(frame: Frame): Omit<BaseItem, 'type'> {
  const now = Date.now();
  return {
    id: newId(),
    ...frame,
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
  };
}

export function createImage(frame: Frame, assetId: string, title = ''): ImageItem {
  return { ...base(frame), type: 'image', assetId, radius: 0, title };
}

export function createGif(frame: Frame, assetId: string, title = ''): GifItem {
  return { ...base(frame), type: 'gif', assetId, radius: 0, playing: true, title };
}

export function createVideo(frame: Frame, assetId: string, title = ''): VideoItem {
  return {
    ...base(frame),
    type: 'video',
    assetId,
    radius: 0,
    playing: true,
    muted: true,
    loop: true,
    title,
  };
}

export function createText(frame: Frame, text = ''): TextItem {
  return {
    ...base(frame),
    type: 'text',
    text,
    fontSize: 20,
    color: '#1f1d1a',
    fill: '#fff6c9',
    align: 'left',
    padding: 14,
    radius: 6,
  };
}

export function createLink(frame: Frame, url: string, linkTitle = ''): LinkItem {
  const item: LinkItem = {
    ...base(frame),
    type: 'link',
    url,
    linkTitle,
    fill: '#ffffff',
    color: '#1f1d1a',
    radius: 10,
  };
  item.sources = [createSource(url)];
  return item;
}

export function createSource(url: string, label = ''): Source {
  return { id: newId(), url, label, kind: guessSourceKind(url) };
}

export function guessSourceKind(url: string): Source['kind'] {
  const u = url.toLowerCase();
  if (/youtube\.com|youtu\.be|vimeo\.com|\.mp4|\.webm|\.mov/.test(u)) return 'video';
  if (/\.(png|jpe?g|gif|webp|avif|svg)(\?|$)/.test(u)) return 'image';
  if (/\.pdf(\?|$)|docs\.google|notion\.so/.test(u)) return 'doc';
  if (/^https?:\/\//.test(u)) return 'link';
  return 'other';
}

export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export function normalizeUrl(raw: string): string | null {
  const s = raw.trim();
  if (!s || /\s/.test(s)) return null;
  const withProto = /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`;
  try {
    const u = new URL(withProto);
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) return null;
    return u.toString();
  } catch {
    return null;
  }
}

export function createShape(frame: Frame, shape: ShapeItem['shape'], style: Partial<Pick<ShapeItem, 'fill' | 'stroke' | 'strokeWidth'>> = {}): ShapeItem {
  return {
    ...base(frame),
    type: 'shape',
    shape,
    fill: '#dbe6ff',
    stroke: '#3a6ee8',
    strokeWidth: 2,
    radius: shape === 'rect' ? 8 : 0,
    ...style,
  };
}

/** Outline of a polygon shape in item-local coordinates; null for rect and ellipse. */
export function shapePolygon(shape: ShapeItem['shape'], w: number, h: number): { x: number; y: number }[] | null {
  if (shape === 'triangle') return [{ x: w / 2, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
  if (shape === 'diamond') return [{ x: w / 2, y: 0 }, { x: w, y: h / 2 }, { x: w / 2, y: h }, { x: 0, y: h / 2 }];
  return null;
}

/**
 * Frame for a shape dragged from `anchor` to `p`. Shift keeps equal sides,
 * Alt grows it out from the anchor as its centre, like other design tools.
 */
export function dragFrame(anchor: { x: number; y: number }, p: { x: number; y: number }, opts: { square?: boolean; fromCenter?: boolean } = {}): Frame {
  let dx = p.x - anchor.x;
  let dy = p.y - anchor.y;
  if (opts.square) {
    const s = Math.max(Math.abs(dx), Math.abs(dy));
    dx = Math.sign(dx || 1) * s;
    dy = Math.sign(dy || 1) * s;
  }
  if (opts.fromCenter) return { x: anchor.x - Math.abs(dx), y: anchor.y - Math.abs(dy), w: Math.abs(dx) * 2, h: Math.abs(dy) * 2 };
  return { x: Math.min(anchor.x, anchor.x + dx), y: Math.min(anchor.y, anchor.y + dy), w: Math.abs(dx), h: Math.abs(dy) };
}

/** Arrow or line from a to b (world coordinates). */
export function createArrow(a: { x: number; y: number }, b: { x: number; y: number }, heads: boolean): ArrowItem {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    ...base({ x, y, w: Math.max(1, Math.abs(b.x - a.x)), h: Math.max(1, Math.abs(b.y - a.y)) }),
    type: 'arrow',
    start: { point: { x: a.x - x, y: a.y - y } },
    end: { point: { x: b.x - x, y: b.y - y } },
    bend: 0,
    strokeWidth: 3,
    color: '#1f1d1a',
    dash: 'solid',
    startHead: 'none',
    endHead: heads ? 'arrow' : 'none',
    label: '',
  };
}

/** Recompute an arrow's frame from its end points (world), keeping points relative. */
export function arrowWithEnds(it: ArrowItem, a: { x: number; y: number }, b: { x: number; y: number }): Partial<ArrowItem> {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    w: Math.max(1, Math.abs(b.x - a.x)),
    h: Math.max(1, Math.abs(b.y - a.y)),
    start: { ...it.start, point: { x: a.x - x, y: a.y - y } },
    end: { ...it.end, point: { x: b.x - x, y: b.y - y } },
  };
}

export const arrowEnds = (it: ArrowItem) => ({
  a: { x: it.x + it.start.point.x, y: it.y + it.start.point.y },
  b: { x: it.x + it.end.point.x, y: it.y + it.end.point.y },
});
