import type { Item, Vec2 } from '../model/types';
import type { AssetMeta } from '../model/types';
import { createArrow, createGif, createImage, createLink, createShape, createText, createVideo, normalizeUrl } from '../model/factory';
import { fitSize } from '../model/geometry';
import { ingestFile } from '../persist/db';
import { actions, editor } from '../store/store';
import { LINK_CARD, measureTextHeight } from './textStyle';
import { MEDIA_SIZES, textStyleFromPrefs, toolPrefs } from '../store/toolPrefs';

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

function mediaMaxSide() {
  const zoom = editor.getState().camera.zoom;
  return Math.max(120, Math.min(2400, MEDIA_SIZES[toolPrefs.getState().mediaSize].px / zoom));
}

/** Place library assets on the canvas in a row centered on `at`. */
export function placeAssets(metas: AssetMeta[], at: Vec2 = viewportCenter(), maxSide = mediaMaxSide()) {
  if (!metas.length) return;
  const sizes = metas.map((m) => fitSize(m.width ?? 400, m.height ?? 300, maxSide));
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
}

export function insertLink(rawUrl: string, title = '', at: Vec2 = viewportCenter()) {
  const url = normalizeUrl(rawUrl);
  if (!url) return false;
  const item = createLink({ x: at.x - LINK_CARD.w / 2, y: at.y - LINK_CARD.h / 2, ...LINK_CARD }, url, title);
  actions.addItems([item]);
  return true;
}

export function insertText(text: string, at: Vec2, opts: { edit?: boolean; centered?: boolean } = {}) {
  const style = textStyleFromPrefs();
  const w = Math.round(Math.max(160, style.fontSize * 13));
  const item = { ...createText({ x: at.x, y: at.y, w, h: 60 }, text), ...style };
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

// ---------- prebuilt components ----------

export type ComponentId = 'arrow' | 'line' | 'rect' | 'ellipse';
export const componentDragType = 'application/x-ics-component';
export const assetDragType = 'application/x-ics-asset';

/** Drop a prebuilt component centered on `at`, sized for the current zoom. */
export function placeComponent(id: ComponentId, at: Vec2 = viewportCenter()) {
  const zoom = editor.getState().camera.zoom;
  const u = Math.min(20, Math.max(0.05, 1 / zoom)); // one screen px in world units
  if (id === 'arrow' || id === 'line') {
    const half = 100 * u;
    actions.addItems([createArrow({ x: at.x - half, y: at.y }, { x: at.x + half, y: at.y }, id === 'arrow')]);
    return;
  }
  const w = (id === 'ellipse' ? 160 : 200) * u;
  const h = (id === 'ellipse' ? 160 : 130) * u;
  actions.addItems([createShape({ x: at.x - w / 2, y: at.y - h / 2, w, h }, id === 'rect' ? 'rect' : 'ellipse')]);
}
