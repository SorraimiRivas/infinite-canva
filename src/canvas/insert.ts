import type { Item, Vec2 } from '../model/types';
import type { AssetMeta } from '../model/types';
import { createGif, createImage, createLink, createText, createVideo, normalizeUrl } from '../model/factory';
import { placeSize } from '../model/geometry';
import { ingestFile } from '../persist/db';
import { actions, editor } from '../store/store';
import { LINK_CARD, measureTextHeight } from './textStyle';
import { MEDIA_SIZES, textStyleFromPrefs, toolPrefs } from '../store/toolPrefs';
import { newItemScale } from './scale';

const viewport = { w: window.innerWidth, h: window.innerHeight };
export function setViewportSize(w: number, h: number) {
  viewport.w = w;
  viewport.h = h;
}

export function viewportCenter(): Vec2 {
  const { camera } = editor.getState();
  return { x: camera.x + viewport.w / 2 / camera.zoom, y: camera.y + viewport.h / 2 / camera.zoom };
}

export function viewportSize() {
  return { ...viewport };
}

const GAP = 24;

/** Set by the canvas: glides the camera to a rectangle without zooming in. */
let reveal: ((r: { x: number; y: number; w: number; h: number }) => void) | null = null;
export function setRevealHandler(fn: typeof reveal) {
  reveal = fn;
}

/**
 * Items keep their own size whatever the zoom, so something just added can be
 * larger than the view. When it is, pull back until its full width shows
 * (from the top, for a tall page) instead of leaving a cropped corner.
 */
function revealIfCropped(r: { x: number; y: number; w: number; h: number }) {
  const { camera } = editor.getState();
  const view = { w: viewport.w / camera.zoom, h: viewport.h / camera.zoom };
  if (r.w <= view.w && r.h <= view.h) return;
  const h = Math.min(r.h, r.w * (viewport.h / viewport.w));
  reveal?.({ x: r.x, y: r.y, w: r.w, h });
}

/** Add uploaded/dropped files as image, gif or video items, laid out in a row centered on `at`. */
export async function insertFiles(files: File[], at: Vec2 = viewportCenter()) {
  const media = files.filter((f) => /^(image|video)\//.test(f.type));
  if (!media.length) return;
  const maxSide = mediaMaxSide();
  const metas = await Promise.all(media.map((f) => ingestFile(f)));
  actions.addAssets(metas);
  placeAssets(metas, at, maxSide);
}

/** Add files to the asset library only, without placing them. */
export async function addToLibrary(files: File[]) {
  const media = files.filter((f) => /^(image|video)\//.test(f.type));
  const metas = await Promise.all(media.map((f) => ingestFile(f)));
  actions.addAssets(metas);
  return metas;
}

/** "Original" is the picture's own pixels at any zoom; the preset sizes follow the zoom step like other new items. */
function mediaMaxSide() {
  const id = toolPrefs.getState().mediaPlace;
  const px = MEDIA_SIZES[id].px;
  return id === 'original' ? px : px * newItemScale(editor.getState().camera.zoom);
}

/** Place library assets on the canvas in a row centered on `at`. */
export function placeAssets(metas: AssetMeta[], at: Vec2 = viewportCenter(), maxSide = mediaMaxSide()) {
  if (!metas.length) return;
  const sizes = metas.map((m) => placeSize(m.width ?? 400, m.height ?? 300, maxSide));
  const total = sizes.reduce((s, z) => s + z.w, 0) + GAP * (sizes.length - 1);
  let x = at.x - total / 2;
  const items: Item[] = metas.map((m, i) => {
    const { w, h } = sizes[i];
    const frame = { x, y: at.y - h / 2, w, h };
    x += w + GAP;
    const title = m.name.replace(/\.[a-z0-9]+$/i, '');
    if (m.mime === 'image/gif') return createGif(frame, m.id, title);
    if (m.mime.startsWith('video/')) return createVideo(frame, m.id, title);
    return createImage(frame, m.id, title);
  });
  actions.addItems(items);
  const top = Math.min(...items.map((i) => i.y));
  revealIfCropped({ x: at.x - total / 2, y: top, w: total, h: Math.max(...sizes.map((z) => z.h)) });
}

export function insertLink(rawUrl: string, title = '', at: Vec2 = viewportCenter()) {
  const url = normalizeUrl(rawUrl);
  if (!url) return false;
  const item = createLink({ x: at.x - LINK_CARD.w / 2, y: at.y - LINK_CARD.h / 2, ...LINK_CARD }, url, title);
  actions.addItems([item]);
  return true;
}

export function insertText(text: string, at: Vec2, opts: { edit?: boolean; centered?: boolean } = {}) {
  const k = newItemScale(editor.getState().camera.zoom);
  const prefs = textStyleFromPrefs();
  const style = { ...prefs, fontSize: prefs.fontSize * k, padding: prefs.padding * k, radius: prefs.radius * k };
  const w = Math.max(160, prefs.fontSize * 13) * k;
  const item = { ...createText({ x: at.x, y: at.y, w, h: 60 * k }, text), ...style };
  item.h = measureTextHeight(item);
  if (opts.centered) {
    item.x -= w / 2;
    item.y -= item.h / 2;
  }
  actions.addItems([item]);
  if (opts.edit) actions.setEditing(item.id);
  return item;
}

export const placeAsset = (m: AssetMeta, at?: Vec2) => placeAssets([m], at);

export const assetDragType = 'application/x-ics-asset';

