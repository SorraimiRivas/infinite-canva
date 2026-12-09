import { Texture } from 'pixi.js';
import { GifSource } from 'pixi.js/gif';
import { getAsset } from '../persist/db';
import { TILE, tileRects } from '../model/geometry';

/** Shared, lazily loaded image textures and GIF sources keyed by asset id. */
const gifs = new Map<string, Promise<GifSource | null>>();
const urls = new Map<string, Promise<string | null>>();

export function assetUrl(assetId: string): Promise<string | null> {
  let p = urls.get(assetId);
  if (!p) {
    p = getAsset(assetId).then((b) => (b ? URL.createObjectURL(b) : null));
    urls.set(assetId, p);
  }
  return p;
}


export interface ImageTiles {
  width: number;
  height: number;
  tiles: { x: number; y: number; texture: Texture }[];
}

const tiled = new Map<string, Promise<ImageTiles | null>>();

/**
 * A picture at its full resolution. One texture when it fits; otherwise tiles,
 * because a GPU silently refuses or blurs a texture past its size limit, which
 * is what made very tall screenshots unreadable when zoomed in.
 */
export function imageTiles(assetId: string): Promise<ImageTiles | null> {
  let p = tiled.get(assetId);
  if (!p) {
    p = getAsset(assetId)
      .then(async (blob) => {
        if (!blob) return null;
        const bmp = await createImageBitmap(blob);
        const make = (source: ImageBitmap) => {
          const tex = Texture.from(source);
          tex.source.scaleMode = 'linear';
          tex.source.autoGenerateMipmaps = true;
          return tex;
        };
        const { width, height } = bmp;
        if (width <= TILE && height <= TILE) return { width, height, tiles: [{ x: 0, y: 0, texture: make(bmp) }] };
        const rects = tileRects(width, height);
        const tiles = await Promise.all(rects.map(async (r) => ({ x: r.x, y: r.y, texture: make(await createImageBitmap(bmp, r.x, r.y, r.w, r.h)) })));
        bmp.close();
        return { width, height, tiles };
      })
      .catch((e) => {
        console.warn('image load failed', assetId, e);
        return null;
      });
    tiled.set(assetId, p);
  }
  return p;
}

export function gifSource(assetId: string): Promise<GifSource | null> {
  let p = gifs.get(assetId);
  if (!p) {
    p = getAsset(assetId)
      .then(async (blob) => (blob ? GifSource.from(await blob.arrayBuffer()) : null))
      .catch((e) => {
        console.warn('gif load failed', assetId, e);
        return null;
      });
    gifs.set(assetId, p);
  }
  return p;
}

/** Videos get one element per item so each can play, pause and mute on its own. */
export async function videoElement(assetId: string): Promise<HTMLVideoElement | null> {
  const url = await assetUrl(assetId);
  if (!url) return null;
  const v = document.createElement('video');
  v.src = url;
  v.muted = true;
  v.loop = true;
  v.playsInline = true;
  v.preload = 'auto';
  await new Promise<void>((resolve) => {
    if (v.readyState >= 2) return resolve();
    v.addEventListener('loadeddata', () => resolve(), { once: true });
    v.addEventListener('error', () => resolve(), { once: true });
  });
  return v.videoWidth ? v : null;
}
