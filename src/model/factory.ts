import { nanoid } from 'nanoid';
import {
  BOARD_SCHEMA,
  BOARD_VERSION,
  type BaseItem,
  type Board,
  type GifItem,
  type ImageItem,
  type LinkItem,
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
